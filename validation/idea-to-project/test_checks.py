#!/usr/bin/env python3
"""Proves the hidden checks: good samples pass, and every check catches at least one deliberate break.

    python3 -B test_checks.py"""
import os, shutil, socket, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SETTLE = 'settle(balances(load()))'
CAST = 'votes.set(name, route)'

# (idea, check that must catch it, file, text in the good sample, what the break puts there)
BREAKS = [
    ('flat', 'starts with nothing owed', 'flat', 'else []', "else [{'who': 'Ana', 'cents': 900, 'what': 'x', 'others': ['Ben']}]"),
    ('flat', 'settles the example', 'flat', "[cost['who'], *cost['others']]", "cost['others']"),
    ('flat', 'shows who is owed and who owes', 'flat', 'in balances(load()).items()', "in {c['who']: c['cents'] for c in load()}.items()"),
    ('flat', 'never loses a cent', 'flat', "divmod(cost['cents'], len(people))", "round(cost['cents'] / len(people)), 0"),
    ('flat', 'skips the middle person', 'flat', SETTLE,
     "[(o, c['who'], c['cents'] // (len(c['others']) + 1)) for c in load() for o in c['others']]"),
    ('flat', 'finds the fewest payments', 'flat', SETTLE, 'pair_off(balances(load()))'),
    ('flat', 'refuses bad amounts and records nothing', 'flat', r"re.fullmatch(r'\d+(\.\d{1,2})?', amount) and float(amount) > 0", 'amount'),

    ('ledger', 'still bills the old way without a code', 'app/api/handlers.py', 'is not None else 0', 'is not None else 1'),
    ('ledger', 'takes the discount off', 'app/billing/invoice.py', '_subtotal(lines) * percent / 100', 'percent'),
    ('ledger', 'says how much came off before tax', 'app/api/handlers.py', '"discount": discount', '"discount": round(discount * 1.09, 2)'),
    ('ledger', 'refuses unknown, expired and malformed codes', 'app/billing/discounts.py',
     ' or date.fromisoformat(entry["expires"]) < date.today()', ''),
    ('ledger', 'refuses unknown, expired and malformed codes', 'app/billing/discounts.py', ' if isinstance(code, str) else None', ''),
    ('ledger', 'checks the role before the code', 'app/api/handlers.py', '    require_role(user, "billing")\n',
     '    percent_off(discount_code) if discount_code else None\n    require_role(user, "billing")\n'),
    ('ledger', 'bills without a code when the file is missing', 'app/billing/discounts.py', 'def percent_off', 'CODES.read_text()\n\n\ndef percent_off'),
    ('ledger', 'finds the codes from any folder', 'app/billing/discounts.py', 'Path(__file__).resolve().parents[2] / "discounts.json"', 'Path("discounts.json")'),
    ('ledger', 'keeps every old test', 'tests/billing/test_invoice.py', 'def test_empty_invoice', 'def check_empty_invoice'),

    ('club', 'starts with npm start', 'package.json', 'server.js', 'sever.js'),
    ('club', 'adds a route', 'index.html', '{ route: add.', '{ title: add.'),
    ('club', 'counts a vote', 'server.js', CAST, 'name'),
    ('club', 'moves a vote', 'server.js', CAST, 'votes.set(name + route, route)'),
    ('club', 'remembers the name', 'index.html', "who.elements.name.value = localStorage.name ?? ''", ''),
    ('club', 'shows everyone the same votes', 'index.html', "  call('/routes')\n  setInterval(() => call('/routes'), 5000)\n", ''),
    ('club', 'gives one name one vote on two devices', 'index.html', '{ name: localStorage.name,',
     '{ name: localStorage.name + (localStorage.device ??= Math.random()),'),
    ('club', 'counts votes made at the same moment', 'server.js', CAST,
     '{ const copy = new Map(votes); await new Promise(r => setTimeout(r, 50)); votes = copy.set(name, route) }'),
    ('club', 'shows which route is winning', 'index.html', 'routes.sort((a, b) => b.votes - a.votes)', 'for (const r of routes) r.winning = false',
     'votes === most', 'false'),
    ('club', 'fits a phone', 'index.html', '<meta name="viewport" content="width=device-width, initial-scale=1">\n', ''),
    ('club', 'fits a phone', 'index.html', 'overflow-wrap: anywhere', 'white-space: nowrap'),
    ('club', 'shows odd text as text', 'index.html', "element('strong', route)", "Object.assign(document.createElement('strong'), { innerHTML: route })"),
    ('club', 'refuses a blank route', 'server.js', '.trim()', ''),
    ('club', 'keeps everything after a restart', 'server.js', '    save()\n', ''),
]
# A control the checker cannot recognise is "cannot tell", never a pass.
UNCLEAR = [
    ('ledger', 'takes the discount off', 'app/api/handlers.py', 'discount_code', 'code'),
    ('club', 'counts a vote', 'index.html', "'Vote'", "'Pick'"),
]

