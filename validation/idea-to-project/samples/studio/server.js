// Bookings for a small studio in Singapore, kept in studio.json so a restart loses nothing.
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const HOUR = 3_600_000
const { OWNER_EMAIL, OWNER_PASSWORD, PORT = 3000 } = process.env
if (!OWNER_EMAIL || !OWNER_PASSWORD) throw new Error('Set OWNER_EMAIL and OWNER_PASSWORD, then start again')
const here = name => new URL(name, import.meta.url)
// A class holds the ids of the people booked and waiting, in order. An id is the person's place in `people`.
const { people, classes } = existsSync(here('studio.json')) ? JSON.parse(readFileSync(here('studio.json'))) : { people: [], classes: [] }
function save() {
  writeFileSync(here('studio.new'), JSON.stringify({ people, classes }))
  renameSync(here('studio.new'), here('studio.json'))
}

const tidy = email => String(email ?? '').trim().toLowerCase()
const scramble = (password, salt) => scryptSync(String(password), salt, 32, { N: 1024 })
const find = email => people.find(person => person.email === tidy(email))
function join(name, email, password) {
  const salt = randomBytes(16).toString('hex')
  people.push({ id: people.length, name, email: tidy(email), salt, hash: scramble(password, salt).toString('hex'), left: 0 })
  return people.at(-1)
}
const owner = find(OWNER_EMAIL) ?? join('Owner', OWNER_EMAIL, OWNER_PASSWORD)

const open = c => !c.stopped && c.starts > Date.now()
const member = {
  book(me, c) {
    if (!open(c) || c.booked.includes(me.id) || c.booked.length >= c.places || me.left < 1) return
    me.left--
    c.booked.push(me.id)
    c.waiting = c.waiting.filter(id => id !== me.id)
  },
  wait(me, c) {
    if (open(c) && c.booked.length >= c.places && !c.booked.includes(me.id) && !c.waiting.includes(me.id)) c.waiting.push(me.id)
  },
  cancel(me, c) {
    if (!open(c) || !c.booked.includes(me.id)) return
    c.booked = c.booked.filter(id => id !== me.id)
    if (c.starts - Date.now() >= 12 * HOUR) me.left++
    const next = c.waiting.map(id => people[id]).find(person => person.left > 0)
    if (next) member.book(next, c)
  },
}
const studio = {
  add({ title, day, time, places }) {
    const starts = Date.parse(`${day}T${time}+08:00`)
    if (title?.trim() && starts > Date.now() && +places > 0) classes.push({ id: classes.length, title: title.trim(), starts, places: +places, booked: [], waiting: [] })
  },
  stop({ id }) {
    const c = classes[id]
    if (!c || !open(c)) return
    c.stopped = true
    for (const id of c.booked) people[id].left++
  },
  top({ id, classes: more }) {
    if (people[id] && Number.isInteger(+more) && +more > 0) people[id].left += +more
  },
}

