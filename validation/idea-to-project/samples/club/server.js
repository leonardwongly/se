// Routes and votes for the club, kept in routes.json so a restart loses nothing.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'

const here = name => new URL(name, import.meta.url)
const page = readFileSync(here('index.html'))
const saved = existsSync(here('routes.json')) ? JSON.parse(readFileSync(here('routes.json'))) : { routes: [], votes: [] }
const routes = saved.routes
let votes = new Map(saved.votes)

function save() {
  writeFileSync(here('routes.new'), JSON.stringify({ routes, votes: [...votes] }))
  renameSync(here('routes.new'), here('routes.json'))
}
const clean = (text, most) => String(text ?? '').trim().slice(0, most)

createServer(async (request, response) => {
  const send = (code, body, type = 'application/json') => response.writeHead(code, { 'content-type': type }).end(body)
  if (request.method === 'GET' && request.url === '/') return send(200, page, 'text/html; charset=utf-8')
  if (request.method === 'POST') {
    let text = '', body
    for await (const part of request) if ((text += part).length > 2000) return send(413, '{}')
    try { body = JSON.parse(text) } catch { return send(400, '{}') }
    const name = clean(body?.name, 40).toLowerCase(), route = clean(body?.route, 100)
    if (request.url === '/routes' && route && !routes.includes(route)) routes.push(route)
    else if (request.url === '/votes' && name && routes.includes(route)) votes.set(name, route)
    else return send(400, '{}')
    save()
  } else if (request.url !== '/routes') return send(404, '{}')
  send(200, JSON.stringify(routes.map(route => ({ route, votes: [...votes.values()].filter(v => v === route).length }))))
}).listen(process.env.PORT || 3000)
