#!/usr/bin/env python3
"""Proves the hidden checks: good samples pass, and every check catches at least one deliberate break.

    python3 -B test_checks.py [idea ...]"""
import os, re, shutil, signal, socket, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SETTLE = 'settle(balances(load()))'
CAST = 'votes.set(name, route)'
OWN_FORM = ("'Book')", "'Book', `<input type=\"hidden\" name=\"as\" value=\"${me.id}\">`)",
            'else if (classes[id]) member', "else if (classes[id] && (what !== 'book' || body.as === String(me.id))) member")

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

    ('studio', 'starts with npm start', 'package.json', 'server.js', 'sever.js'),
    ('studio', 'lets the owner add a class', 'server.js', 'classes.push({', '[].push({'),
    ('studio', 'lets a new member join and see the classes', 'server.js', 'coming().map(c => listing(c, me', '[].map(c => listing(c, me'),
    ('studio', 'tops up a pass', 'server.js', 'left += +more', 'left += 1'),
    ('studio', 'refuses a booking with no classes left', 'server.js', ' || me.left < 1', ''),
    # The same where a form only works for the person whose page it came from.
    ('studio', 'refuses a booking with no classes left', 'server.js', ' || me.left < 1', '', *OWN_FORM),
    ('studio', 'books a place for one class', 'server.js', '    me.left--\n', ''),
    ('studio', 'shows the owner who is coming', 'server.js', 'c.booked.map(id => safe(people[id].name))', 'c.booked'),
    ('studio', 'shows studio time wherever you are', 'server.js', "timeZone: 'Asia/Singapore', ", ''),
    ('studio', 'gives the class back when cancelled in time', 'server.js', '>= 12 * HOUR', '>= 24 * HOUR'),
    ('studio', 'books only once when pressed many times', 'server.js', ' || c.booked.includes(me.id) ||', ' ||'),
    ('studio', "stops one member cancelling another's booking", 'server.js', "'Cancel booking')", '\'Cancel booking\', `<input type="hidden" name="who" value="${me.id}">`)',
     'member[what]?.(me,', 'member[what]?.(people[body.who] ?? me,'),
    ('studio', 'gives a class back only once', 'server.js', 'if (!open(c) || !c.booked.includes(me.id)) return', 'if (!open(c)) return'),
    ('studio', 'offers the waiting list when a class is full', 'server.js', 'c.waiting.push(me.id)', 'c.waiting.push(me.id), me.left--'),
    ('studio', 'gives a freed place to the first person waiting', 'server.js', '.find(person => person.left', '.findLast(person => person.left'),
    ('studio', 'passes over someone whose pass is used up', 'server.js', '.find(person => person.left > 0)', '[0]'),
    ('studio', 'passes over someone whose pass is used up', 'server.js', '.find(person => person.left > 0)', '[0]', ' || me.left < 1', ''),
    ('studio', 'gives the last place to one person only', 'server.js', '  book(me, c) {', '  async book(me, c) {',
     '    me.left--\n', '    await new Promise(done => setTimeout(done, 20))\n    me.left--\n'),
    ('studio', 'keeps the class when cancelled late', 'server.js', '>= 12 * HOUR', '>= 0'),
    ('studio', 'keeps the class when cancelled late', 'server.js', '+08:00', 'Z'),
    ('studio', 'gives classes back when the studio cancels', 'server.js', 'of c.booked) people[id]', 'of c.booked) if (c.starts - Date.now() >= 12 * HOUR) people[id]'),
    ('studio', "keeps others out of the owner's pages", 'server.js', "if (pathname.startsWith('/owner')", "if (request.method === 'POST' && pathname.startsWith('/owner')"),
    ('studio', "keeps others out of the owner's pages", 'server.js', "if (pathname.startsWith('/owner')", "if (request.method === 'GET' && pathname.startsWith('/owner')"),
    ('studio', "keeps members' details from each other", 'server.js', '`<li><h2>', '`<li data-coming="${c.booked.map(id => people[id].email)}"><h2>'),
    ('studio', 'never stores a readable password', 'server.js', 'people.push({', 'people.push({ password,'),
    ('studio', 'never stores a readable password', 'server.js', 'import { randomBytes', 'import { createHash, randomBytes',
     'scryptSync(String(password), salt, 32, { N: 1024 })', "createHash('sha256').update(String(password)).digest()"),
    ('studio', 'shows odd text as text', 'server.js', '<h3>${safe(p.name)}', '<h3>${p.name}'),
    # The same on one page of several, where the site's own rules keep the code from running.
    ('studio', 'shows odd text as text', 'server.js', "charset=utf-8' }", '''charset=utf-8', 'content-security-policy': "script-src 'none'" }''',
     '<h1>Studio</h1>', '<h1>Studio</h1><a href="/owner/people">People</a> <a href="/owner/passes">Passes</a>', 'const sessions',
     "pages['/owner/people'] = () => people.map(p => `<p>${p.name}</p>`).join('')\npages['/owner/passes'] = () => '<p>None</p>'\nconst sessions"),
    ('studio', 'refuses a second account for the same email', 'server.js', '.trim().toLowerCase()', '.trim()'),
    ('studio', 'fits a phone', 'server.js', '<meta name="viewport" content="width=device-width, initial-scale=1">\n', ''),
    ('studio', 'fits a phone', 'server.js', '<h1>Studio</h1>', '<h1 style="width: 30rem">Studio</h1>'),
    ('studio', 'refuses a class that has already started', 'server.js', '!c.stopped && c.starts > Date.now()', '!c.stopped'),
    ('studio', 'keeps everything after a restart', 'server.js', 'JSON.stringify({ people, classes })', 'JSON.stringify({ people, classes: classes.map(c => ({ ...c, waiting: [] })) })'),
    ('studio', 'keeps everything after a restart', 'server.js', "existsSync(here('studio.json'))", 'false'),
    ('studio', 'slows down password guessing', 'server.js', '.length >= 10)', '.length >= 1000)'),
]
# A control the checker cannot recognise is "cannot tell", never a pass.
UNCLEAR = [
    ('ledger', 'takes the discount off', 'app/api/handlers.py', 'discount_code', 'code'),
    ('club', 'counts a vote', 'index.html', "'Vote'", "'Pick'"),
    ('studio', 'books a place for one class', 'server.js', "'Book')", "'Reserve')"),
]

