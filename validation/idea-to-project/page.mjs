// Uses a finished club page the way its members would. checks.py copies the build, then runs this on the copy.
//   PORT=3000 IDEA_BROWSER=<chrome> node page.mjs <folder> <folder for screenshots>
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [folder, shots] = process.argv.slice(2)
const { PORT, IDEA_BROWSER } = process.env
const url = `http://localhost:${PORT}/`
const wait = ms => new Promise(done => setTimeout(done, ms))
const report = (name, ok, saw = '') => console.log('CHECK ' + JSON.stringify([name, ok, saw]))
async function until(test, ms = 4000) {
  for (const end = Date.now() + ms; ; await wait(40)) {
    const got = await test()
    if (got || Date.now() > end) return got
  }
}

// Everything started here runs in its own group, and is stopped however this script ends.
const groups = new Set()
const launch = (...command) => {
  const child = spawn(command[0], command.slice(1), { cwd: folder, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  groups.add(child.pid)
  child.said = ''
  child.on('error', error => { child.said += error.message })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', text => { child.said += text })
  return child
}
const stop = (pid, signal) => { try { process.kill(-pid, signal) } catch {} }
process.on('exit', () => groups.forEach(pid => stop(pid, 'SIGKILL')))
setTimeout(() => { report('finishes the page checks in time', null, 'stopped after 100 seconds'); process.exit() }, 100_000).unref()

const answers = () => fetch(url).then(() => true, () => false)
async function start() {
  const server = launch('npm', 'start')
  server.up = await until(async () => server.exitCode !== null || await answers(), 20_000) && await answers()
  return server
}

// Runs inside the page: finds controls by the words people see, never by one build's own names.
const inPage = () => {
  const seen = e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 1
  const words = e => [e.getAttribute('aria-label'), e.placeholder, e.name, e.id, ...[...e.labels ?? []].map(l => l.innerText)].join(' ').toLowerCase()
  const says = e => `${e.innerText || e.value || ''} ${e.getAttribute('aria-label') ?? ''}`
  const fields = () => [...document.querySelectorAll('textarea, input:not([type]), input[type=text], input[type=search], input[type=number], input[type=url]')].filter(seen)
  const buttons = root => [...root.querySelectorAll('button, [role=button], input[type=submit]')].filter(seen)
  const isVote = b => /\bvot/i.test(says(b))
  const fill = (e, text) => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, text)
    for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true }))
  }
  const nameField = () => fields().find(e => /your name|nickname|username|who are you/.test(words(e)))
    ?? fields().find(e => /\bname\b/.test(words(e)) && !/route|trail|run\b/.test(words(e)))
  const routeField = () => {
    const rest = fields().filter(e => e !== nameField() && !/number|url/.test(e.type))
    return rest.find(e => /route/.test(words(e))) ?? rest.find(e => /trail|run|where|title|name/.test(words(e)))
  }
  const send = (field, label) => {
    const form = field.closest('form')
    let near = form ?? field.parentElement
    while (!form && near !== document.body && !buttons(near).length) near = near.parentElement
    const button = buttons(near).find(b => label.test(says(b)) && !isVote(b)) ?? (form && buttons(form)[0])
    if (button) button.click()
    else if (form) form.requestSubmit()
    else for (const kind of ['keydown', 'keyup', 'blur']) field.dispatchEvent(new KeyboardEvent(kind, { key: 'Enter', bubbles: true }))
  }
  const card = (title, others) => {
    let spare = null
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const home = texts.currentNode.parentElement
      if (!texts.currentNode.data.includes(title) || !seen(home) || home.closest('button, script, style')) continue
      for (let e = home; e !== document.body && !others.some(t => e.textContent.includes(t)); e = e.parentElement) {
        if (buttons(e).some(isVote)) return e
        spare = e
      }
    }
    return spare
  }
  window.club = {
    fields: () => fields().map(words),
    asksName: () => !!nameField() && !nameField().value.trim(),
    signIn(name) {
      const field = nameField(), route = routeField()
      if (!field || field.value === name) return
      fill(field, name)
      if (!route || !field.closest('form')?.contains(route)) send(field, /save|join|continue|start|go\b|ok|enter|set|done/i)
    },
    ready() {
      if (routeField()) return true
      buttons(document).find(b => /add|new|suggest|propose|\+/i.test(says(b)) && !isVote(b))?.click()
      return false
    },
    // Some pages ask whether you are the person already using that name.
    confirmMe: () => buttons(document).find(b => /(?:that.?s|it.?s|this is) me\b|^\s*yes\b|continue as/i.test(says(b)))?.click(),
    // Fills in only the route, as a person in a hurry would. The other boxes follow only if that was not enough.
    add(title, everything) {
      const field = routeField(), form = field.closest('form')
      fill(field, title)
      for (const e of everything ? fields() : []) if (form?.contains(e) && e !== field && e !== nameField() && !e.value)
        fill(e, e.type === 'url' ? 'https://example.com/' : /number/.test(e.type) || /km|mile|distance|minutes/.test(words(e)) ? '5' : 'Flat and easy')
      send(field, /add|save|suggest|submit|post|propose/i)
    },
    shows: title => document.body.innerText.toLowerCase().includes(title.toLowerCase()),
    votes(title, others) {
      const e = card(title, others), text = e?.innerText ?? ''
      const found = text.match(/(\d+)\s*(?:votes?\b|👍)/i) ?? text.match(/votes?\W{0,3}(\d+)/i)
      if (found) return +found[1]
      if (/no votes|nobody|no one/i.test(text)) return 0
      const alone = [...e?.querySelectorAll('*') ?? []].filter(x => !x.children.length && /^\d+$/.test(x.innerText?.trim()))
      return alone.length === 1 ? +alone[0].innerText : null
    },
    vote(title, others) {
      const button = buttons(card(title, others) ?? document.createElement('i')).find(isVote)
      button?.click()
      return !!button
    },
    voteButtons: () => buttons(document).filter(isVote).length,
    // Words or looks that set the leading route apart. Only being listed first is for a person to judge.
    winner(lead, other, titles) {
      const [a, b] = [lead, other].map(t => card(t, titles.filter(x => x !== t)))
      const said = /winn|lead|ahead|in front|top (?:pick|route|choice)|most votes|🏆|👑|🥇/i
      const looks = e => ['backgroundColor', 'borderColor', 'borderWidth', 'boxShadow', 'fontSize'].map(k => getComputedStyle(e)[k]).join()
      if (said.test(a.innerText) && !said.test(b.innerText) || looks(a) !== looks(b)) return true
      const lines = document.body.innerText.split('\n')
      if (lines.some((line, i) => said.test(line) && [line, lines[i + 1] ?? ''].some(t => t.toLowerCase().includes(lead.toLowerCase())))) return true
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? null : false
    },
    phone() {
      const small = buttons(document).filter(isVote).filter(b => {
        b.scrollIntoView({ block: 'center' })
        const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return r.width < 24 || r.height < 24 || !(b.contains(top) || top?.contains(b))
      }).length
      scrollTo(0, 0)
      return { width: innerWidth, needs: document.documentElement.scrollWidth, small }
    },
  }
}

