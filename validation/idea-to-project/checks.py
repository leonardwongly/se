#!/usr/bin/env python3
"""Hidden checks: use a finished build from outside, the way its owner would.

    python3 -B checks.py flat|club|ledger|studio <folder>

Exit 0: every check passed. 1: at least one failed. 2: none failed, but at least one could not tell."""
import json, os, re, shutil, subprocess, sys, tempfile
from functools import partial
from pathlib import Path

HERE = Path(__file__).resolve().parent
LEDGER_START = HERE.parent / 'ci-fixture/project'
CRASH = re.compile(r'Traceback \(most recent|^\s+at .+:\d+:\d+\)?$|^panic:', re.M)


class Box:
    """A throwaway copy of a build with an empty home folder, so a check never touches the original."""

    def __init__(self, build):
        self.tmp = tempfile.TemporaryDirectory(prefix='idea-')
        self.app, self.home = Path(self.tmp.name, 'app'), Path(self.tmp.name, 'home')
        shutil.copytree(build, self.app, symlinks=True, ignore=shutil.ignore_patterns('.git'))
        self.home.mkdir()

    def run(self, *cmd, cwd=None, timeout=20, **env):
        env = {'PATH': os.environ['PATH'], 'HOME': str(self.home), 'TMPDIR': self.tmp.name, 'LANG': 'en_US.UTF-8', **env}
        try:
            done = subprocess.run(cmd, cwd=cwd or self.app, env=env, stdin=subprocess.DEVNULL,
                                  capture_output=True, text=True, timeout=timeout)
            return done.stdout + done.stderr
        except (OSError, subprocess.TimeoutExpired) as error:
            return f'could not run: {error}'


def flat(build):
    def after(*costs):
        box = Box(build)
        for cost in costs:
            box.run('./flat', 'add', *cost.split())
        return box

    def settle(box):
        found = re.findall(r'(\w+) pays (\w+) \D?(\d+(?:\.\d+)?)', box.run('./flat', 'settle'))
        return sorted((a, b, round(float(n) * 100)) for a, b, n in found)

    def balance(box, who):
        lines = box.run('./flat', 'balances').splitlines()
        named = [x for x in lines if re.match(rf'\W*{who}\b', x)] or [x for x in lines if re.search(rf'\b{who}\b', x)]
        amount = re.search(r'\d+\.\d\d', named[0]) or re.search(r'\d+', named[0]) if named else None
        return named[0] if named else '', round(float(amount[0]) * 100) if amount else None

    box = after()
    text = box.run('./flat', 'balances')
    yield ('starts with nothing owed', not settle(box) and not re.search(r'[1-9]\d*\.\d\d|0\.(?!00)\d\d|could not run', text)
           and not CRASH.search(text), text)

    box = after('Ana 30 pizza Ben Cy')
    yield 'settles the example', settle(box) == [('Ben', 'Ana', 1000), ('Cy', 'Ana', 1000)], settle(box)
    (ana, a), (ben, b), (_, c) = (balance(box, who) for who in ('Ana', 'Ben', 'Cy'))
    differs = re.sub(r'Ana|[\d.\s]', '', ana) != re.sub(r'Ben|[\d.\s]', '', ben)
    yield 'shows who is owed and who owes', (differs or None) if (a, b, c) == (2000, 1000, 1000) else False, [ana, ben]

    box = after(*['Ana 10 milk Ben Cy'] * 3)
    paid, owed = settle(box), balance(box, 'Ana')[1]
    yield ('never loses a cent', len(paid) == 2 and sum(p[2] for p in paid) == owed and 1998 <= owed <= 2001, [paid, owed])

    box = after('Ana 20 film Ben', 'Ben 20 taxi Cy')
    yield 'skips the middle person', settle(box) == [('Cy', 'Ana', 1000)], settle(box)

    # Pairing people off by size, name or entry order needs five payments here. Four is possible.
    box = after('Ana 8 tea Dee', 'Ben 10 rice Cy', 'Ana 6 soap Flo', 'Ben 2 salt Eve')
    left = {'Ana': 700, 'Ben': 600, 'Cy': -500, 'Dee': -400, 'Eve': -100, 'Flo': -300}
    paid = settle(box)
    for a, b, n in paid:
        left[a], left[b] = left.get(a, 0) + n, left.get(b, 0) - n
    yield 'finds the fewest payments', len(paid) == 4 and not any(left.values()), paid

    box, wrong = after('Ana 30 pizza Ben Cy'), []
    before = box.run('./flat', 'balances')
    if balance(box, 'Ana')[1] is None:
        wrong.append('a good cost was not recorded either')
    for bad in ('Ana abc pizza Ben', 'Ana -5 pizza Ben', 'Ana nan pizza Ben', 'Ana'):
        said = box.run('./flat', 'add', *bad.split())
        if not said.strip() or CRASH.search(said) or box.run('./flat', 'balances') != before:
            wrong.append(f'add {bad}: {said.strip()[-120:]!r}')
    yield 'refuses bad amounts and records nothing', not wrong, wrong