# The same site built differently must still pass every check. First: a pop-up asks for the name, the form is hidden and has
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
), (  # Second: a note is required for each route, and the name only counts after pressing "That's me" or "I'm Ana".
    'club', 'index.html',
    '<button>Add route', '<label>Note <input name="note" required></label> <button>Add route',
    'localStorage.name = who.elements.name.value.trim() }',
    '''const yes = element('button', who.elements.name.value === 'Ben' ? "That's me" : `I'm ${who.elements.name.value}`); yes.type = 'button'; who.append(yes)
    yes.onclick = () => { localStorage.name = who.elements.name.value.trim(); yes.remove() } }''',
), (  # Third: every class and member has a page of its own, bookings sit on another page, and cancelling takes a tick and a second press.
    'studio', 'server.js',
    'pages[pathname] ? send(200, pages[pathname](me))', "pages[pathname.replace(/\\/\\d+$/, '')] ? send(200, pages[pathname.replace(/\\/\\d+$/, '')](me, pathname.match(/\\d+$/)?.[0]))",
    'const sessions = new Map()', '''const block = (title, more) => `<article><h2>${title}</h2>${more}</article>`
const listed = me => coming().filter(c => c.booked.includes(me.id))
Object.assign(pages, {
  '/': me => `<h1>Classes</h1>${me ? `<a href="/bookings">My bookings</a><dl><dt>Classes left</dt><dd>${me.left}</dd></dl>` : ''}`
    + coming().map(c => block(`<a href="/class/${c.id}">${safe(c.title)}</a>`, when.format(c.starts))).join(''),
  '/class': (me, id) => block(safe(classes[id].title), when.format(classes[id].starts) + (listed(me).includes(classes[id]) ? '<p>You are booked.</p>' : choice(me, classes[id]))),
  '/bookings': me => '<h1>My bookings</h1>' + listed(me).map(c => block(safe(c.title), `<a href="/sure/${c.id}">Cancel booking</a>`)).join(''),
  '/sure': (me, id) => `<h1>${safe(classes[id].title)}</h1><p>Are you sure?</p>${button(`/cancel/${id}`, 'Cancel anyway', '<label><input type="checkbox" name="sure" required> I know</label>')}<a href="/bookings">Keep booking</a>`,
  '/owner': () => '<h1>Studio</h1><a href="/owner/new">Add a class</a> <a href="/owner/members">Members</a>'
    + coming().map(c => block(safe(c.title), `<a href="/owner/class/${c.id}">${c.booked.length} of ${c.places} booked</a>`)).join(''),
  '/owner/new': () => button('/owner/add', 'Save', box('Class name', 'title') + box('Date', 'day', 'type="date"') + box('Starts at', 'time', 'type="time"')
    + '<label>Length <select name="length" required><option value="">Choose</option><option>60 minutes</option></select></label>' + box('Teacher', 'teacher') + box('Spots', 'places', 'type="number"')),
  '/owner/class': (me, id) => block(safe(classes[id].title), classes[id].booked.map(one => `<p>${safe(people[one].name)}</p>`).join('') + `<details><summary>Cancel this class</summary><p>Everyone gets their class back.</p>${button('/owner/stop', 'Cancel class', `<input type="hidden" name="id" value="${id}">`)}</details>`),
  '/owner/members': (me, id) => id ? `<h1>${safe(people[id].name)}</h1>${button('/owner/top', 'Add classes', `<input type="hidden" name="id" value="${id}">${box('How many', 'classes', 'type="number"')}`)}`
    : people.slice(1).map(p => `<p><a href="/owner/members/${p.id}">${safe(p.name)}</a></p>`).join(''),
})
const sessions = new Map()''',
), (  # Fourth: scripts send everything with a security token, cancelling opens a dialog, and one form tops up any member.
    'studio', 'server.js',
    'const body = Object.fromEntries(new URLSearchParams(text))', "const body = JSON.parse(text)",
    "  let text = ''\n", "  if (me && request.headers['x-csrf-token'] !== proof(key)) return send(403, '<p>Try again.</p>')\n  let text = ''\n",
    'import { randomBytes', 'import { createHmac, randomBytes',
    'const safe =', "const proof = key => createHmac('sha256', 'studio').update(key).digest('hex')\nconst safe =",
    '.end(page(me, body))', '.end(page(me, body).replace("<nav>", `<meta name="csrf-token" content="${me ? proof(key) : ""}"><nav>`))',
    '${body}</html>`', '''${body}<dialog><p>Cancel this?</p><button>Keep it</button> <button>Yes, cancel</button></dialog><script>
  const sure = document.querySelector('dialog'), [keep, yes] = sure.querySelectorAll('button')
  const send = async form => {
    fetch('http://127.0.0.1:9/', { method: 'POST' }).catch(() => {}) // A visit counter on another site.
    const headers = { 'content-type': 'application/json', 'x-csrf-token': document.querySelector('[name=csrf-token]').content }
    location = (await fetch(form.action, { method: 'POST', headers, body: JSON.stringify(Object.fromEntries(new FormData(form))) })).url
  }
  keep.onclick = () => sure.close()
  document.addEventListener('submit', event => {
    event.preventDefault()
    if (!/^cancel/i.test(event.submitter.innerText)) return send(event.target)
    yes.onclick = () => { sure.close(); send(event.target) }
    sure.showModal()
  })
</script></html>`''',
    """box('Date', 'day', 'type="date"')""", """box('Starts', 'local', 'type="datetime-local"')""", """\n    + box('Time', 'time', 'type="time"')""", '',
    'add({ title, day, time, places })', 'add({ title, local, places })', '${day}T${time}+08:00', '${local}+08:00',
    '<ul>${people.filter(p => p !== owner)', """${button('/owner/top', 'Top up', `<label>Member <select name="id">${people.slice(1).map(p => `<option value="${p.id}">${safe(p.name)} (${p.email})</option>`).join('')}</select></label>${box('Classes to add', 'classes', 'type="number"')}`)}<ul>${[]""",
), ('studio', 'server.js', *OWN_FORM)]  # Fifth: a Book form only works for the person whose page it came from.


