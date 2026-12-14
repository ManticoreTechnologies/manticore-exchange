import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex as hex, hexToBytes as bytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { check, partial, type Sale } from './evr.ts'
import { checkCoins, inspect, type Net } from './network.ts'

const urls = ['wss://relay.damus.io', 'wss://nos.lol']
const kind = 24318
const channel = (net: Net) => 'manticore-evr-' + net + '-v1'
type Event = {
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
  id: string
  sig: string
}
const now = () => Math.floor(Date.now() / 1000)
const digest = (p: Omit<Event, 'id' | 'sig'>) =>
  sha256(utf8ToBytes(JSON.stringify([0, p.pubkey, p.created_at, p.kind, p.tags, p.content])))
// Transport keys exist only in RAM. Only a valid Core signature can authorize an offer.
export function announce(net: Net, raw: string, secret: Uint8Array) {
  partial(raw)
  const created_at = now()
  const p = {
    pubkey: hex(schnorr.getPublicKey(secret)),
    created_at,
    kind,
    tags: [
      ['t', channel(net)],
      ['expiration', String(created_at + 120)],
    ],
    content: raw,
  }
  const d = digest(p)
  return { ...p, id: hex(d), sig: hex(schnorr.sign(d, secret)) }
}
export function validate(net: Net, e: Event) {
  check(
    e.kind === kind &&
      Number.isSafeInteger(e.created_at) &&
      e.created_at <= now() + 15 &&
      e.created_at > now() - 120,
  )
  check(
    typeof e.content === 'string' &&
      e.content.length < 1200 &&
      /^[0-9a-f]+$/.test(e.content) &&
      typeof e.sig === 'string' &&
      /^[0-9a-f]{128}$/.test(e.sig) &&
      typeof e.pubkey === 'string' &&
      /^[0-9a-f]{64}$/.test(e.pubkey) &&
      Array.isArray(e.tags) &&
      e.tags.length === 2 &&
      e.tags.every(
        (t) => Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === 'string'),
      ) &&
      e.tags[0][0] === 't' &&
      e.tags[0][1] === channel(net) &&
      e.tags[1][0] === 'expiration' &&
      e.tags[1][1] === String(e.created_at + 120) &&
      Number(e.tags[1][1]) > now(),
  )
  const d = digest(e)
  check(hex(d) === e.id && schnorr.verify(bytes(e.sig), d, bytes(e.pubkey)))
  partial(e.content)
  return e.content
}
export const shareLink = (origin: string, net: Net, raw: string) =>
  origin + '/#offer=' + net + '.' + raw
export function readLink(text: string, net: Net) {
  const val = text.trim()
  const parts = /^(?:https?:\/\/[^#\s]+)?#offer=(main|test)\.([a-f0-9]+)$/i.exec(val)
  if (parts) check(parts[1] === net, 'Switch to the network named in this offer first.')
  const raw = (parts ? parts[2] : val).toLowerCase()
  partial(raw)
  return raw
}

export function join(
  net: Net,
  receive: (s: Sale) => void,
  state: (connected: number, acknowledged: number) => void,
  onPause: (sale: Sale) => void,
) {
  const key = schnorr.keygen().secretKey
  const sub = hex(crypto.getRandomValues(new Uint8Array(8)))
  const sockets = new Set<WebSocket>(),
    accepted = new Set<WebSocket>(),
    seen = new Map<string, number>()
  const outgoing = new Map<string, string>()
  let closed = false,
    lastAttempt = 0,
    inflight = false,
    budget = 20
  const online = () => state([...sockets].filter((s) => s.readyState === 1).length, accepted.size)
  function publish(ws: WebSocket, raw: string) {
    if (ws.readyState !== 1) return
    const event = announce(net, raw, key)
    outgoing.set(event.id, raw)
    ws.send(JSON.stringify(['EVENT', event]))
  }
  async function onMessage(ws: WebSocket, data: unknown) {
    if (typeof data !== 'string' || data.length > 3500 || closed) return
    try {
      const [type, id, event] = JSON.parse(data)
      if (type === 'OK' && event === true && outgoing.has(id)) {
        accepted.add(ws)
        online()
        return
      }
      if (type !== 'EVENT' || id !== sub || inflight || now() - lastAttempt < 3 || budget <= 0)
        return
      if (seen.has(event.content) && now() - (seen.get(event.content) ?? 0) < 60) return
      budget--
      const raw = validate(net, event)
      lastAttempt = now()
      inflight = true
      try {
        const sale = await inspect(net, raw)
        if (!closed && now() < event.created_at + 120) {
          seen.set(raw, now())
          receive(sale)
        }
      } finally {
        inflight = false
      }
    } catch {
      /* Invalid announcements and unavailable inputs are never orders. */
    }
  }
  let shared: Sale | null = null,
    verifiedAt = 0
  const retries = new Set<ReturnType<typeof setTimeout>>()
  function connect(url: string) {
    if (closed) return
    let ws: WebSocket
    try {
      ws = new WebSocket(url)
    } catch {
      return
    }
    sockets.add(ws)
    ws.onopen = () => {
      if (closed) {
        ws.close()
        return
      }
      ws.send(
        JSON.stringify([
          'REQ',
          sub,
          { kinds: [kind], '#t': [channel(net)], since: now() - 120, limit: 20 },
        ]),
      )
      online()
      if (shared && now() - verifiedAt <= 45) publish(ws, shared.raw)
    }
    ws.onmessage = (m) => void onMessage(ws, m.data)
    ws.onclose = () => {
      sockets.delete(ws)
      accepted.delete(ws)
      if (!closed) {
        online()
        const id = setTimeout(() => {
          retries.delete(id)
          connect(url)
        }, 30000)
        retries.add(id)
      }
    }
  }
  urls.forEach(connect)
  const tick = setInterval(async () => {
    budget = 20
    outgoing.clear()
    for (const [s, t] of seen) if (now() - t > 120) seen.delete(s)
    const current = shared
    if (!current) return
    try {
      await checkCoins(net, [current.coin])
      if (closed || shared !== current) return
      verifiedAt = now()
      accepted.clear()
      online()
      sockets.forEach((s) => publish(s, current.raw))
    } catch {
      if (closed || shared !== current) return
      shared = null
      accepted.clear()
      online()
      onPause(current)
    }
  }, 45000)
  return {
    share(sale: Sale | null) {
      shared = sale
      verifiedAt = now()
      accepted.clear()
      outgoing.clear()
      online()
      if (sale) sockets.forEach((s) => publish(s, sale.raw))
    },
    close() {
      closed = true
      clearInterval(tick)
      retries.forEach((id) => clearTimeout(id))
      sockets.forEach((s) => s.close())
      key.fill(0)
    },
  }
}
