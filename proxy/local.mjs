import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import {
  allowed,
  bounded,
  bridgeOrigin,
  headers,
  jsonType,
  maxBody,
  production,
} from './policy.mjs'
import { coreClient, settings } from './core.mjs'

export function localBridge(core, net, origin = production) {
  if (origin !== production && !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin))
    throw Error('Invalid Exchange origin.')
  let pending = 0
  return createServer(
    { requestTimeout: 10000, headersTimeout: 5000, maxHeaderSize: 8192 },
    async (req, res) => {
      if (
        req.headers.host !== new URL(bridgeOrigin).host ||
        req.url !== '/rpc/' + net ||
        req.headers.origin !== origin ||
        req.headers.authorization ||
        req.headers.cookie
      ) {
        return res.writeHead(403).end()
      }
      const send = (code, text = '') =>
        res
          .writeHead(code, { ...headers(origin), 'Access-Control-Allow-Private-Network': 'true' })
          .end(text)
      if (req.method === 'OPTIONS' && req.headers['access-control-request-method'] === 'POST')
        return send(204)
      if (req.method !== 'POST' || !jsonType(req.headers['content-type'])) return send(405)
      if (pending >= 8) return send(429)
      pending++
      try {
        let data
        try {
          data = JSON.parse(await bounded(req, maxBody))
        } catch {
          return send(400)
        }
        if (!allowed(data, net)) return send(403)
        try {
          return send(200, await core.read(data))
        } catch {
          return send(503)
        }
      } finally {
        pending--
      }
    },
  )
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = settings(process.argv[2])
  const core = coreClient(config)
  const server = localBridge(core, config.net, process.env.MAE_SITE)
  try {
    await core.ready()
    server.listen(39751, '127.0.0.1', () =>
      console.log(
        'Read-only ' + config.net + ' bridge ready at ' + bridgeOrigin + '. Stop with Ctrl+C.',
      ),
    )
  } catch (e) {
    console.error(
      'Core is unavailable. Check network, tip, cookie file, RPC port and address, asset and transaction indexes.',
      e.code || e.message,
    )
    process.exitCode = 1
  }
}
