import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { request } from 'node:http'
import { verifyTip } from '../src/chain.ts'
import { allowed, maxReply, bounded } from './policy.mjs'

export function settings(net, env = process.env) {
  if (net !== 'main' && net !== 'test') throw Error('Specify main or test.')
  const port = Number(env.MAE_RPC_PORT || (net === 'test' ? 18819 : 8819))
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 39751)
    throw Error('Invalid Core port.')
  const cookie =
    env.MAE_RPC_AUTH_FILE ||
    join(
      env.MAE_DATADIR || join(homedir(), '.evrmore'),
      net === 'test' ? 'testnet1' : '',
      '.cookie',
    )
  return { net, port, cookie }
}

// Core stays on loopback. Authentication, paths and raw Core error messages
// never cross the connector boundary. Re-read the cookie after daemon restarts.
export function coreClient({ port, net, cookie }) {
  async function rpc(data) {
    if (!allowed(data, net)) throw Error('Read denied.')
    const auth = (await readFile(cookie, 'utf8')).trim()
    if (!/^[^:\r\n]+:[^\r\n]+$/.test(auth)) throw Error('Invalid local authentication file.')
    const body = JSON.stringify({ jsonrpc: '1.0', id: 1, method: data.method, params: data.params })
    const signal = AbortSignal.timeout(10000)
    const reply = await new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: '/',
          method: 'POST',
          auth,
          agent: false,
          signal,
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
          },
        },
        resolve,
      )
      req.on('error', reject)
      req.end(body)
    })
    if (![200, 400, 404, 500].includes(reply.statusCode)) {
      reply.destroy()
      throw Error('Core connection or authentication failed.')
    }
    const text = await bounded(reply, maxReply)
    const parsed = JSON.parse(text)
    if (!parsed || parsed.id !== 1 || !Object.hasOwn(parsed, 'result'))
      throw Error('Invalid Core envelope.')
    if (parsed.error != null) {
      const code = Number.isSafeInteger(parsed.error.code) ? parsed.error.code : -32603
      return JSON.stringify({
        result: null,
        error: {
          code,
          message: /index/i.test(parsed.error.message) ? 'Index not enabled' : 'Core lookup failed',
        },
      })
    }
    if (reply.statusCode !== 200) throw Error('Invalid Core status.')
    if (data.method === 'getblockchaininfo') {
      const { chain, blocks, headers, bestblockhash, difficulty, mediantime } = parsed.result
      return JSON.stringify({
        result: { chain, blocks, headers, bestblockhash, difficulty, mediantime },
        error: null,
      })
    }
    // Do not round integer amounts by serializing a JS Number.
    return text
  }
  const result = async (method, params = []) => {
    const data = JSON.parse(await rpc({ method, params }))
    if (data.error) throw Error('Index check failed for ' + method)
    return data.result
  }
  async function check() {
    const info = verifyTip(
      net,
      await result('getblockchaininfo'),
      await result('getblockhash', [0]),
    )
    if ((await result('getblockhash', [info.blocks])) !== info.bestblockhash)
      throw Error('Invalid best block.')
    // Query public zero-hash destinations only. No wallet discovery.
    const addresses = [
      net === 'main' ? 'EH9uVaqWRxHuzJbroqzX18yxmeW8XVJyV9' : 'mfWxJ45yp2SFn7UciZyNpvDKrzbhyfKrY8',
    ]
    const outputs = await result('getaddressutxos', [{ addresses, assetName: '*' }])
    const mempool = await result('getaddressmempool', [{ addresses }, true])
    const assets = await result('listassets', ['EVR*', true, 40])
    const block = await result('getblock', [info.bestblockhash, 1])
    const raw = await result('getrawtransaction', [block.tx[0], false])
    if (
      !Array.isArray(outputs) ||
      !Array.isArray(mempool) ||
      !assets ||
      typeof assets !== 'object' ||
      typeof raw !== 'string' ||
      !raw.length
    )
      throw Error('Required index unavailable.')
    return info
  }
  let validUntil = 0,
    checking
  function ready() {
    if (Date.now() < validUntil) return Promise.resolve()
    return (checking ??= check()
      .then(() => {
        validUntil = Date.now() + 30000
      })
      .finally(() => {
        checking = undefined
      }))
  }
  return {
    ready,
    async read(data) {
      if (!allowed(data, net)) throw Error('Read denied.')
      await ready()
      return rpc(data)
    },
  }
}