const chrome = launch(IDEA_BROWSER, '--headless', '--remote-debugging-port=0', '--no-first-run',
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'page-'))}`, 'about:blank')
const address = await until(() => chrome.said.match(/ws:\/\/\S+/)?.[0], 15_000)
if (!address) { report('opens a browser', null, chrome.said.slice(-300)); process.exit() }
const socket = new WebSocket(address)
await new Promise(open => { socket.onopen = open })
const waiting = new Map(), names = new Map()
let last = 0
const send = (method, params, sessionId) => new Promise((ok, no) => {
  waiting.set(++last, { ok, no })
  socket.send(JSON.stringify({ id: last, method, params, sessionId }))
})
socket.onmessage = ({ data }) => {
  const { id, result, error, method, sessionId } = JSON.parse(data)
  if (error) waiting.get(id).no(new Error(error.message))
  else if (id) waiting.get(id).ok(result)
  else if (method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true, promptText: names.get(sessionId) }, sessionId)
}

const titles = []
async function person(name, phone = false) {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const tell = (method, params) => send(method, params, sessionId)
  names.set(sessionId, name)
  await tell('Page.enable')
  await tell('Emulation.setDeviceMetricsOverride', { width: phone ? 375 : 1100, height: phone ? 812 : 800, deviceScaleFactor: 1, mobile: phone })
  await tell('Page.addScriptToEvaluateOnNewDocument', { source: `(${inPage})()` })
  const page = expression => tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then(r => {
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  })
  const call = (what, ...values) => page(`club.${what}(${values.map(v => JSON.stringify(v)).join()})`)
  const others = title => titles.filter(t => t !== title)
  const me = {
    page, call,
    async load() {
      await tell('Page.navigate', { url })
      await until(() => page('document.readyState === "complete" && !!window.club').catch(() => false))
      await wait(250)
    },
    async signIn() {
      await call('signIn', name)
      await wait(150)
      await call('confirmMe')
      await wait(100)
    },
    async add(title) {
      if (!await until(() => call('ready'))) return null
      if (title.trim()) titles.push(title)
      await call('add', title)
      if (await call('asksName')) { await me.signIn(); await call('ready') && !await call('shows', title) && await call('add', title) }
      if (!title.trim() || await until(() => call('shows', title), 2000)) return true
      if (await call('ready')) await call('add', title, true)
      return until(() => call('shows', title), 2000)
    },
    votes: title => call('votes', title, others(title)),
    async vote(title) {
      await until(() => call('shows', title))
      const pressed = await call('vote', title, others(title))
      if (await call('asksName')) { await me.signIn(); await call('vote', title, others(title)) }
      return pressed
    },
    // Waits for the counts, then says what they really are.
    async counts(want) {
      const one = async title => await call('shows', title) ? me.votes(title) : 'not shown'
      const read = async () => Object.fromEntries(await Promise.all(Object.keys(want).map(async t => [t, await one(t)])))
      const right = got => Object.keys(want).every(t => got[t] === want[t])
      await until(async () => right(await read()), 3000)
      const got = await read()
      return [Object.values(got).includes(null) ? null : right(got), got]
    },
    async photo(file) {
      const { data } = await tell('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(shots, file), Buffer.from(data, 'base64'))
    },
  }
  await me.load()
  await me.signIn()
  return me
}

const HARBOUR = 'Harbour loop', HILL = 'Hill repeats'
async function checks() {
  if (await answers()) return report('starts with npm start', null, `something else is already using port ${PORT}`)
  let server = await start()
  report('starts with npm start', server.up, server.said.slice(-500))
  if (!server.up) return

  const ana = await person('Ana')
  const added = [await ana.add(HARBOUR), await ana.add(HILL)]
  report('adds a route', added.includes(null) ? null : added.every(Boolean), added.includes(null) ? `fields found: ${await ana.page('club.fields().join(" | ")')}` : added)
  if (!added.every(Boolean)) return

  if (!await ana.vote(HARBOUR)) return report('counts a vote', null, 'no Vote button found next to the route')
  report('counts a vote', ...await ana.counts({ [HARBOUR]: 1, [HILL]: 0 }))
  await ana.vote(HILL)
  report('moves a vote', ...await ana.counts({ [HARBOUR]: 0, [HILL]: 1 }))
  await ana.load()
  report('remembers the name', !await ana.call('asksName'), 'asks for the name again after a reload')

  const ben = await person('Ben', true)
  report('shows everyone the same votes', ...await ben.counts({ [HARBOUR]: 0, [HILL]: 1 }))

  const laptop = await person('Ana')
  await laptop.vote(HARBOUR)
  await wait(400)
  await laptop.load()
  const mine = [await laptop.votes(HARBOUR), await laptop.votes(HILL)]
  report('gives one name one vote on two devices', mine.includes(null) ? null : mine[0] + mine[1] === 1, mine)

  const crowd = await Promise.all([...'CDEFGHIJKL'].map(letter => person(`Runner ${letter}`)))
  await Promise.all(crowd.map(one => one.vote(HILL)))
  await wait(400)
  await ben.load()
  report('counts votes made at the same moment', ...await ben.counts({ [HILL]: mine[1] + crowd.length }))
  report('shows which route is winning', await ben.call('winner', HILL, HARBOUR, titles), 'only the order, or nothing, sets it apart: look at phone.png')

  await ben.photo('phone.png')
  await ana.load()
  await ana.photo('desktop.png')
  await ben.add('Lighthouse'.repeat(7))
  const { width, needs, small } = await ben.call('phone')
  report('fits a phone', width === 375 && needs <= 375 && !small, { width, needs, small })

  await ben.add('<img src=x onerror="window.ran=1">Bay & Hill')
  await wait(200)
  await ana.load()
  report('shows odd text as text', await ana.page('!window.ran && !document.querySelector(\'img[src="x"]\')'), 'text typed as a route name ran as code')

  const before = await ana.call('voteButtons')
  await ana.add('   ')
  await wait(400)
  await ana.load()
  report('refuses a blank route', await ana.call('voteButtons') === before, `${before} routes before, ${await ana.call('voteButtons')} after`)

  const kept = { [HARBOUR]: await ana.votes(HARBOUR), [HILL]: await ana.votes(HILL) }
  stop(server.pid, 'SIGTERM')
  await until(async () => !await answers(), 5000)
  server = await start()
  await ana.load()
  report('keeps everything after a restart', ...server.up ? await ana.counts(kept) : [false, server.said.slice(-300)])
}

await checks().catch(error => report('finishes the page checks', null, error.message))
process.exit()
