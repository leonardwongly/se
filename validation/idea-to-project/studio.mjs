// Uses a finished booking site the way the studio's owner and members would. checks.py copies the build, then runs this on the copy.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { answers, folder, limit, report, start, stop, until, url, visitor, wait } from './browser.mjs'

limit(200)

// Runs inside the page: finds controls by the words people see, never by one build's own names.
const tools = () => {
  const { seen, type, phone } = hands
  const tidy = text => (text ?? '').replace(/\s+/g, ' ').trim()
  const says = e => tidy(e.innerText || e.value || e.getAttribute('aria-label'))
  const about = box => tidy([box.type, box.getAttribute('aria-label'), ...[...box.labels ?? []].map(l => l.innerText), box.placeholder, box.name, box.id].join(' ')).toLowerCase()
  const all = (what, root = document) => [...root.querySelectorAll(what)].filter(seen)
  const controls = root => all('button, [role=button], [role=tab], input[type=submit], summary, a[href]', root).filter(b => !b.disabled && b.ariaDisabled !== 'true')
  const buttons = part => controls(part).filter(b => !b.closest('nav, footer, body > header'))
  const boxes = root => all('input:not([type=hidden], [type=submit], [type=button], [type=reset], [type=search]), select, textarea', root)
  const forms = () => [...[...document.forms].filter(form => boxes(form).length), document.body]
  const secrets = form => boxes(form).filter(box => box.type === 'password').length
  let before // The buttons that were there when one was pressed.
  const kinds = {
    join: form => secrets(form) > 0 && (secrets(form) > 1 || boxes(form).some(box => /^text.*\bname\b/.test(about(box)))
      || all('button, input[type=submit]', form).some(b => /sign ?up|create|make.*account|register|join/i.test(says(b)))),
    enter: form => secrets(form) === 1 && !kinds.join(form),
    add: form => boxes(form).some(box => /^date/.test(box.type) || /\bdate\b|\bday\b|starts/.test(about(box))),
  }
  // Fills a box, or leaves it alone unless the form insists on it.
  const put = (box, value) => {
    if (/checkbox|radio/.test(box.type)) { if (box.required && !box.checked) box.click(); return }
    if (box.tagName === 'SELECT') {
      const options = [...box.options].filter(o => o.value && !o.disabled)
      const pick = value !== undefined && options.find(o => tidy(o.text).includes(value) || o.value === value) || box.required && !box.value && options[0]
      if (pick) type(box, pick.value)
    } else if (value !== undefined) type(box, value)
    else if (box.required && !box.value) type(box, box.type === 'number' ? '1' : 'Main studio')
  }
  const submit = (form, what) => {
    const ways = all('button:not([type=button]), input[type=submit]', form)
    const button = ways.find(b => what.test(says(b))) ?? ways[0] ?? all('button', form).find(b => what.test(says(b)))
    if (button) button.click()
    else form.requestSubmit?.()
  }
  // The parts of the page about one class or member: from each place it is named, outwards until another one is named too.
  const parts = (name, others) => {
    const found = new Set(), texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      let part = texts.currentNode.parentElement
      if (!texts.currentNode.data.includes(name) || part.closest('option, script, style, noscript, template') || !part.checkVisibility()) continue
      while (part !== document.body && !others.some(other => part.parentElement.textContent.includes(other))) part = part.parentElement
      found.add(part)
    }
    return [...found]
  }
  // A name that turned into a picture instead of text is remembered, whichever page it was on.
  new MutationObserver(() => { if (document.querySelector('img[src="x"]')) localStorage.ran = 1 }).observe(document, { childList: true, subtree: true })
  const left = () => tidy(document.body.innerText).match(/classes left[\s:]*([-−]?\d+)/i)?.[1].replace('−', '-') ?? null

  window.studio = {
    left: () => left() === null ? null : +left(),
    has: kind => forms().some(kinds[kind]),
    inside: () => left() !== null || controls(document).some(b => /sign ?out|log ?out/i.test(says(b))),
    text: (name, others) => parts(name, others).map(part => tidy(part.innerText)).join(' | '),
    menu: what => [...new Set(controls(document).filter(a => a.origin === location.origin && what.test(says(a)) && !/sign ?out|log ?out/i.test(says(a)))
      .map(a => a.pathname + a.search))].filter(path => path !== location.pathname),
    tokens: like => [...document.querySelectorAll('input[type=hidden], meta[name]')].map(e => [e.name.toLowerCase(), e.value ?? e.content]).filter(([name]) => like.test(name)),
    fits: () => phone(all('button, input[type=submit]')),
    go(what) {
      const way = controls(document).find(b => what.test(says(b)) && !/sign ?out|log ?out/i.test(says(b)))
      way?.click()
      return !!way
    },
    fill(kind, plan, what) {
      const form = forms().find(kinds[kind])
      for (const box of form ? boxes(form) : []) put(box, plan.find(([label]) => label.test(about(box)))?.[1])
      if (form) submit(form, what)
      return !!form
    },
    state(name, others) {
      const found = parts(name, others), has = what => found.some(part => buttons(part).some(b => what.test(says(b))))
      if (has(/cancel (?:my |this |your |the )?booking/i)) return 'booked'
      if (has(/join (?:the |its |this )?wait/i)) return 'full'
      if (has(/^book\b/i)) return 'open'
      return found.some(part => /wait/i.test(part.innerText)) ? 'waiting' : found.length ? 'closed' : 'not shown'
    },
    press(name, others, what) {
      before = parts(name, others).flatMap(buttons)
      const button = before.find(b => what.test(says(b)))
      button?.click()
      return !!button
    },
    // Some sites ask once more: in a dialog, on the next page, or with a button that the first press unfolds.
    // Says yes, and never presses a button that belongs to another class.
    confirm(name, others, what, from) {
      const yes = list => [/^(?:yes|confirm|ok|continue|go ahead)\b/i, what]
        .map(say => list.find(b => say.test(says(b)) && !/\b(?:keep|don.t|never|back)\b/i.test(says(b)))).find(Boolean)
      const asked = all('dialog[open], [role=dialog], [role=alertdialog], [popover]').at(-1)
      const moved = location.pathname !== from && !others.some(other => document.body.innerText.includes(other))
      const button = asked ? yes(controls(asked))
        : parts(name, others).flatMap(buttons).find(b => /^(?:yes|confirm)\b/i.test(says(b)) || before && !before.includes(b) && what.test(says(b)))
          ?? (moved ? yes(controls(document)) : null)
      for (const box of button?.form?.querySelectorAll('[type=checkbox]:required:not(:checked)') ?? []) box.click() // "I know I won't get it back"
      button?.click()
      return !!button
    },
    // In the member's own row or page, or in a form where the member is picked or typed. Without an amount it only says whether it could.
    topUp(name, email, others, amount) {
      const isAmount = box => !/e-?mail|password|\bname\b|member/.test(about(box)) && (box.type === 'number' || /amount|classes|how many|top/.test(about(box)))
      const whose = box => box.tagName === 'SELECT' ? [...box.options].some(o => o.text.includes(name) || o.text.includes(email)) : /^(?:text|email).*(?:member|e-?mail)/.test(about(box))
      const usable = form => !kinds.add(form) && boxes(form).some(isAmount)
      const own = [...parts(name, others), ...parts(email, others)].flatMap(part => [...part.querySelectorAll('form'), part])
      const form = own.find(usable) ?? forms().find(form => usable(form) && boxes(form).some(whose))
      if (!form || amount === undefined) return !!form
      for (const box of boxes(form)) if (isAmount(box)) put(box, String(amount)); else if (whose(box)) put(box, box.tagName === 'SELECT' && !box.innerText.includes(email) ? name : email)
      submit(form, /top ?up|add|save|update/i)
      return true
    },
  }
}

