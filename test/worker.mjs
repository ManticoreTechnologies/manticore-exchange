// Optional runtime check using Miniflare, isolated from Core and external services.
import { Miniflare, convertV4MiniflareOptions } from 'miniflare'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { production } from '../proxy/policy.mjs'
const token = randomBytes(32).toString('hex')
const mf = new Miniflare(
  convertV4MiniflareOptions({
    workers: [
      {
        name: 'mae-index',
        modules: ['proxy/worker.mjs', 'proxy/policy.mjs'].map((path) => ({
          type: 'ESModule',
          path,
        })),
        compatibilityDate: '2026-12-08',
        durableObjects: { INDEX: { className: 'IndexRelay', useSQLite: true } },
        ratelimits: { LIMIT: { namespace_id: '275151', simple: { limit: 300, period: 60 } } },
        bindings: { TEST_CONNECTOR: token },
      },
    ],
  }),
)
try {
  const root = await mf.ready
  const call = (method, params = [], origin = production) =>
    fetch(new URL('/rpc/test', root), {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params }),
    })
  assert.equal((await call('getblockchaininfo')).status, 503)
  assert.equal((await call('getblockchaininfo', [], 'https://example.net')).status, 403)
  assert.equal((await call('sendrawtransaction', ['01'])).status, 403)
  const path = new URL('/connect/test', root)
  path.protocol = 'ws:'
  const denied = new WebSocket(path)
  await once(denied, 'error')
  const socket = new WebSocket(path, { headers: { Authorization: 'Bearer ' + token } })
  await once(socket, 'open')
  socket.onmessage = ({ data }) => {
    const {
      id,
      data: { params },
    } = JSON.parse(data)
    setTimeout(
      () => socket.send(id + '\n200' + JSON.stringify({ result: params[0] })),
      params[0] === 1 ? 50 : 0,
    )
  }
  const replies = await Promise.all(
    [1, 2, 3].map(async (n) => {
      const response = await call('getblockhash', [n])
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('access-control-allow-origin'), production)
      return (await response.json()).result
    }),
  )
  assert.deepEqual(replies, [1, 2, 3])
  socket.close()
  await once(socket, 'close')
  assert.equal((await call('getblockchaininfo')).status, 503)
  console.log(
    'PASS Worker origin and method policy, connector authentication, concurrent replies, disconnect.',
  )
} finally {
  await mf.dispose()
}
