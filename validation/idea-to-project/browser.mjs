// Starts a finished build and opens it in a real browser. page.mjs and studio.mjs build on this.
//   PORT=3000 IDEA_BROWSER=<chrome> node page.mjs <folder> <folder for screenshots>
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const [folder, shots] = process.argv.slice(2)
const { PORT, IDEA_BROWSER, IDEA_UNTIL } = process.env
export const url = `http://localhost:${PORT}/`
export const wait = ms => new Promise(done => setTimeout(done, ms))
// With IDEA_UNTIL the visit ends once that check has its answer, so test_checks.py need not wait for the rest.
export function report(name, ok, saw = '') {
  console.log('CHECK ' + JSON.stringify([name, ok, saw]))
  if (name === IDEA_UNTIL) process.exit()
}
export async function until(test, ms = 4000) {
  for (const end = Date.now() + ms; ; await wait(40)) {
    const got = await test()
    if (got || Date.now() > end) return got
  }
}
export function limit(seconds) {
  setTimeout(() => { report('finishes the page checks in time', null, `stopped after ${seconds} seconds`); process.exit() }, seconds * 1000).unref()
}

// Everything started here runs in its own group, and is stopped when this script ends, also when it is told to stop.
const groups = new Set()
const launch = (command, args, env) => {
  const child = spawn(command, args, { cwd: folder, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } })
  groups.add(child.pid)
  child.said = ''
  child.on('error', error => { child.said += error.message })
  for (const stream of [child.stdout, child.stderr]) stream.on('data', text => { child.said += text })
  return child
}
const kill = (pid, signal) => { try { process.kill(-pid, signal) } catch {} }
process.on('exit', () => groups.forEach(pid => kill(pid, 'SIGKILL')))
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1))

export const answers = () => fetch(url).then(() => true, () => false)
export async function start(env) {
  const server = launch('npm', ['start'], env)
  server.up = await until(async () => server.exitCode !== null || await answers(), 20_000) && await answers()
  return server
}
export async function stop(server) {
  kill(server.pid, 'SIGTERM')
  await until(async () => !await answers(), 5000)
}

// Runs inside every page, before the tools of the site being checked.
const basics = () => {
  window.hands = {
    seen: e => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 1,
    type(e, text) {
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, text)
      for (const kind of ['input', 'change']) e.dispatchEvent(new Event(kind, { bubbles: true }))
    },
    // On a phone: how wide the page needs to be, and how many of these buttons are too small or covered.
    phone(buttons) {
      const small = buttons.filter(b => {
        b.scrollIntoView({ block: 'center' })
        const r = b.getBoundingClientRect(), top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return r.width < 24 || r.height < 24 || !(b.contains(top) || top?.contains(b))
      }).length
      scrollTo(0, 0)
      return { width: innerWidth, needs: document.documentElement.scrollWidth, small }
    },
  }
}

const chrome = launch(IDEA_BROWSER, ['--headless', '--remote-debugging-port=0', '--no-first-run',
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'page-'))}`, 'about:blank'])
const address = await until(() => chrome.said.match(/ws:\/\/\S+/)?.[0], 15_000)
if (!address) { report('opens a browser', null, chrome.said.slice(-300)); process.exit() }
const socket = new WebSocket(address)
await new Promise(open => { socket.onopen = open })
const waiting = new Map(), listeners = new Map()
let last = 0
const send = (method, params, sessionId) => new Promise((ok, no) => {
  waiting.set(++last, { ok, no })
  socket.send(JSON.stringify({ id: last, method, params, sessionId }))
})
socket.onmessage = ({ data }) => {
  const { id, result, error, method, params, sessionId } = JSON.parse(data)
  if (error) waiting.get(id).no(new Error(error.message))
  else if (id) waiting.get(id).ok(result)
  else listeners.get(sessionId)?.(method, params)
}

// One person with a browser of their own. `tools` runs inside every page they open; `answer` is what they type into a pop-up.
export async function visitor({ tools, answer, phone = false, zone, hear = () => {} }) {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const tell = (method, params) => send(method, params, sessionId)
  listeners.set(sessionId, (method, params) => method === 'Page.javascriptDialogOpening'
    ? tell('Page.handleJavaScriptDialog', { accept: true, promptText: answer }) : hear(method, params))
  const me = {
    tell,
    page: expression => tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then(r => {
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    }),
    screen: small => tell('Emulation.setDeviceMetricsOverride', { width: small ? 375 : 1100, height: small ? 812 : 800, deviceScaleFactor: 1, mobile: small }),
    async photo(file) {
      const { data } = await tell('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(shots, file), Buffer.from(data, 'base64'))
    },
  }
  await tell('Page.enable')
  await tell('Network.enable')
  await me.screen(phone)
  // Ask for less motion, so nothing is judged halfway through a fade.
  await tell('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  if (zone) await tell('Emulation.setTimezoneOverride', { timezoneId: zone })
  await tell('Page.addScriptToEvaluateOnNewDocument', { source: `(${basics})();(${tools})()` })
  return me
}
