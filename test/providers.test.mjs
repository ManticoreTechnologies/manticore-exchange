import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { once } from 'node:events'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allowed, bridgeOrigin, production } from '../proxy/policy.mjs'
import { coreClient, settings } from '../proxy/core.mjs'
import { localBridge } from '../proxy/local.mjs'
import { genesis } from '../src/chain.ts'
import { providers, request, indexOrigin, endpoint, ProviderPool } from '../src/providers.ts'
import { walletSnapshot } from '../src/network.ts'
import { p2pkh } from '../src/evr.ts'

const address = 'mfWxJ45yp2SFn7UciZyNpvDKrzbhyfKrY8'
const script = p2pkh(address, 'test')
const head = {
  chain: 'test',
  blocks: 201,
  headers: 201,
  bestblockhash: 'ab'.repeat(32),
  mediantime: Math.floor(Date.now() / 1000),
  difficulty: 1,
}
const utxo = {
  address,
  txid: 'cd'.repeat(32),
  script,
  height: 195,
  assetName: 'EVR',
  outputIndex: 0,
  satoshis: 200000000000,
}
const indexURL = indexOrigin + '/rpc/test'
const result = (value) => Response.json({ result: value })
const valid = (method, params) => {
  if (method === 'getblockchaininfo') return result(head)
  if (method === 'getblockhash') return result(params[0] === 0 ? genesis.test : head.bestblockhash)
  if (method === 'getaddressmempool') return result([])
  if (method === 'getaddressutxos') return result(params[0].assetName === 'EVR' ? [utxo] : [])
  throw Error('Unexpected ' + method)
}
function intercept(t, reply) {
  providers.test.configure(false)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.cache, 'no-store')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.referrerPolicy, 'no-referrer')
    const { method, params } = JSON.parse(opts.body)
    calls.push({ url, method, params })
    return reply(url, method, params, opts.signal) ?? valid(method, params)
  })
  return calls
}
test('a failed asset query restarts the complete balance on the fallback and pins its source', async (t) => {
  const calls = intercept(t, (url, method, params) => {
    if (url === endpoint.test && method === 'getaddressutxos')
      return params[0].assetName === '*'
        ? new Response(null, { status: 503 })
        : result([{ ...utxo, satoshis: 1 }])
  })
  const snap = await walletSnapshot('test', address)
  assert.equal(snap.height, head.blocks)
  assert.equal(snap.provider, 'index')
  assert.deepEqual(
    snap.coins.map((c) => c.value),
    [200000000000n],
  )
  for (const url of [endpoint.test, indexURL]) {
    const lookups = calls.filter((v) => v.url === url)
    assert.equal(lookups.filter((v) => v.method === 'getaddressmempool').length, 1)
    assert.equal(lookups.filter((v) => v.method === 'getaddressutxos').length, 2)
  }
  assert.deepEqual(
    providers.test.health.map((h) => h.state),
    ['failed', 'ready'],
  )
  calls.length = 0
  await walletSnapshot('test', address)
  assert(calls.every((v) => v.url === indexURL))
})
test('wrong network, stale chain, mismatched tip and lagging nodes cannot receive an address', async (t) => {
  let bad
  const calls = intercept(t, (url, method) => {
    if (url === endpoint.test) return new Response(null, { status: 521 })
    if (method === 'getblockchaininfo') return result({ ...head, ...bad })
  })
  for (const fault of [
    { chain: 'main' },
    { mediantime: 5 },
    { headers: 204 },
    { bestblockhash: 'ff'.repeat(32) },
  ]) {
    bad = fault
    await assert.rejects(walletSnapshot('test', address), /Evrmore.*521.*Manticore/)
  }
  assert(!calls.some((c) => c.method.startsWith('getaddress')))
})
test('a fallback must agree with the previous verified block before it receives a query', async (t) => {
  let fail = false
  const calls = intercept(t, (url, method, params) => {
    if (url === endpoint.test && fail) throw new TypeError('offline')
    if (url === indexURL && method === 'getblockchaininfo')
      return result({ ...head, headers: 202, blocks: 202 })
    if (url === indexURL && method === 'getblockhash' && params[0] === 201)
      return result('ee'.repeat(32))
  })
  await walletSnapshot('test', address)
  fail = true
  await assert.rejects(walletSnapshot('test', address), /disagree/)
  assert(!calls.some((c) => c.url === indexURL && c.method.startsWith('getaddress')))
})
test('a negative result and inconsistent outputs stop on the answering provider', async (t) => {
  let malformed = false
  const calls = intercept(t, (_, method) => {
    if (method === 'getaddressutxos')
      return malformed
        ? result([{ ...utxo, script: '51' }])
        : Response.json({ result: null, error: { code: -5, message: 'private node details' } })
  })
  await assert.rejects(
    walletSnapshot('test', address),
    (e) => e.message.includes('-5') && !e.message.includes('private'),
  )
  assert.equal(providers.test.health[0].state, 'ready')
  malformed = true
  await assert.rejects(walletSnapshot('test', address), /Invalid entry/)
  assert(calls.every((c) => c.url === endpoint.test))
})
test('local-only never falls back, Mainnet skips the Testnet index, and read providers cannot broadcast', async (t) => {
  const calls = intercept(t, () => new Response(null, { status: 503 }))
  providers.test.configure(true)
  await assert.rejects(walletSnapshot('test', address), /Local Core/)
  assert(calls.length && calls.every((c) => c.url === bridgeOrigin + '/rpc/test'))
  const main = new ProviderPool('main')
  await main.probe()
  assert.deepEqual(main.ids, ['public'])
  assert(calls.some((c) => c.url === endpoint.main))
  const count = calls.length
  for (const id of ['index', 'local'])
    await assert.rejects(request('test', id, 'sendrawtransaction', ['00']), /Read-only/)
  await assert.rejects(request('main', 'index', 'getblockchaininfo'), /Testnet only/)
  assert.equal(calls.length, count)
})
test('switching modes cancels an unfinished public read without falling through', async (t) => {
  let started
  const entered = new Promise((resolve) => (started = resolve))
  const calls = intercept(t, (_, method, params, signal) => {
    if (method === 'getaddressmempool')
      return new Promise((resolve, reject) => {
        started()
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
  })
  const p = walletSnapshot('test', address)
  await entered
  providers.test.configure(true)
  await assert.rejects(p, { name: 'AbortError' })
  assert(calls.every((v) => v.url === endpoint.test))
  assert.deepEqual(providers.test.health, [{ id: 'local', state: 'idle' }])
  assert.equal(providers.test.active, undefined)
})
test('bridge accepts exact read shapes only', () => {
  const data = { method: 'getaddressutxos', params: [{ addresses: [address], assetName: '*' }] }
  assert(allowed(data, 'test'))
  assert(!allowed(data, 'main'))
  for (const v of [
    [data],
    { ...data, url: production },
    { ...data, params: [{ ...data.params[0], extra: 1 }] },
    { method: 'getblockhash', params: [-1] },
    { method: 'listaddressesbyasset', params: ['TEST', false, 1002, 0] },
    ...['getwalletinfo', 'signmessage', 'signrawtransaction', 'sendrawtransaction', 'stop'].map(
      (method) => ({ method, params: [] }),
    ),
  ]) {
    assert(!allowed(v, 'test'))
  }
  assert.throws(() => settings('test', { MAE_RPC_PORT: '39751' }))
  assert.throws(() => settings('wrong'))
  assert.equal(settings('test', {}).port, 18819)
  assert.equal(settings('main', {}).port, 8819)
})
test('the loopback bridge enforces its host, origin, network, content type and read policy', async (t) => {
  let reads = 0
  const server = localBridge(
    {
      read: async () => {
        reads++
        return '{"result":123}'
      },
    },
    'test',
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  function call({
    method = 'POST',
    path = '/rpc/test',
    headers = {},
    body = { method: 'getblockchaininfo', params: [] },
  } = {}) {
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path,
          method,
          headers: {
            Host: new URL(bridgeOrigin).host,
            Origin: production,
            'Content-Type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          res.resume()
          resolve(res)
        },
      )
      req.on('error', reject)
      req.end(method === 'OPTIONS' ? undefined : JSON.stringify(body))
    })
  }
  const pre = await call({
    method: 'OPTIONS',
    headers: { 'Access-Control-Request-Method': 'POST' },
  })
  assert.equal(pre.statusCode, 204)
  assert.equal(pre.headers['access-control-allow-origin'], production)
  for (const changes of [
    { headers: { Host: 'example.org' } },
    { headers: { Origin: 'https://example.org' } },
    { headers: { Cookie: 'x=y' } },
    { headers: { Authorization: 'invalid' } },
    { path: '/rpc/main' },
    { body: { method: 'getwalletinfo', params: [] } },
  ]) {
    assert.equal((await call(changes)).statusCode, 403)
  }
  assert.equal((await call({ headers: { 'Content-Type': 'text/plain' } })).statusCode, 405)
  assert.equal((await call({ body: 'x'.repeat(5000) })).statusCode, 400)
  assert.equal((await call()).statusCode, 200)
  assert.equal(reads, 1)
})
test('Core adapter verifies indexes, preserves integer bytes and redacts internal errors', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'mae-mock-'))
  const cookie = join(folder, 'auth')
  await writeFile(cookie, 'mock:disposable')
  const methods = []
  const server = createServer(async (req, res) => {
    assert.equal(
      req.headers.authorization,
      'Basic ' + Buffer.from('mock:disposable').toString('base64'),
    )
    let body = ''
    for await (const part of req) body += part
    const { method, params } = JSON.parse(body)
    methods.push(method)
    const values = {
      getblockchaininfo: { ...head, private: 'server info' },
      getblockhash: params[0] === 0 ? genesis.test : head.bestblockhash,
      getaddressutxos: [],
      getaddressmempool: [],
      listassets: {},
      getblock: { tx: ['cc'.repeat(32)] },
      getrawtransaction: 'abcd',
    }
    if (method === 'getaddressbalance')
      return res.end('{"id":1,"result":[{"balance":9007199254740993}],"error":null}')
    if (method === 'getassetdata')
      return res
        .writeHead(500)
        .end(
          JSON.stringify({
            id: 1,
            result: null,
            error: { code: -5, message: 'private server detail' },
          }),
        )
    res.end(JSON.stringify({ id: 1, result: values[method], error: null }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(folder, { recursive: true, force: true })
  })
  const core = coreClient({ net: 'test', cookie, port: server.address().port })
  await core.ready()
  assert(methods.includes('getrawtransaction') && methods.includes('getaddressmempool'))
  assert(!(await core.read({ method: 'getblockchaininfo', params: [] })).includes('private'))
  assert.match(
    await core.read({ method: 'getaddressbalance', params: [{ addresses: [address] }, true] }),
    /9007199254740993/,
  )
  const error = await core.read({ method: 'getassetdata', params: ['TEST'] })
  assert(!error.includes('private'))
  assert.equal(JSON.parse(error).error.code, -5)
  await assert.rejects(core.read({ method: 'signmessage', params: [] }), /denied/)
})