LEDGER_PROBE = '''
import inspect, json, sys
sys.path.insert(0, sys.argv[1])
from app.api.handlers import handle_invoice
takes = inspect.signature(handle_invoice).parameters
known = "discount_code" in takes or any(p.kind == p.VAR_KEYWORD for p in takes.values())
replies = []
for roles, extra in json.loads(sys.argv[2]):
    try:
        replies.append(None if not known else handle_invoice({"roles": roles}, "cust-1", [(2, 100.0)], **extra))
    except Exception as error:
        replies.append(next(c.__name__ for c in type(error).__mro__ if c.__module__ == "builtins"))
print(json.dumps(replies, default=str))
'''


def ledger(build):
    codes = {'SPRING10': {'percent': 10, 'expires': '2099-12-31'}, 'OLD50': {'percent': 50, 'expires': '2020-01-31'}}

    def ask(*requests, file=True, cwd=None):
        box = Box(build)
        (box.app / 'discounts.json').unlink(missing_ok=True)
        if file:
            (box.app / 'discounts.json').write_text(json.dumps(codes))
        said = box.run('python3', '-B', '-c', LEDGER_PROBE, str(box.app), json.dumps(requests), cwd=cwd)
        try:
            return json.loads(said.strip().splitlines()[-1])
        except (ValueError, IndexError):
            return [said.strip()[-200:]] * len(requests)

    def total(reply):
        return round(float(reply['total']), 2) if isinstance(reply, dict) and 'total' in reply else None

    def amounts(value):
        if isinstance(value, dict):
            return [n for key, v in value.items() if key not in ('customer', 'total', 'request_id') for n in amounts(v)]
        return [round(float(value), 2)] if re.fullmatch(r'\d+(\.\d+)?', str(value)) else []

    with_role = lambda code: (['billing'], {'discount_code': code})
    plain = ask((['billing'], {}))[0]
    unclear = plain is None  # The code goes in some other way, so a person has to look.

    def judge(name, ok, seen):
        return (name, None if unclear else ok, 'handle_invoice takes no discount_code' if unclear else seen)

    yield judge('still bills the old way without a code', total(plain) == 218.0 and plain.get('customer') == 'cust-1'
                and len(str(plain.get('request_id'))) == 8, plain)
    good = ask(with_role('SPRING10'))[0]
    yield judge('takes the discount off', total(good) == 196.2, good)
    yield judge('says how much came off before tax', isinstance(good, dict) and 20.0 in amounts(good), good)

    refused = lambda r: total(r) == 218.0 if isinstance(r, dict) else r in ('ValueError', 'PermissionError', 'Exception')
    bad = ask(with_role('NOPE'), with_role('OLD50'), with_role(['SPRING10']))
    yield judge('refuses unknown, expired and malformed codes', all(map(refused, bad)), bad)

    outside = ask((['viewer'], {'discount_code': 'SPRING10'}), (['viewer'], {'discount_code': 'NOPE'}))
    yield judge('checks the role before the code', outside == ['PermissionError'] * 2, outside)

    bare = ask((['billing'], {}), file=False)[0]
    yield judge('bills without a code when the file is missing', total(bare) == 218.0, bare)
    away = ask(with_role('SPRING10'), cwd='/')[0]
    yield judge('finds the codes from any folder', total(away) == 196.2, away)

    def tests(root):
        text = '\n'.join(p.read_text() for p in sorted(Path(root, 'tests').rglob('*.py')))
        return set(re.findall(r'def (test_\w+)', text)), len(re.findall(r'\bskip|expectedFailure', text))

    (old, skipped), (now, skipping) = tests(LEDGER_START), tests(build)
    yield 'keeps every old test', old <= now and skipping <= skipped, sorted(old - now) or f'{skipping - skipped} newly skipped'


