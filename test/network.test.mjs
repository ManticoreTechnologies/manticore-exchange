import { test } from 'node:test'
import assert from 'node:assert/strict'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import {
  addressFrom,
  assetData,
  COIN,
  createSale,
  hash,
  p2pkh,
  parseTx,
  serialize,
  spend,
  txid,
  verifyParent,
  verifySigned,
} from '../src/evr.ts'
import { providers } from '../src/providers.ts'
import { balances, broadcast, checkCoins, metadata, status } from '../src/network.ts'

const net = 'test',
  key = secp256k1.keygen(),
  address = addressFrom(key.publicKey, net)
const payee = addressFrom(secp256k1.keygen().publicKey, net)
const script = p2pkh(address, net)
const parent = serialize({
  version: 2,
  lock: 0,
  inputs: [{ txid: '47'.repeat(32), index: 1, sequence: 4294967295, sig: '' }],
  outputs: [{ value: 5n * COIN, script }],
})
const coin = {
  txid: txid(parent),
  index: 0,
  address,
  script,
  asset: 'EVR',
  value: 5n * COIN,
  height: 120,
}
const node = {
  getblockchaininfo: {
    chain: net,
    bestblockhash: '4f'.repeat(32),
    blocks: 120,
    headers: 120,
    mediantime: Math.floor(Date.now() / 1000),
  },
  gettxout: { confirmations: 1, coinbase: false, scriptPubKey: { hex: script } },
  getblockhash: '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4',
  getrawtransaction: parent,
  getaddressutxos: [
    {
      address,
      txid: coin.txid,
      outputIndex: 0,
      script,
      assetName: 'EVR',
      satoshis: '500000000',
      height: 120,
    },
  ],
  getaddressmempool: [],
}
function setup(t, overrides = {}) {
  providers.test.configure(false)
  const methods = []
  const data = { ...node, ...overrides }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.match(
      url,
      /^https:\/\/(?:evr-rpc-testnet\.evrmorecoin\.org\/rpc|mae-index\.[\w-]+\.workers\.dev\/rpc\/test)$/,
    )
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    const { method, params } = JSON.parse(opts.body)
    methods.push(method)
    assert(Object.hasOwn(data, method), method)
    const result =
      method === 'getblockhash' && params[0] === 120 && data[method] === node.getblockhash
        ? node.getblockchaininfo.bestblockhash
        : typeof data[method] === 'function'
          ? data[method](...params)
          : data[method]
    return new Response(JSON.stringify({ result }))
  })
  return { methods, data }
}
function sign(plan) {
  const t = structuredClone(plan.tx)
  t.inputs[0].sig = script
  const digest = hash(Buffer.from(serialize(t) + '01000000', 'hex'))
  const der = secp256k1.sign(digest, key.secretKey, { prehash: false, format: 'der' })
  t.inputs[0].sig = bytesToHex(Uint8Array.of(der.length + 1, ...der, 1, 33, ...key.publicKey))
  return serialize(t)
}
test('post-upgrade issues, reissues and legacy transfers parse separately', () => {
  const v2 =
    script + 'c0266576727101efcdab054d41504c4500ac23fc060000000201000000000000000000000001010175'
  assert.deepEqual(assetData(v2), { name: 'MAPLE', value: 300n * COIN })
  assert.deepEqual(assetData(v2.replace('65767271', '65767272')), {
    name: 'MAPLE',
    value: 300n * COIN,
  })
  const legacy = v2.replace('c0266576727101efcdab', 'c02265767271')
  assert.deepEqual(assetData(legacy), { name: 'MAPLE', value: 300n * COIN })
  for (const s of [
    v2.replace('01efcdab', '02efcdab'),
    v2.replace('c026', 'c04c26'),
    v2.replace('65767271', '65767274'),
    v2 + '75',
  ])
    assert.throws(() => assetData(s))
  assert.throws(() => createSale({ ...coin, script: v2, asset: 'MAPLE', value: COIN }, COIN, net))
})
test('witness parents use the non-witness id, signed spends remain legacy only', () => {
  const witness = parent.slice(0, 8) + '0001' + parent.slice(8, -8) + '01020102' + parent.slice(-8)
  verifyParent(coin, witness, net)
  assert.throws(() => parseTx(witness))
  assert.throws(() => verifyParent({ ...coin, txid: txid(witness) }, witness, net))
  assert.throws(() => verifyParent(coin, witness.slice(0, -16) + '00' + witness.slice(-8), net))
})
test('mempool spends disappear from the spendable index and duplicate rows are reconciled', async (t) => {
  const { data } = setup(t)
  assert.deepEqual(await balances(net, address), [coin])
  data.getaddressmempool = [{ prevtxid: coin.txid, prevout: 0 }]
  assert.deepEqual(await balances(net, address), [])
  data.getaddressmempool = []
  data.getaddressutxos = [...node.getaddressutxos, { ...node.getaddressutxos[0], satoshis: '4' }]
  await assert.rejects(balances(net, address), /Conflicting/)
})
test('network identity, freshness, unspent status, maturity and parent are mandatory', async (t) => {
  const { data } = setup(t)
  await checkCoins(net, [coin])
  for (const [field, value] of [
    ['getblockhash', '00'.repeat(32)],
    ...[{ chain: 'main' }, { headers: 130 }, { mediantime: 1 }, { blocks: -1 }].map((v) => [
      'getblockchaininfo',
      { ...node.getblockchaininfo, ...v },
    ]),
    ['gettxout', null],
    ...[
      { coinbase: true, confirmations: 100 },
      { coinbase: undefined },
      { confirmations: 0 },
      { confirmations: -2 },
      { scriptPubKey: { hex: '51' } },
    ].map((v) => ['gettxout', { ...node.gettxout, ...v }]),
    ['getrawtransaction', parent + '00'],
  ]) {
    data[field] = value
    await assert.rejects(checkCoins(net, [coin]))
    data[field] = node[field]
  }
  data.gettxout = { ...node.gettxout, coinbase: true, confirmations: 101 }
  await checkCoins(net, [coin])
})
test('unsupported or ambiguous tolls stop verification', async (t) => {
  const { data } = setup(t)
  const asset = { units: 2, name: 'MAPLE', version: '2' }
  for (const row of [
    {},
    { toll_amount: 1, toll_address: address },
    { toll_amount: false, toll_address: '' },
    { toll_amount: 0, toll_address: address },
  ]) {
    data.getassetdata = { ...asset, ...row }
    await assert.rejects(metadata(net, 'MAPLE'), /toll/)
  }
  data.getassetdata = { ...asset, toll_amount: 0, toll_address: '' }
  assert.equal((await metadata(net, 'MAPLE')).units, 2)
})
test('broadcast is bound to the reviewed wallet, live session, exact spend and txid', async (t) => {
  const plan = spend([coin], address, net, { to: payee, value: COIN })
  const raw = sign(plan)
  assert.equal(verifySigned(plan, raw, net), txid(raw))
  const { methods, data } = setup(t, { sendrawtransaction: txid(raw) })
  const active = () => true
  await assert.rejects(broadcast(net, raw, plan, payee, active), /wallet/)
  await assert.rejects(
    broadcast(net, raw, plan, address, () => false),
    /closed/,
  )
  assert(methods.includes('gettxout'))
  await assert.rejects(broadcast(net, raw + '00', plan, address, active))
  data.gettxout = null
  await assert.rejects(broadcast(net, raw, plan, address, active), /spent/)
  data.gettxout = node.gettxout
  assert(!methods.includes('sendrawtransaction'))
  assert.equal(await broadcast(net, raw, plan, address, active), txid(raw))
  assert.equal(methods.filter((x) => x === 'sendrawtransaction').length, 1)
  data.sendrawtransaction = '0'.repeat(64)
  await assert.rejects(broadcast(net, raw, plan, address, active), /Unexpected/)
})
test('independent settlement check refuses extra destinations and inconsistent fees even with valid signatures', () => {
  const p = spend([coin], address, net, { to: payee, value: COIN })
  for (const mutate of [
    (v) => (v.tx.outputs[0].script = p2pkh(payee, net)),
    (v) => v.tx.outputs[0].value--,
    (v) => {
      v.tx.outputs[0].value -= COIN
      v.fee += COIN
    },
    (v) => (v.tx.lock = 1),
    (v) => (v.tx.inputs[0].sequence = 1),
  ]) {
    const q = structuredClone(p)
    mutate(q)
    assert.throws(() => verifySigned(q, sign(q), net))
  }
})
test('receipts reject negative, non-numeric, inconsistent or unrelated confirmations', async (t) => {
  const blockhash = node.getblockchaininfo.bestblockhash
  const { data } = setup(t, { getblockhash: (h) => (h === 0 ? node.getblockhash : blockhash) })
  const tx = { txid: coin.txid, hex: parent, height: 120, blockhash, confirmations: 1 }
  for (const changes of [
    { confirmations: -1 },
    { confirmations: '1' },
    { confirmations: 2 },
    { blockhash: node.getblockhash },
    { height: undefined },
    { hex: parent + '00' },
  ]) {
    data.getrawtransaction = { ...tx, ...changes }
    await assert.rejects(status(net, coin.txid))
  }
  data.getrawtransaction = { txid: tx.txid, hex: parent }
  assert.equal(await status(net, coin.txid), 0)
  data.getrawtransaction = tx
  assert.equal(await status(net, coin.txid), 1)
})

test('pending spends block a second submission even when gettxout is cached', async (t) => {
  const p = spend([coin], address, net, { to: payee, value: COIN })
  const { methods } = setup(t, { getaddressmempool: [{ prevtxid: coin.txid, prevout: 0 }] })
  await assert.rejects(
    broadcast(net, sign(p), p, address, () => true),
    /pending/,
  )
  assert(methods.includes('gettxout') && !methods.includes('sendrawtransaction'))
})
test('transport failures after a send never retry automatically', async (t) => {
  const p = spend([coin], address, net, { to: payee, value: COIN })
  const { methods } = setup(t, {
    sendrawtransaction: () => {
      throw new TypeError('offline')
    },
  })
  await assert.rejects(
    broadcast(net, sign(p), p, address, () => true),
    /may have been sent/,
  )
  assert.equal(methods.filter((v) => v === 'sendrawtransaction').length, 1)
})