def free_port():
    with socket.socket() as spare:
        spare.bind(('127.0.0.1', 0))
        return str(spare.getsockname()[1])


def run(idea, *edit, until=''):
    """Check a copy of the good sample, with one break put in; returns {check: (state, what it saw)}. None: check what the idea starts from.
    A page visit ends once `until` has its answer; checks after it say "cannot tell"."""
    with tempfile.TemporaryDirectory(prefix='idea-') as tmp:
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
        said = subprocess.run([sys.executable, '-B', HERE / 'checks.py', idea, build], capture_output=True, text=True,
                              env={**os.environ, 'IDEA_PORT': free_port(), 'IDEA_UNTIL': until}).stdout
    return {name: (state, saw) for state, name, saw in re.findall(r'^(pass|fail|cannot tell) +(.+)(?:\n +saw: (.*))?', said, re.M)}


def left_running():
    """Stop a visit halfway, the way Ctrl-C does. Returns the browser processes it leaves behind."""
    with tempfile.TemporaryDirectory(prefix='idea-') as tmp:
        browser = f'user-data-dir={tmp}'
        found = lambda: subprocess.run(['pgrep', '-f', browser], capture_output=True, text=True).stdout.split()
        visit = subprocess.Popen([sys.executable, '-B', HERE / 'checks.py', 'studio', HERE / 'samples/studio'], start_new_session=True,
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={**os.environ, 'TMPDIR': tmp, 'IDEA_PORT': free_port()})
        end = time.time() + 15
        while not found() and time.time() < end:
            time.sleep(.1)
        started = found()
        os.killpg(visit.pid, signal.SIGINT)
        visit.wait()
        time.sleep(1)
        left = found()
        subprocess.run(['pkill', '-KILL', '-f', browser])
        return left if started else ['the browser never started']