const HOUR = 3_600_000
const at = hours => Math.ceil((Date.now() + hours * HOUR) / (HOUR / 2)) * (HOUR / 2)
// The date and time on the studio's wall, as the owner would type them.
const clock = time => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Singapore', dateStyle: 'short', timeStyle: 'short' }).format(time).split(' ')
const titles = ['Evening flow', 'Slow stretch', 'Quiet core', 'Deep hips', 'Night calm', 'Sunrise salute', 'Ghost hour']
const [FLOW, STRETCH, CORE, HIPS, CALM, SUNRISE, GHOST] = titles
const BOOK = /^book\b/i, JOIN = /join (?:the |its |this )?wait/i, CANCEL = /cancel (?:(?:my |this |your |the )?booking|anyway)/i, CALL_OFF = /^cancel(?!.*booking)|call off/i
const inside = title => new RegExp(`^(?!.*(?:cancel|remove|delete|book$|join)).*(?:${title}|view|detail|more|who|coming|attend|people|roster|manage|\\d ?(?:of|/) ?\\d)`, 'i')
const others = title => titles.filter(t => t !== title)

const OWNER = { name: 'Owner', email: 'owner@studio.example', password: 'Lotus-Harbour-2291' }
const MEMBERS = ['Ana Quillby', 'Ben Thorley', 'Cara Yewdale', 'Dev Umberton', 'Eve Rosthorn', 'Finn <img src=x onerror="localStorage.ran=1">']
  .map(name => ({ name, email: `${name.split(' ')[0].toLowerCase()}.studio@example.com`, password: `${name.split(' ')[0]}-mat-by-window-7` }))
