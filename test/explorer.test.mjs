import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { base58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { serialize, txid } from '../src/evr.ts'
import {
  activity,
  addressOK,
  assetLink,
  assetOK,
  atomic,
  block,
  decodeRead,
  detail,
  holders,
  issuance,
  kind,
  link,
  normalizeName,
  parentOf,
  percent,
  registryHeight,
  related,
  route,
  syncNames,
  target,
  traceStep,
  transaction,
} from '../src/explorer.ts'

function address(n, prefix = 33) {
  const b = new Uint8Array(21)
  b[0] = prefix
  new DataView(b.buffer).setUint32(17, n)
  return base58check(sha256).encode(b)
}
const signal = new AbortController().signal
const hash = 'ab'.repeat(32),
  zero = '0'.repeat(64)
function mock(t, data) {
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(url, 'https://evr-rpc-mainnet.evrmorecoin.org/rpc')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.referrerPolicy, 'no-referrer')
    assert.equal(opts.redirect, 'error')
    const { method, params } = JSON.parse(opts.body)
    if (method === 'getblockchaininfo')
      return Response.json({
        result: {
          chain: 'main',
          blocks: 900000,
          headers: 900000,
          mediantime: Math.floor(Date.now() / 1000),
          bestblockhash: hash,
        },
      })
    if (method === 'getblockhash' && (params[0] === 0 || params[0] === 900000))
      return Response.json({
        result:
          params[0] === 0
            ? '0000007b11d0481b2420a7c656ef76775d54ab5b29ee7ea250bc768535693b05'
            : hash,
      })
    assert(Object.hasOwn(data, method), method)
    const result = typeof data[method] === 'function' ? data[method](...params) : data[method]
    return new Response(JSON.stringify({ result }))
  })
}
for (const net of ['main', 'test']) {
  test(net + ' registry has unique, routable names and exact supplies', () => {
    const data = JSON.parse(brotliDecompressSync(readFileSync('registry/' + net + '.json.br')))
    assert.equal(data.net, net)
    assert(data.height > 0 && data.rows.length > 0)
    assert.equal(new Set(data.rows.map((r) => r[0])).size, data.rows.length)
    for (const [name, v, u, h, flags] of data.rows) {
      assert(assetOK(name), name)
      assert.equal(route(net, assetLink(net, name)).id, name)
      assert(
        atomic(v) >= 0n &&
          u >= 0 &&
          u <= 8 &&
          h <= data.height &&
          h >= 0 &&
          flags >= 0 &&
          flags < 8,
      )
    }
  })
}
test('case-sensitive names, parent boundaries and explicit block and tx searches', () => {
  assert.equal(normalizeName('root/child#Art-7'), 'ROOT/CHILD#Art-7')
  assert.equal(parentOf('ROOT/CHILD#Art-7'), 'ROOT/CHILD')
  assert.equal(parentOf('#KYC/#US'), '#KYC')
  assert.equal(parentOf('$TEST'), 'TEST')
  assert.equal(kind('#KYC/#US'), 'Qualifier')
  assert.equal(kind('NAME~MARKET'), 'Channel')
  assert(related('ASSET', 'ASSET#A'))
  assert(!related('ASSET', 'ASSET2'))
  const names = new Set(['123', 'ROOT#Foo', 'ROOT#FOO'])
  assert.equal(target('main', '123', names), assetLink('main', '123'))
  assert.equal(target('main', 'block:123', names), link('main', 'block', 123))
  assert.equal(target('main', 'tx:' + zero, names), link('main', 'tx', zero))
  assert.equal(target('main', 'root#Foo', names), assetLink('main', 'ROOT#Foo'))
  assert.equal(target('main', 'root#foo', names), '')
  assert.equal(target('main', address(1), names), link('main', 'address', address(1)))
})
test('reject malformed fragments, wrong networks, invalid checksums and unsafe search text', () => {
  for (const h of [
    '#explorer/main/asset/%C0',
    '#explorer/main/asset/A*',
    '#explorer/main/asset/%3Cimg%3E',
    '#explorer/main/address/invalid',
    '#explorer/main/block/-1',
    '#explorer/test/tx/' + hash,
    '#explorer/main/asset/ABC/XYZ',
  ]) {
    assert.equal(route('main', h).page, 'invalid')
  }
  for (const type of [33, 92, 111, 196]) {
    const a = address(4, type)
    assert(addressOK([33, 92].includes(type) ? 'main' : 'test', a))
    assert(!addressOK([33, 92].includes(type) ? 'test' : 'main', a))
    assert(!addressOK('main', a.slice(0, -1) + '0'))
  }
})
test('atomic amounts are lossless for scientific notation and balances beyond safe integers', () => {
  const a = address(4)
  const data = decodeRead(
    '{"' +
      a +
      '":21000000000.00000001,"amount":1e-8,"balance":2100000000000000001,"satoshis":-2100000000000000001}',
  )
  assert.equal(atomic(data[a]), 2100000000000000001n)
  assert.equal(atomic(data.amount), 1n)
  assert.equal(data.balance, '2100000000000000001')
  assert.equal(data.satoshis, '-2100000000000000001')
  assert.equal(percent(1n, 20000n), '<0.01%')
  assert.equal(percent(1n, 3n), '33.33%')
  for (const n of ['1e-9', '-1', '0x10', '1e10000']) assert.throws(() => atomic(n))
})
test('holder paging uses look-ahead and includes the boundary address exactly once', async (t) => {
  const rows = Array.from({ length: 1003 }, (_, i) => [address(i), 1])
  mock(t, {
    listaddressesbyasset: (name, countOnly, count, offset) => {
      assert.equal(name, 'TEST')
      assert.equal(countOnly, false)
      assert.equal(count, 1001)
      return Object.fromEntries(rows.slice(offset, offset + count))
    },
  })
  const first = await holders('main', 'TEST', 0, signal),
    next = await holders('main', 'TEST', 1000, signal)
  assert(first.more && !next.more)
  assert.deepEqual(
    [...first.rows, ...next.rows].map((v) => v.address),
    rows.map((v) => v[0]),
  )
})
test('address history nets change outputs and rejects cross-asset deltas', async (t) => {
  const a = address(9)
  const event = { txid: hash, assetName: 'MAPLE', satoshis: -1000, height: 415, address: a }
  mock(t, { getaddressdeltas: [event, { ...event, satoshis: 120 }] })
  assert.deepEqual(await activity('main', a, 'MAPLE', signal), [
    { id: hash, change: -880n, height: 415 },
  ])
  await assert.rejects(activity('main', a, 'WRONG', signal))
})
test('zero-hash index hints require the matching creation, height and transaction', async (t) => {
  const id = 'df745a3ee1050a9557c3b449df87bdd8942980dff365f7f5a93bc10cb1080188'
  const d = { name: 'SATORI', block_height: 21933, blockhash: zero }
  const v = { txid: id, vout: [{ scriptPubKey: { asset: { name: d.name }, type: 'new_asset' } }] }
  mock(t, {
    getblockhash: (h) => {
      assert.equal(h, 33177)
      return hash
    },
    getblock: { hash, height: 33177, tx: [v], time: 1669157225 },
  })
  assert.equal(registryHeight('test', d.name, d.block_height), 21933)
  assert.equal((await issuance('main', d, signal)).id, id)
  v.txid = hash
  await assert.rejects(issuance('main', d, signal))
  v.vout[0].scriptPubKey.type = 'transfer_asset'
  assert.equal(await issuance('main', d, signal), null)
})
test('sync never silently drops known names, exact detail refuses a different asset', async (t) => {
  const base = { rows: [{ name: 'MAPLE' }], names: new Set(['MAPLE']), height: 12, hash }
  const names = ['MAPLE', 'NEW']
  mock(t, { listassets: (name) => (name === '*' ? names : { MAPLE: { name: 'NEW' } }) })
  const current = await syncNames('main', base, signal)
  assert(current.names.has('NEW'))
  assert.equal(current.rows[0].supply, null)
  names.shift()
  await assert.rejects(syncNames('main', base, signal))
  await assert.rejects(detail('main', 'MAPLE', signal))
})
test('transactions bind output scripts to the raw ID and spending links must reference the previous outpoint', async (t) => {
  const raw = serialize({
    version: 2,
    lock: 0,
    inputs: [{ txid: hash, index: 4, sig: '', sequence: 1 }],
    outputs: [{ value: 5n, script: '51' }],
  })
  const id = txid(raw)
  const obj = {
    txid: id,
    hex: raw,
    vin: [{ txid: hash, vout: 4, valueSat: 9 }],
    vout: [{ n: 0, scriptPubKey: { type: 'nonstandard', hex: '51' } }],
  }
  mock(t, {
    getrawtransaction: obj,
    getblockhash: hash,
    getblock: { height: 2, hash, merkleroot: hash, tx: [id] },
  })
  assert.equal((await transaction('main', id, signal)).fee, 4n)
  const previous = [{ id: hash, spends: [{ index: 4, id }] }]
  assert.equal((await traceStep('main', 'TEST', {}, previous, signal)).id, id)
  previous[0].spends[0].index = 5
  await assert.rejects(traceStep('main', 'TEST', {}, previous, signal))
  obj.vout[0].scriptPubKey.hex = '52'
  await assert.rejects(transaction('main', id, signal))
  await assert.rejects(transaction('main', hash, signal))
  await assert.rejects(block('main', '3', signal))
})

test('ordinary output addresses and quantities come from transaction bytes', async (t) => {
  const script = '76a914' + '00'.repeat(19) + '0188ac' + 'c01165767274045445535400e1f5050000000075'
  const raw = serialize({
    version: 2,
    lock: 0,
    inputs: [{ txid: hash, index: 1, sig: '', sequence: 1 }],
    outputs: [{ value: 0n, script }],
  })
  const id = txid(raw)
  const info = {
    type: 'transfer_asset',
    hex: script,
    asset: { name: 'TEST', amount: 1 },
    addresses: [address(1)],
  }
  mock(t, {
    getrawtransaction: {
      txid: id,
      hex: raw,
      vin: [{ txid: hash, vout: 1 }],
      vout: [{ n: 0, scriptPubKey: info }],
    },
  })
  assert.equal((await transaction('main', id, signal)).outputs[0].quantity, 100000000n)
  info.asset.amount = 2
  await assert.rejects(transaction('main', id, signal), /script/)
  info.asset.amount = 1
  info.addresses = [address(2)]
  await assert.rejects(transaction('main', id, signal), /address/)
})
