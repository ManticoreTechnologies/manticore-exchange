import { test } from 'node:test'
import assert from 'node:assert/strict'
import { secp256k1, schnorr } from '@noble/curves/secp256k1.js'
import { base64 } from '@scure/base'
import {
  addressFrom,
  amount,
  assetData,
  authenticate,
  challenge,
  COIN,
  createSale,
  fromCore,
  messageHash,
  p2pkh,
  parseAmount,
  parseTx,
  serialize,
  spend,
  tradable,
  txid,
  verifyParent,
  verifySigned,
} from '../src/evr.ts'
import { announce, readLink, shareLink, validate } from '../src/peers.ts'
import { decodeJSON } from '../src/network.ts'

const net = 'main',
  origin = 'https://example.org'
const sample = secp256k1.keygen(),
  address = addressFrom(sample.publicKey, net)
const dest = addressFrom(secp256k1.keygen().publicKey, net)
const coin = {
  address,
  script: p2pkh(address, net),
  asset: 'EVR',
  txid: '13'.repeat(32),
  index: 2,
  value: 5n * COIN,
  height: 14,
}
const lot = {
  ...coin,
  txid: '24'.repeat(32),
  script: coin.script + 'c01165767274045445535400e1f5050000000075',
  asset: 'TEST',
  value: COIN,
}
function sign(c, key = sample.secretKey, compressed = true) {
  const sig = secp256k1.sign(messageHash(c.message), key, { prehash: false, format: 'recovered' })
  sig[0] += compressed ? 31 : 27
  return base64.encode(sig)
}
test('network-specific P2PKH including base58 checksum', () => {
  assert.match(address, /^E/)
  assert.throws(() => p2pkh(address.slice(0, -1) + '0', net))
  assert.throws(() => p2pkh(address, 'test'))
  assert.throws(() => p2pkh('WIF or words', net))
})
test('uncompressed and compressed Core messages recover the same type of public key the signer used', () => {
  for (const flag of [true, false]) {
    const key = secp256k1.getPublicKey(sample.secretKey, flag)
    const a = addressFrom(key, net),
      c = challenge(a, net, origin)
    const sig = sign(c, sample.secretKey, flag)
    assert.equal(authenticate(c, sig, origin, net), a)
    assert.throws(() => authenticate(c, sig, origin, net))
  }
})
test('expired, malformed, different origin, nonce, wrong network or key cannot sign in', () => {
  const c = challenge(address, net, origin)
  const sig = sign(c)
  assert.throws(() => authenticate(c, sig, origin, net, c.expires))
  assert.throws(() => authenticate(c, sig, origin, 'test'))
  assert.throws(() => authenticate(c, sig, 'https://other.example', net))
  assert.throws(() => authenticate(c, sign(c, secp256k1.keygen().secretKey), origin, net))
  assert.throws(() => authenticate(challenge(address, net, origin), sig, origin, net))
  assert.throws(() => authenticate(c, '!', origin, net))
})
test('fixed-point amounts preserve base units and reject rounding or floating point inputs', () => {
  for (const s of ['0.00000001', '9999999999.99999999', '21000000000'])
    assert.equal(amount(parseAmount(s)), s)
  for (const s of ['0', '01', '-5', '1e-7', '1.000000001', '21000000001', 'Infinity', '0x100'])
    assert.throws(() => parseAmount(s))
  assert.throws(() => parseAmount('1.01', 1))
  const obj = decodeJSON(
    '{"satoshis":2099999999999999999,"amount":20999999999.99999999,"height":123}',
  )
  assert.deepEqual(obj, {
    satoshis: '2099999999999999999',
    amount: '20999999999.99999999',
    height: 123,
  })
})
test('strict parent checks bind amount, script, address and exact referenced transaction', () => {
  const t = createSale(lot, coin.value, net).tx
  const raw = serialize(t),
    c = { ...coin, txid: txid(raw), index: 0 }
  verifyParent(c, raw, net)
  for (const change of [
    { value: 1n },
    { address: dest },
    { index: 1 },
    { script: '51' },
    { txid: coin.txid },
  ])
    assert.throws(() => verifyParent({ ...c, ...change }, raw, net))
  assert.throws(() => verifyParent(c, raw + '00', net))
})
test('only supported transferable names reach a sale', () => {
  for (const name of ['TEST', 'TICKET/DAILY', 'TEST#001']) assert(tradable(name))
  for (const name of ['EVR', 'TEST!', '$SECRET', '#QUALIFIER', 'ABC~CHAT', 'a bad name', 'ABC\n'])
    assert(!tradable(name))
  assert.throws(() => createSale(coin, COIN, net))
  assert.throws(() => createSale(lot, 1n, net))
  assert.deepEqual(assetData(lot.script), { name: 'TEST', value: COIN })
})
test('spend returns asset and EVR change, never another wallet input', () => {
  const other = { ...coin, address: dest, txid: '03'.repeat(32) }
  const p = spend([coin, other], address, net, { to: dest, value: COIN / 4n, asset: lot })
  assert.equal(p.coins.length, 2)
  assert.deepEqual(p.coins, [lot, coin])
  assert.equal(p.tx.outputs[0].value + p.fee, coin.value)
  assert.equal(p.tx.outputs[0].script, coin.script)
  assert.equal(assetData(p.tx.outputs[1].script).value, COIN / 4n)
  assert(p.tx.outputs[1].script.startsWith(p2pkh(dest, net)))
  assert.equal(assetData(p.tx.outputs[2].script).value, (COIN * 3n) / 4n)
  assert.equal(serialize(parseTx(serialize(p.tx))), serialize(p.tx))
  assert.throws(() => verifySigned(p, serialize(p.tx), net))
})
test('invalid amounts, duplicate inputs, insufficient fees and excess inputs fail closed', () => {
  assert.throws(() => spend([coin], address, net, { to: dest, value: coin.value }))
  assert.throws(() => spend([coin, coin], address, net, { to: dest, value: coin.value + 1n }))
  assert.throws(() => spend([coin], address, net, { to: dest, value: COIN + 1n, asset: lot }))
  assert.throws(() =>
    spend(
      Array.from({ length: 20 }, (_, index) => ({ ...coin, index })),
      address,
      net,
      { to: dest, value: coin.value * 17n },
    ),
  )
  assert.throws(() => spend([coin], address, net, { to: dest, value: 999n }))
})
test('Core JSON extraction and wire parser reject noncanonical data', () => {
  const raw = serialize(createSale(lot, COIN, net).tx)
  assert.equal(fromCore(JSON.stringify({ hex: raw })), raw)
  assert.throws(() => parseTx(raw + '00'))
  assert.throws(() => parseTx(raw.slice(0, -2)))
  assert.throws(() => parseTx(raw.slice(0, 8) + 'fd0100' + raw.slice(10)))
  assert.throws(() => fromCore('{"hex":"not signed"}'))
})
test('offer links never use a request path or query and cannot cross networks', () => {
  const t = createSale(lot, COIN, net).tx
  t.inputs[0].sig = '01'
  const raw = serialize(t),
    link = shareLink(origin, net, raw)
  assert.equal(new URL(link).search, '')
  assert.equal(new URL(link).pathname, '/')
  assert.equal(readLink(link, net), raw)
  assert.throws(() => readLink(link, 'test'))
  assert.throws(() => readLink('javascript:alert(1)', net))
})
test('transport authentication is network scoped and does not substitute for a Core signature', () => {
  const plan = createSale(lot, COIN, net)
  plan.tx.inputs[0].sig = '01'
  const raw = serialize(plan.tx)
  const e = announce(net, raw, schnorr.keygen().secretKey)
  assert.equal(validate(net, e), raw)
  assert.throws(() => validate('test', e))
  assert.throws(() => validate(net, { ...e, created_at: e.created_at - 1000 }))
  assert.throws(() => validate(net, { ...e, content: raw + '00' }))
  assert.throws(() => validate(net, { ...e, sig: '00'.repeat(64) }))
  assert.throws(() => verifySigned(createSale(lot, COIN, net), raw, net, true))
})