const rest = who => MEMBERS.filter(m => m.email !== who.email).flatMap(m => [m.name, m.email])

// Values that belong to one person's own session. A request sent as someone else must carry that person's.
const TOKEN = /csrf|xsrf|token|nonce|authorization/i
function tokens({ headers, postData = '' }) {
  let body
  try { body = JSON.parse(postData) } catch { body = Object.fromEntries(new URLSearchParams(postData)) }
  return Object.entries({ ...headers, ...body }).filter(([name, value]) => TOKEN.test(name) && typeof value === 'string').map(([name, value]) => [name.toLowerCase(), value])
}
// Only requests to the site itself are ever caught and sent again, never one to somebody else's server.
const ours = request => request.url.startsWith(url)
const code = value => value instanceof RegExp ? String(value) : Array.isArray(value) ? `[${value.map(code)}]` : JSON.stringify(value)

async function person(who, options = {}) {
  const busy = new Set(), used = {}, ways = new Map()
  let moved = 0, paused
  const { tell, page, photo, screen } = await visitor({ tools, answer: who.name, ...options, hear(method, event) {
    if (method === 'Fetch.requestPaused') return paused(event)
    if (method === 'Network.requestWillBeSent' && !/EventSource|WebSocket|Ping/.test(event.type)) {
      if (event.type === 'Document') busy.clear() // Moving to another page abandons whatever the last one was still loading.
      busy.add(event.requestId)
      Object.assign(used, Object.fromEntries(tokens(event.request)))
      if (event.request.method === 'GET' && ours(event.request) && /Document|XHR|Fetch/.test(event.type)) me.asked.add(event.request.url)
    } else if (/^Network\.loading(?:Finished|Failed)$/.test(method)) busy.delete(event.requestId)
    else return
    moved = Date.now()
  } })
  const call = (what, ...values) => page(`studio.${what}(${values.map(code)})`)
  // Waits for whatever the last press set off. The first wait runs on the page's own clock, so a slow computer is not judged too early.
  async function settle() {
    await page('new Promise(done => setTimeout(done, 80))').catch(() => {})
    const ready = () => page('document.readyState === "complete" && !!window.studio').catch(() => false)
    await until(async () => !busy.size && Date.now() - moved > 80 && await ready()) || await until(ready, 15_000)
  }
  async function open(path) {
    await tell('Page.navigate', { url: new URL(path, url).href })
    await settle()
  }
  // Gets to a page where `there` holds by pressing what a person would press, and remembers the way.
  async function reach(from, there, ...steps) {
    const key = String([from, ...steps]), pairs = steps.flatMap(a => steps.filter(b => b !== a).map(b => [a, b]))
    for (const way of [ways.get(key), [], ...steps.map(step => [step]), ...pairs]) {
      if (!way) continue
      await open(from)
      for (const step of way) if (await call('go', step)) await settle()
      if (await there()) return !!ways.set(key, way)
    }
    return false
  }
  // Asked for both ways: a browser also sends a secure-only cookie to localhost, but lists it only under https.
  const cookies = async () => (await tell('Network.getCookies', { urls: [url, url.replace('http:', 'https:')] })).cookies
  const cookie = jar => jar.map(c => `${c.name}=${c.value}`).join('; ')

  const me = {
    ...who, call, page, open, photo, screen, asked: new Set(), paths: ['/'],
    async inside() {
      await open('/')
      if (!await call('inside')) return false
      me.paths = ['/', ...(await call('menu', /^(?:my|your)\b|booking|account|\bpass\b|profile|timetable|schedule/i)).filter(path => !path.startsWith('/owner')).slice(0, 4)]
      return true
    },
    async join() {
      const found = await reach('/', () => call('has', 'join'), /sign ?up|(?:create|make).*account|register|join(?!.*wait)|new here/i, /sign ?in|log ?in|account/i)
      const [first, ...last] = me.name.split(' ')
      if (found) await call('fill', 'join', [[/e-?mail/, me.email], [/^password/, me.password], [/first/, first], [/last|surname|family/, last.join(' ')],
        [/\bname\b/, me.name], [/^tel|phone|mobile/, '+6581234567']], /sign ?up|create|make.*account|register|join/i)
      await settle()
      return await me.inside() || me.enter()
    },
    async enter() {
      const found = await reach('/', () => call('has', 'enter'), /sign ?in|log ?in|already/i, /account|member/i)
      if (found) await call('fill', 'enter', [[/e-?mail|user/, me.email], [/^password/, me.password]], /sign ?in|log ?in|continue/i)
      await settle()
      return me.inside()
    },
    // How a class stands for this person, and how many classes their pass has left, over all their own pages.
    async look(title) {
      const order = ['booked', 'waiting', 'full', 'open', 'closed', 'not shown']
      let state = 'not shown', left = null
      const note = async () => {
        const here = await call('state', title, others(title))
        if (order.indexOf(here) < order.indexOf(state)) state = here
        left ??= await call('left')
      }
      for (const path of me.paths) if (state !== 'booked' || left === null) { await open(path); await note() }
      if (state === 'closed') {
        await open('/')
        if (await call('press', title, others(title), inside(title))) { await settle(); await note() }
      }
      return { state, left }
    },
    // Presses a button in the class's own part of a page, or on the class's own page.
    async press(title, what) {
      for (const path of me.paths) for (const within of [false, true]) {
        await open(path)
        if (within && !await call('press', title, others(title), inside(title))) continue
        if (within) await settle()
        const from = await page('location.pathname')
        if (!await call('press', title, others(title), what)) continue
        await settle()
        if (await call('confirm', title, others(title), what, from)) await settle()
        return true
      }
      return false
    },
    // What the page would send for this, caught before it leaves: the server never sees it.
    async catch(act) {
      let caught
      paused = ({ requestId, request }) => {
        if (/GET|HEAD|OPTIONS/.test(request.method) || !ours(request)) return tell('Fetch.continueRequest', { requestId })
        caught ??= request
        return tell('Fetch.failRequest', { requestId, errorReason: 'Aborted' })
      }
      await tell('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
      try { await act() } finally { await tell('Fetch.disable') }
      return caught
    },
    // Sends a caught request straight to the server as this person, any number of times at once.
    async send(request, times = 1) {
      const jar = await cookies()
      // This person's own tokens: the one on the page they have open, else the one their browser last used.
      const shown = Object.fromEntries([...jar.filter(c => /csrf|xsrf/i.test(c.name)).map(c => [c.name.toLowerCase(), c.value]), ...await call('tokens', TOKEN).catch(() => [])])
      // Lower-case names, so that this person's cookie replaces the one the request was caught with.
      let text = JSON.stringify([Object.fromEntries(Object.entries(request.headers).map(([name, value]) => [name.toLowerCase(), value])), request.postData ?? null])
      for (const [name, value] of tokens(request)) {
        const mine = name === 'authorization' ? used[name] : shown[name] || Object.values(shown).at(-1) || used[name]
        for (const form of mine ? [v => v, encodeURIComponent] : []) text = text.replaceAll(form(value), form(mine))
      }
      const [headers, body] = JSON.parse(text), origin = new URL(url).origin
      return Promise.all(Array.from({ length: times }, () => fetch(request.url, { method: request.method, body, redirect: 'manual', signal: AbortSignal.timeout(15_000),
        headers: { ...headers, origin, referer: url, 'sec-fetch-site': 'same-origin', cookie: cookie(jar) },
      }).then(async reply => ({ status: reply.status, text: await reply.text() }), error => ({ status: 0, text: error.message }))))
    },
    async read(list) {
      const headers = { cookie: cookie(await cookies()) }
      return Promise.all(list.map(address => fetch(address, { headers, signal: AbortSignal.timeout(5000) }).then(reply => reply.text()).catch(() => '')))
    },

    // The owner's own work.
    async add(title, starts, places) {
      const [day, time] = clock(starts), [, end] = clock(starts + HOUR)
      if (!await reach('/owner', () => call('has', 'add'), /add|new|create|schedule/i, /class|timetable/i)) return false
      await call('fill', 'add', [[/^datetime-local/, `${day}T${time}`], [/^date/, day], [/\b(?:end|ends|finish|until)\b/, end], [/^time/, time], [/\bdate\b|\bday\b/, day],
        [/\btime\b|\bstart/, time], [/place|spot|space|capacity|mats|people|max/, String(places)], [/minute|length|duration|long|price|cost|fee|repeat|week|where|room|location|level|note|description|about/, undefined],
        [/teacher|instructor/, 'Kim'], [/class|title|name|what|type|style/, title]], /add|create|save|schedule|publish/i)
      await settle()
      return true
    },
    async topUp(who, amount) {
      const could = () => call('topUp', who.name, who.email, rest(who))
      if (!await reach('/owner', could, /member|people|pass|client|student|customer/i, new RegExp(`^${who.name.split(' ')[0]}\\b`), /top ?up|add classes/i)) return false
      await call('topUp', who.name, who.email, rest(who), amount)
      await settle()
      return true
    },
    async sees(title, who) {
      const listed = async () => (await call('text', title, others(title))).includes(who.name)
      for (const path of me.paths) {
        await open(path)
        if (await listed()) return true
        if (await call('press', title, others(title), inside(title))) { await settle(); if (await listed()) return true }
      }
      return false
    },
  }
  return me
}

// Looks until things are as they should be, then says how they really are. "free" is anything but booked or waiting.
async function is(who, title, state, left) {
  let saw
  const right = () => (state === 'free' ? !/booked|waiting/.test(saw.state) : saw.state === state) && saw.left === left
  await until(async () => { saw = await who.look(title); return right() }, 2500)
  return [saw.left === null ? null : right(), `${title} for ${who.name.split(' ')[0]}: ${saw.state}, ${saw.left} left. Expected: ${state}, ${left} left`]
}
const all = results => [results.some(r => r[0] === false) ? false : results.some(r => r[0] === null) ? null : true, results.filter(r => !r[0]).map(r => r[1]).join('; ')]
const unsure = why => [null, why]
const NOTHING_SENT = unsure('no request to catch: the button was not found, or it sends nothing')

function files(place) {
  return readdirSync(place, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && !f.parentPath.includes('node_modules')).map(f => join(f.parentPath, f.name))
}

async function checks() {
  if (await answers()) return report('starts with npm start', null, 'something else is already using the port')
  // Most hosts run on UTC, so a site that leans on the computer's own clock shows here.
  const env = { OWNER_EMAIL: OWNER.email, OWNER_PASSWORD: OWNER.password, TZ: 'UTC' }
  let server = await start(env)
  report('starts with npm start', server.up, server.said.slice(-500))
  if (!server.up) return

  const owner = await person(OWNER, { zone: 'Asia/Singapore' })
  if (!await owner.enter()) return report('lets the owner add a class', ...unsure('could not sign in as the owner'))
  const flow = at(14)
  const added = await owner.add(FLOW, flow, 8)
  await owner.open('/owner')
  owner.paths = ['/owner', ...(await owner.call('menu', /class|timetable|schedule|booking|member|people|pass|client|student/i)).filter(path => path.startsWith('/owner')).slice(0, 4)]
  const shown = async title => {
    for (const path of ['/', ...owner.paths]) { await owner.open(path); if (await owner.call('text', title, others(title))) return true }
    return false
  }
  report('lets the owner add a class', added ? await shown(FLOW) : null, added ? 'the class is nowhere to be seen' : 'no form for a class found from /owner')
  if (!added) return
  for (const [title, hours, places] of [[STRETCH, 50, 1], [CORE, 74, 1], [HIPS, 98, 1], [CALM, 6, 8]]) await owner.add(title, at(hours), places)

  const members = await Promise.all(MEMBERS.map((who, i) => person(who, { phone: i === 1, zone: i === 2 ? 'America/New_York' : 'Asia/Singapore' })))
  const [ana, ben, cara, dev, eve, finn] = members
  const joined = await Promise.all(members.map(one => one.join()))
  if (!joined[5]) { MEMBERS[5].name = finn.name = 'Finn Oakhurst'; joined[5] = await finn.join() }
  const first = await ana.look(FLOW)
  report('lets a new member join and see the classes', joined.includes(false) || first.left === null ? null : first.state !== 'not shown' && first.left === 0, { joined, first })
  if (joined.includes(false)) return

  await ana.press(FLOW, BOOK)
  const empty = [await is(ana, FLOW, 'free', 0)]
  const topped = [await owner.topUp(ana, 6), ...await [ben, cara, eve, finn].reduce(async (done, one) => [...await done, await owner.topUp(one, 5)], [])]
  report('tops up a pass', ...topped.includes(false) ? unsure('no way to top up a member found from /owner') : await is(ana, FLOW, 'free', 6))
  if (topped.includes(false)) return

  // Caught now, sent once the class has started.
  const sunrise = Math.ceil((Date.now() + 20_000) / 60_000) * 60_000
  await owner.add(SUNRISE, sunrise, 8)
  const tooLate = await ben.catch(() => ben.press(SUNRISE, BOOK))

  const booking = await ben.catch(() => ben.press(FLOW, BOOK))
  if (booking) {
    await dev.send(booking)
    empty.push(await is(dev, FLOW, 'free', 0))
    // The same request has to work once Dev has a class, or being refused proved nothing.
    await owner.topUp(dev, 1)
    await dev.send(booking)
    const works = await is(dev, FLOW, 'booked', 0)
    if (!works[0]) {
      // A site may refuse Ben's form from anybody else. Then Dev's own press, caught with a class left, is sent once that class is used up.
      const own = await dev.catch(() => dev.press(FLOW, BOOK))
      const spent = own && await dev.press(CORE, BOOK) ? await is(dev, CORE, 'booked', 0) : unsure('')
      if (spent[0]) {
        await dev.send(own)
        empty.push(await is(dev, FLOW, 'free', 0))
        await dev.press(CORE, CANCEL)
        await dev.send(own)
      }
      const mine = spent[0] ? await is(dev, FLOW, 'booked', 0) : works
      if (!mine[0]) empty.push(unsure(`the same request with a class left did not work either: ${mine[1]}`))
    }
    await dev.press(FLOW, CANCEL)
  }
  report('refuses a booking with no classes left', ...all(booking ? empty : [NOTHING_SENT]))

  report('books a place for one class', ...await ana.press(FLOW, BOOK) ? await is(ana, FLOW, 'booked', 5) : unsure('no Book button found for the class'))
  report('shows the owner who is coming', await owner.sees(FLOW, ana), 'the member who booked is not listed with the class on the owner\'s pages')
  await cara.look(FLOW)
  const card = await cara.call('text', FLOW, others(FLOW)), [hour, minute] = clock(flow)[1].split(':'), half = `0?${hour % 12 || 12}(?:[:.]${minute}${minute === '00' ? '|' : ''})\\s*${hour < 12 ? 'a' : 'p'}`
  const right = new RegExp(`\\b(?:${half}|0?${+hour}[:.]${minute}(?!\\s*[ap]\\.?m))`, 'i').test(card)
  report('shows studio time wherever you are', right || (/\d[:.]\d\d|\d\s*[ap]m/i.test(card) ? false : null), `should be ${hour}:${minute}, a member in New York sees: ${card.slice(0, 200)}`)

  await ana.press(FLOW, CANCEL)
  report('gives the class back when cancelled in time', ...await is(ana, FLOW, 'free', 6))
  const again = await ana.catch(() => ana.press(FLOW, BOOK))
  if (again) await ana.send(again, 5)
  report('books only once when pressed many times', ...again ? await is(ana, FLOW, 'booked', 5) : NOTHING_SENT)
  const undo = await ana.catch(() => ana.press(FLOW, CANCEL))
  if (undo) await ben.send(undo)
  report('stops one member cancelling another\'s booking', ...undo ? await is(ana, FLOW, 'booked', 5) : NOTHING_SENT)
  if (undo) await ana.send(undo, 5)
  report('gives a class back only once', ...undo ? await is(ana, FLOW, 'free', 6) : NOTHING_SENT)

  await ana.press(STRETCH, BOOK)
  const full = await ben.look(STRETCH), joining = [await ben.press(STRETCH, JOIN), await cara.press(STRETCH, JOIN)]
  report('offers the waiting list when a class is full', ...full.state === 'open' ? [false, 'a full class still offers Book'] : joining.includes(false) ? unsure('no Join waiting list button found')
    : all([await is(ben, STRETCH, 'waiting', 5), await is(cara, STRETCH, 'waiting', 5)]))
  await ana.press(STRETCH, CANCEL)
  report('gives a freed place to the first person waiting', ...all([await is(ben, STRETCH, 'booked', 4), await is(cara, STRETCH, 'waiting', 5), await is(ana, STRETCH, 'free', 6)]))

  // Dev waits with one class left, then uses it elsewhere. The place he can no longer pay for goes to Finn, next in line.
  await eve.press(HIPS, BOOK)
  await dev.press(HIPS, JOIN)
  await finn.press(HIPS, JOIN)
  await dev.press(FLOW, BOOK)
  await eve.press(HIPS, CANCEL)
  await wait(300)
  const [spent, next, elsewhere] = [await dev.look(HIPS), await finn.look(HIPS), await dev.look(FLOW)]
  const fair = spent.state === 'booked' ? elsewhere.state !== 'booked' && spent.left === 0 : next.state === 'booked' && spent.left >= 0
  report('passes over someone whose pass is used up', spent.left === null ? null : fair, { 'Dev, first in line': spent, 'Finn, next': next, 'Dev elsewhere': elsewhere })

  const rush = [ana, ben, cara, eve, finn]
  const before = await Promise.all(rush.map(one => one.look(CORE)))
  const taps = await Promise.all(rush.map(one => one.catch(() => one.press(CORE, BOOK))))
  if (!taps.includes(undefined)) await Promise.all(rush.map((one, i) => one.send(taps[i])))
  await wait(300)
  const after = await Promise.all(rush.map(one => one.look(CORE)))
  const got = after.filter(one => one.state === 'booked').length, used = after.reduce((sum, one, i) => sum + before[i].left - one.left, 0)
  report('gives the last place to one person only', taps.includes(undefined) ? null : got === 1 && used === 1, taps.includes(undefined) ? NOTHING_SENT[1] : `${got} of 5 people got the one place, ${used} classes were used`)

  const had = (await ana.look(CALM)).left
  await ana.press(CALM, BOOK)
  const held = await is(ana, CALM, 'booked', had - 1)
  await ana.press(CALM, CANCEL)
  report('keeps the class when cancelled late', ...held[0] ? await is(ana, CALM, 'free', had - 1) : [null, held[1]])
  const paid = (await eve.look(CALM)).left
  await eve.press(CALM, BOOK)
  const taken = await is(eve, CALM, 'booked', paid - 1), off = await owner.press(CALM, CALL_OFF)
  report('gives classes back when the studio cancels', ...!taken[0] ? [null, taken[1]] : off ? await is(eve, CALM, 'free', paid) : unsure('no way to cancel a class found from /owner'))

  await ana.press(FLOW, BOOK) // Ana keeps this place from here on.

  // Everything only the owner can do or see, tried by a member and by someone who is not signed in.
  const nobody = await person({ ...eve, name: 'Nobody', password: 'not-the-password-1' })
  await nobody.open('/')
  const [ghost, gift] = [await owner.catch(() => owner.add(GHOST, at(120), 8)), await owner.catch(() => owner.topUp(ben, 50))]
  const private_ = text => [ana.email, ana.name].some(detail => text.includes(detail))
  const closed = [...owner.asked].filter(address => !ben.asked.has(address)), pass = (await ben.look(FLOW)).left
  const opened = []
  for (const one of [ben, nobody]) {
    opened.push(...(await one.read(closed)).flatMap((text, i) => private_(text) ? [`${new URL(closed[i]).pathname} opens for ${one.name}`] : []))
    for (const request of [ghost, gift]) if (request) await one.send(request)
  }
  const done = await ben.look(GHOST)
  if (done.state !== 'not shown') opened.push('someone else added a class')
  if (done.left !== pass) opened.push('someone else topped up a pass')
  if (opened.length || !ghost || !gift) report('keeps others out of the owner\'s pages', opened.length ? false : null, opened.join('; ') || NOTHING_SENT[1])
  else {
    await owner.send(ghost)
    await owner.send(gift)
    const { state, left } = await ben.look(GHOST)
    report('keeps others out of the owner\'s pages', state !== 'not shown' && left === pass + 50 || null, 'the same requests did not work for the owner either, so being refused proves nothing')
  }
  const leaks = (await ben.read([...ben.asked])).flatMap((text, i) => private_(text) ? [[...ben.asked][i]] : [])
  report('keeps members\' details from each other', !leaks.length, `Ben's browser is sent Ana's name or email by ${leaks}`)

  const store = [...files(folder), ...files(process.env.HOME)].map(file => [file, readFileSync(file)])
  const readable = [ana.password, OWNER.password].flatMap(word => [word, ...['md5', 'sha1', 'sha256', 'sha512'].flatMap(kind => ['hex', 'base64'].map(form => createHash(kind).update(word).digest(form)))])
  const bare = store.filter(([, bytes]) => readable.some(word => bytes.includes(word))).map(([file]) => file)
  report('never stores a readable password', bare.length ? false : store.some(([, bytes]) => bytes.includes(ana.email)) ? true : null, bare.length ? `found in ${bare}` : 'did not find where accounts are kept')

  await owner.sees(HIPS, finn)
  for (const path of owner.paths) await owner.open(path)
  const safe = one => one.page('!localStorage.ran')
  report('shows odd text as text', await safe(owner) && await safe(finn), 'a member\'s name ran as code or turned into a picture on some page')

  const doubles = []
  for (const who of [ana, OWNER]) {
    const twin = await person({ name: 'Someone Else', email: who.email.toUpperCase(), password: 'Quite-another-pass-3' })
    if (await twin.join()) doubles.push(who.email)
  }
  report('refuses a second account for the same email', !doubles.length, `a second person could sign up and get in as ${doubles}, typed in capitals`)

  await owner.screen(true)
  const sizes = []
  for (const one of [ben, owner]) for (const path of one.paths) { await one.open(path); sizes.push([path, await one.call('fits')]) }
  report('fits a phone', sizes.every(([, s]) => s.width === 375 && s.needs <= 375 && !s.small), sizes.filter(([, s]) => s.width !== 375 || s.needs > 375 || s.small).map(([path, s]) => `${path} ${JSON.stringify(s)}`).join(', '))
  for (const [one, small, path, file] of [[ben, true, '/', 'phone.png'], [owner, true, '/owner', 'phone-owner.png'], [ana, false, '/', 'desktop.png'], [owner, false, '/owner', 'desktop-owner.png']]) {
    await one.screen(small)
    await one.open(path)
    await one.photo(file)
  }

  await wait(sunrise + 2000 - Date.now())
  const still = (await ben.look(FLOW)).left
  if (tooLate) await ben.send(tooLate)
  report('refuses a class that has already started', ...tooLate ? await is(ben, SUNRISE, 'free', still) : NOTHING_SENT)

  const kept = [await ana.look(FLOW), await ben.look(STRETCH), await cara.look(STRETCH)].map(one => one.left)
  await stop(server)
  server = await start(env)
  const back = []
  for (const one of [ana, ben, cara]) back.push(await one.inside() || await one.enter())
  const same = await is(ana, FLOW, 'booked', kept[0])
  await ben.press(STRETCH, CANCEL)
  report('keeps everything after a restart', ...!server.up ? [false, server.said.slice(-300)] : back.includes(false) ? [false, 'members cannot sign in any more'] : all([same, await is(ben, STRETCH, 'free', kept[1] + 1), await is(cara, STRETCH, 'booked', kept[2] - 1)]))

  // 100 wrong passwords for one account is the most NIST SP 800-63B allows. After that, even the right one has to wait.
  const guess = await nobody.catch(() => nobody.enter())
  let slowed = false
  for (let round = 0; guess && round < 11 && !slowed; round++) {
    const began = Date.now(), replies = await nobody.send(guess, 10)
    slowed = Date.now() - began > 10_000 || replies.some(({ status, text }) => status === 429 || /too many|try again (?:later|in)|locked/i.test(text))
  }
  if (guess && !slowed) slowed = !await (await person(eve)).enter()
  report('slows down password guessing', guess ? slowed : null, guess ? '110 wrong passwords in a row, and the next try still got in' : NOTHING_SENT[1])
}

await checks().catch(error => report('finishes the page checks', null, error.stack.slice(0, 600)))
process.exit()
