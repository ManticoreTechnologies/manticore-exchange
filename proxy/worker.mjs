import { DurableObject } from 'cloudflare:workers'
import { allowed, bounded, headers, jsonType, maxBody, maxReply, production } from './policy.mjs'

const browserOrigin = (origin) =>
  origin === production ||
  /^https:\/\/(?:[a-f0-9]{8}|rpc-reliability)\.manticore-asset-exchange\.pages\.dev$/.test(origin)
function authorized(request, secret) {
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return false
  const token = request.headers.get('Authorization')
  if (!/^Bearer [a-f0-9]{64}$/.test(token)) return false
  const enc = new TextEncoder()
  return crypto.subtle.timingSafeEqual(enc.encode(token), enc.encode('Bearer ' + secret))
}

export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url)
    if (search || !['/connect/test', '/rpc/test'].includes(pathname))
      return new Response(null, { status: 404 })
    const origin = request.headers.get('origin')
    if (origin !== null && !browserOrigin(origin)) return new Response(null, { status: 403 })
    const reply = (status, text = null) => new Response(text, { status, headers: headers(origin) })
    if (pathname === '/rpc/test' && request.method === 'OPTIONS') return reply(204)
    const key = request.headers.get('CF-Connecting-IP') || 'unknown'
    if (!(await env.LIMIT.limit({ key })).success) return reply(429)
    const relay = env.INDEX.getByName('test')
    if (pathname === '/connect/test') {
      if (
        origin ||
        request.method !== 'GET' ||
        request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        !authorized(request, env.TEST_CONNECTOR)
      )
        return reply(403)
      // Never propagate the private connector credential into the object.
      return relay.fetch('https://relay.internal/connect', { headers: { Upgrade: 'websocket' } })
    }
    if (request.method !== 'POST' || !jsonType(request.headers.get('Content-Type')))
      return reply(405)
    let data
    try {
      data = JSON.parse(await bounded(request.body, maxBody))
    } catch {
      return reply(400)
    }
    if (!allowed(data, 'test')) return reply(403)
    try {
      const { status, body } = await relay.lookup(data)
      return reply(status, body)
    } catch {
      return reply(503)
    }
  },
}

// No address, RPC result or wallet state is persisted. The only long-lived
// connection is initiated by the index host, never by a browser.
export class IndexRelay extends DurableObject {
  pending = new Map()
  constructor(ctx, env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }
  async fetch(request) {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response(null, { status: 403 })
    const [client, agent] = Object.values(new WebSocketPair())
    for (const old of this.ctx.getWebSockets()) {
      this.drop(old)
      old.close(1000, 'Replaced')
    }
    this.ctx.acceptWebSocket(agent)
    return new Response(null, { status: 101, webSocket: client })
  }
  async lookup(data) {
    if (!allowed(data, 'test')) return { status: 403, body: null }
    const agent = this.ctx.getWebSockets().find((s) => s.readyState === 1)
    if (!agent) return { status: 503, body: null }
    if (this.pending.size >= 8) return { status: 429, body: null }
    const id = crypto.randomUUID()
    return new Promise((resolve) => {
      const finish = (status, body = null) => {
        clearTimeout(timer)
        this.pending.delete(id)
        resolve({ status, body })
      }
      const timer = setTimeout(() => finish(504), 11000)
      this.pending.set(id, { agent, finish })
      try {
        agent.send(JSON.stringify({ id, data }))
      } catch {
        finish(503)
      }
    })
  }
  webSocketMessage(agent, frame) {
    if (typeof frame !== 'string' || frame.length > maxReply + 40 || frame[36] !== '\n') return
    const pending = this.pending.get(frame.slice(0, 36))
    if (!pending || pending.agent !== agent) return
    const status = Number(frame.slice(37, 40))
    if (status === 200 && frame.length > 40) pending.finish(200, frame.slice(40))
    else pending.finish(status === 429 ? 429 : 503)
  }
  drop(agent) {
    for (const p of this.pending.values()) if (p.agent === agent) p.finish(503)
  }
  webSocketClose(agent) {
    this.drop(agent)
  }
  webSocketError(agent) {
    this.drop(agent)
  }
}