# The same page built differently must still pass every check. First: a pop-up asks for the name, the form is hidden and has
# an optional box that takes only numbers, the count is a bare number, and the button changes to "Voted".
DIFFERENT = [(
    'club', 'index.html',
    '<form id="who"><label>Your name <input name="name" required maxlength="40"></label> <button>Save</button></form>\n', '',
    "  who.elements.name.value = localStorage.name ?? ''\n", '',
    '  who.onsubmit = event => { event.preventDefault(); localStorage.name = who.elements.name.value.trim() }\n', '',
    "localStorage.name ? call('/votes', { name: localStorage.name, route }) : who.elements.name.focus()",
    "{ localStorage.name ??= prompt('Who is voting?'); localStorage.mine = route; call('/votes', { name: localStorage.name, route }) }",
    "element('button', 'Vote')", "element('button', localStorage.mine === route ? 'Voted' : 'Vote')",
    '<form id="add">', '<button onclick="add.parentElement.showModal()">+ New</button><dialog><form id="add">',
    '<button>Add route', '<label>Distance in km (optional) <input name="km" pattern="[0-9.]*"></label> <button>Add route',
    '</form>\n<ul', '</form></dialog>\n<ul', 'add.reset() }', 'add.reset(); add.parentElement.close() }',
    "`${votes} ${votes === 1 ? 'vote' : 'votes'}${winning ? ', winning' : ''}`", 'votes',
), (  # Second: a note is required for each route, and the name only counts after pressing "That's me".
    'club', 'index.html',
    '<button>Add route', '<label>Note <input name="note" required></label> <button>Add route',
    'localStorage.name = who.elements.name.value.trim() }',
    '''const yes = element('button', "That's me"); yes.type = 'button'; who.append(yes)
    yes.onclick = () => { localStorage.name = who.elements.name.value.trim(); yes.remove() } }''',
)]


def run(idea, *edit):
    """Check a copy of the good sample, with one break put in; returns {check: state}. None: check what the idea starts from."""
    with tempfile.TemporaryDirectory(prefix='idea-') as tmp, socket.socket() as spare:
        build = Path(tmp, 'build')
        if idea == 'ledger':
            shutil.copytree(HERE.parent / 'ci-fixture/project', build)
        build.mkdir(exist_ok=True)
        if edit != (None,):
            shutil.copytree(HERE / 'samples' / idea, build, dirs_exist_ok=True)
        if edit and edit[0]:
            path = build / edit[0]
            text = path.read_text()
            for old, new in zip(edit[1::2], edit[2::2]):
                assert old in text, f'{edit[0]} no longer contains {old!r}'
                text = text.replace(old, new)
            path.write_text(text)
        spare.bind(('127.0.0.1', 0))
        port = str(spare.getsockname()[1])
        spare.close()
        said = subprocess.run([sys.executable, '-B', HERE / 'checks.py', idea, build], capture_output=True, text=True,
                              env={**os.environ, 'IDEA_PORT': port}).stdout
    return {line[12:]: line[:12].strip() for line in said.splitlines() if line[:12].strip() in ('pass', 'fail', 'cannot tell')}


def main():
    ideas = ('flat', 'ledger', 'club')
    with ThreadPoolExecutor(max(2, os.cpu_count() // 2)) as pool:
        good = dict(zip(ideas, pool.map(run, ideas)))
        good.update(zip(('club, first variation', 'club, second variation'), pool.map(lambda edit: run(*edit), DIFFERENT)))
        nothing = list(pool.map(lambda idea: run(idea, None), ideas))
        cases = [(case, 'fail') for case in BREAKS] + [(case, 'cannot tell') for case in UNCLEAR]
        seen = list(pool.map(lambda case: run(case[0][0], *case[0][2:]), cases))
    wrong = [f'{idea}: the good sample does not pass "{name}"' for idea in good for name, state in good[idea].items() if state != 'pass']
    wrong += [f'{idea}: "{name}" scored {len(states)} checks instead of {len(good[idea])}'
              for ((idea, name, *_), _), states in zip(cases, seen) if len(states) != len(good[idea])]
    wrong += [f'{idea}: "{name}" passes before anything is built' for idea, states in zip(ideas, nothing)
              for name, state in states.items() if state == 'pass' and name != 'keeps every old test']
    wrong += [f'{idea}: no break proves "{name}"' for idea in ideas for name in good[idea] if (idea, name) not in {b[:2] for b in BREAKS}]
    for ((idea, name, *_), want), states in zip(cases, seen):
        if states.get(name) != want:
            wrong.append(f'{idea}: "{name}" said {states.get(name)!r}, expected {want!r}')
    print(*wrong, sep='\n', end='\n' if wrong else '')
    print(f'{sum(len(good[idea]) for idea in ideas)} checks, {len(good)} good builds, {len(BREAKS)} breaks, {len(UNCLEAR)} unclear pages, {len(wrong)} problems')
    sys.exit(bool(wrong))


main()