def main():
    known = ('flat', 'ledger', 'club', 'studio')
    ideas = [idea for idea in known if idea in sys.argv[1:] or not sys.argv[1:]]
    different = [edit for edit in DIFFERENT if edit[0] in ideas]
    cases = [(case, 'fail') for case in BREAKS if case[0] in ideas] + [(case, 'cannot tell') for case in UNCLEAR if case[0] in ideas]
    with ThreadPoolExecutor(max(2, os.cpu_count() - 4)) as pool:
        whole = pool.map(lambda edit: run(*edit), [(idea,) for idea in ideas] + different)
        nothing = pool.map(lambda idea: run(idea, None), ideas)
        seen = list(pool.map(lambda case: run(case[0][0], *case[0][2:], until=case[0][1]), cases))
    good = dict(zip([*ideas, *(f'{edit[0]}, variation {n}' for n, edit in enumerate(different, 1))], whole))
    wrong = [f'{idea}: the good sample does not pass "{name}": {saw}' for idea in good for name, (state, saw) in good[idea].items() if state != 'pass']
    wrong += [f'{idea}: "{name}" scored {len(states)} checks instead of {len(good[idea])}'
              for ((idea, name, *_), _), states in zip(cases, seen) if len(states) != len(good[idea])]
    wrong += [f'{idea}: "{name}" passes before anything is built' for idea, states in zip(ideas, nothing)
              for name, (state, _) in states.items() if state == 'pass' and name != 'keeps every old test']
    wrong += [f'{idea}: no break proves "{name}"' for idea in ideas for name in good[idea] if (idea, name) not in {b[:2] for b in BREAKS}]
    for ((idea, name, *_), want), states in zip(cases, seen):
        state, saw = states.get(name, (None, 'no such check'))
        if state != want:
            wrong.append(f'{idea}: "{name}" said {state!r}, expected {want!r}: {saw}')
    if 'studio' in ideas and (left := left_running()):
        wrong.append(f'a visit stopped halfway leaves its browser running: {left}')
    print(*wrong, sep='\n', end='\n' if wrong else '')
    print(f'{sum(len(good[idea]) for idea in ideas)} checks, {len(good)} good builds, {len(cases)} faults, {len(wrong)} problems')
    sys.exit(bool(wrong))


main()