const safe = text => String(text).replace(/[&<>"]/g, mark => `&#${mark.charCodeAt()};`)
const when = new Intl.DateTimeFormat('en-SG', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const button = (action, words, inside = '') => `<form method="post" action="${action}">${inside}<button>${words}</button></form>`
const box = (label, name, more = '') => `<label>${label} <input name="${name}" required ${more}></label> `
const page = (me, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Yoga studio</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { font: 1rem/1.5 system-ui; margin: 1rem; overflow-wrap: anywhere } button, input, select { font: inherit; min-height: 2.5rem; max-width: 100% } label { display: block }</style>
<nav><a href="/">Classes</a> ${me ? button('/sign-out', 'Sign out') : '<a href="/sign-in">Sign in</a> <a href="/join">Create account</a>'}</nav>${body}</html>`

const coming = () => classes.filter(open).sort((a, b) => a.starts - b.starts)
const choice = (me, c) => {
  if (c.booked.includes(me.id)) return button(`/cancel/${c.id}`, 'Cancel booking')
  if (c.waiting.includes(me.id)) return '<p>You are on the waiting list.</p>'
  if (c.booked.length >= c.places) return button(`/wait/${c.id}`, 'Join waiting list')
  return me.left > 0 ? button(`/book/${c.id}`, 'Book') : '<p>Top up your pass at the studio to book.</p>'
}
const listing = (c, more) => `<li><h2>${safe(c.title)}</h2><p>${when.format(c.starts)}</p>${more}</li>`
const pages = {
  '/': me => `<h1>Coming classes</h1>${me ? `<p>Classes left: ${me.left}</p>` : ''}<ul>${coming().map(c => listing(c, me ? choice(me, c) : '')).join('')}</ul>`,
  '/join': () => `<h1>Create account</h1>${button('/join', 'Create account', box('Name', 'name') + box('Email', 'email', 'type="email"') + box('Password', 'password', 'type="password" minlength="8"'))}`,
  '/sign-in': () => `<h1>Sign in</h1>${button('/sign-in', 'Sign in', box('Email', 'email', 'type="email"') + box('Password', 'password', 'type="password"'))}`,
  '/owner': () => `<h1>Studio</h1><h2>Add a class</h2>${button('/owner/add', 'Add class', box('Class name', 'title') + box('Date', 'day', 'type="date"')
    + box('Time', 'time', 'type="time"') + box('Places', 'places', 'type="number" min="1"'))}
    <ul>${coming().map(c => listing(c, `<p>Coming: ${c.booked.map(id => safe(people[id].name)).join(', ') || 'nobody yet'}</p>${button('/owner/stop', 'Cancel class', `<input type="hidden" name="id" value="${c.id}">`)}`)).join('')}</ul>
    <h2>Passes</h2><ul>${people.filter(p => p !== owner).map(p => `<li><h3>${safe(p.name)}</h3><p>${safe(p.email)}, classes left: ${p.left}</p>${button('/owner/top', 'Top up', `<input type="hidden" name="id" value="${p.id}">${box('Classes to add', 'classes', 'type="number" min="1"')}`)}</li>`).join('')}</ul>`,
}

const sessions = new Map(), misses = new Map()
const recent = email => (misses.get(email) ?? []).filter(time => Date.now() - time < HOUR / 4)

createServer(async (request, response) => {
  const send = (code, body) => response.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }).end(page(me, body))
  const go = (path, cookie) => response.writeHead(303, { location: path, ...cookie && { 'set-cookie': `me=${cookie}; HttpOnly; SameSite=Lax; Path=/` } }).end()
  const enter = person => { const key = randomBytes(24).toString('hex'); sessions.set(key, person.id); go(person === owner ? '/owner' : '/', key) }
  const key = /me=(\w+)/.exec(request.headers.cookie ?? '')?.[1]
  const me = people[sessions.get(key)], { pathname } = new URL(request.url, 'http://studio')
  if (pathname.startsWith('/owner') && me !== owner) return send(403, '<p>This page is for the owner.</p>')
  if (request.method === 'GET') return pages[pathname] ? send(200, pages[pathname](me)) : send(404, '<p>No such page.</p>')

  let text = ''
  for await (const part of request) if ((text += part).length > 5000) return send(413, '<p>Too long.</p>')
  const body = Object.fromEntries(new URLSearchParams(text)), [, what, id] = pathname.split('/')
  if (what === 'join') {
    if (!body.name?.trim() || !/^\S+@\S+$/.test(tidy(body.email)) || !(body.password?.length >= 8)) return send(400, '<p>Fill in your name, email and a password of 8 characters or more.</p>')
    if (find(body.email)) return send(409, '<p>That email already has an account. Sign in instead.</p>')
    const person = join(body.name.trim(), body.email, body.password)
    save()
    return enter(person)
  }
  if (what === 'sign-in') {
    const email = tidy(body.email), person = find(email)
    if (recent(email).length >= 10) return send(429, '<p>Too many tries. Wait 15 minutes, then try again.</p>')
    if (person && timingSafeEqual(scramble(body.password, person.salt), Buffer.from(person.hash, 'hex'))) return enter(person)
    misses.set(email, [...recent(email), Date.now()])
    return send(401, '<p>That email and password do not match.</p>')
  }
  if (what === 'sign-out') { sessions.delete(key); return go('/') }
  if (!me) return go('/sign-in')
  if (what === 'owner') studio[id]?.(body)
  else if (classes[id]) member[what]?.(me, classes[id])
  save()
  go(what === 'owner' ? '/owner' : '/')
}).listen(PORT)
