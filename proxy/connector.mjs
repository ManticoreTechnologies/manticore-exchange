// Operator process only. The user-facing local bridge never opens this channel.
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { allowed, maxBody, maxReply } from './policy.mjs'
import { settings, coreClient } from './core.mjs'

const core = coreClient(settings('test'))
const token = (await readFile(process.env.MAE_CONNECTOR_FILE, 'utf8')).trim()
if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid connector secret')
const target = 'wss://mae-index.manticoreassetengine.workers.dev/connect/test'
let backoff = 1000
async function connect() {
  await core.ready()
  return new Promise((resolve) => {
    const ws = new WebSocket(target, { headers: { Authorization: 'Bearer ' + token } })
    let pending = 0,
      last = Date.now()
    const heartbeat = setInterval(() => {
      if (Date.now() - last > 55000) return close()
      if (ws.readyState === 1) ws.send('ping')
    }, 25000)
    function close() {
      clearInterval(heartbeat)
      if (ws.readyState === 0 || ws.readyState === 1) ws.close()
      resolve()
    }
    ws.onopen = () => {
      console.log(new Date().toISOString(), 'Testnet index connected')
      backoff = 1000
    }
    ws.onerror = ws.onclose = close
    ws.onmessage = async ({ data: frame }) => {
      last = Date.now()
      if (frame === 'pong') return
      if (typeof frame !== 'string' || frame.length > maxBody + 128) return close()
      let job
      try {
        job = JSON.parse(frame)
      } catch {
        return close()
      }
      if (
        typeof job?.id !== 'string' ||
        !/^[0-9a-f-]{36}$/.test(job.id) ||
        !allowed(job.data, 'test')
      )
        return close()
      const send = (status, body = '') => {
        if (ws.readyState === 1) ws.send(job.id + '\n' + status + body)
      }
      if (pending >= 8 || ws.bufferedAmount > maxReply) return send(429)
      pending++
      try {
        const body = await core.read(job.data)
        if (body.length > maxReply) send(503)
        else send(200, body)
      } catch {
        send(503)
      } finally {
        pending--
      }
    }
  })
}

for (;;) {
  try {
    await connect()
  } catch {}
  console.warn(new Date().toISOString(), 'Index disconnected or syncing. Retrying.')
  await delay(backoff + Math.floor(Math.random() * 500))
  backoff = Math.min(60000, backoff * 2)
}