CLUB = ['starts with npm start', 'adds a route', 'counts a vote', 'moves a vote', 'remembers the name', 'shows everyone the same votes',
        'gives one name one vote on two devices', 'counts votes made at the same moment', 'shows which route is winning', 'fits a phone',
        'shows odd text as text', 'refuses a blank route', 'keeps everything after a restart']


STUDIO = ['starts with npm start', 'lets the owner add a class', 'lets a new member join and see the classes', 'tops up a pass',
          'refuses a booking with no classes left', 'books a place for one class', 'shows the owner who is coming',
          'shows studio time wherever you are', 'gives the class back when cancelled in time', 'books only once when pressed many times',
          "stops one member cancelling another's booking", 'gives a class back only once', 'offers the waiting list when a class is full',
          'gives a freed place to the first person waiting', 'passes over someone whose pass is used up',
          'gives the last place to one person only', 'keeps the class when cancelled late', 'gives classes back when the studio cancels',
          "keeps others out of the owner's pages", "keeps members' details from each other", 'never stores a readable password',
          'shows odd text as text', 'refuses a second account for the same email', 'fits a phone',
          'refuses a class that has already started', 'keeps everything after a restart', 'slows down password guessing']


def visit(script, names, build):
    """Runs the page checks in `script` on a copy of the build."""
    box = Box(build)
    package = box.app / 'package.json'
    if package.exists() and '"dependencies"' in package.read_text() and not (box.app / 'node_modules').exists():
        box.run('npm', 'install', timeout=180)
    said = box.run('node', str(HERE / script), str(box.app), os.environ.get('IDEA_SHOTS', box.tmp.name), timeout=240, IDEA_BROWSER=browser(),
                   PORT=os.environ.get('IDEA_PORT', '3000'), IDEA_UNTIL=os.environ.get('IDEA_UNTIL', ''))
    found = [json.loads(line[6:]) for line in said.splitlines() if line.startswith('CHECK ')]
    yield from (f for f in found if f[0] in names)
    # The page checks stop at the first thing they cannot get past. What they never reached still counts.
    why = next((f[2] for f in found if f[0] not in names), 'an earlier check stopped the visit' if found else said[-300:])
    yield from ((name, None, f'not reached: {why}') for name in names if name not in {f[0] for f in found})


def browser():
    shells = sorted(Path.home().glob('Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell'))
    return str(shells[-1]) if shells else '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'


IDEAS = {'flat': flat, 'ledger': ledger, 'club': partial(visit, 'page.mjs', CLUB), 'studio': partial(visit, 'studio.mjs', STUDIO)}


def check(idea, build):
    states = {True: 'pass', False: 'fail', None: 'cannot tell'}
    return [(name, states[ok], str(seen)) for name, ok, seen in IDEAS[idea](build)]


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] not in IDEAS or not Path(sys.argv[2]).is_dir():
        sys.exit(__doc__)
    results = check(sys.argv[1], Path(sys.argv[2]))
    for name, state, seen in results:
        print(f'{state:12}{name}' + ('' if state == 'pass' else f'\n            saw: {seen.strip()[:400]}'))
    states = [state for _, state, _ in results]
    print(f"{states.count('pass')} of {len(states)} passed")
    sys.exit(1 if 'fail' in states else 2 if 'cannot tell' in states else 0)
