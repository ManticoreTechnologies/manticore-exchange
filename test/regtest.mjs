// No existing data directory, RPC settings, wallet, mainnet or peer connections.
import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomInt } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import {
  challenge,
  authenticate,
  createSale,
  verifyParent,
  verifySale,
  spend,
  verifySigned,
  serialize,
  parseTx,
  COIN,
  txid,
} from '../src/evr.ts'

const dir = mkdtempSync(join(tmpdir(), 'mae-regtest-'))
const bin = process.env.EVR_BIN || ''
const args = ['-datadir=' + dir, '-regtest', '-rpcport=' + randomInt(26000, 47000)]
const node = spawn(
  join(bin, 'evrmored'),
  [
    ...args,
    '-connect=0',
    '-listen=0',
    '-dnsseed=0',
    '-discover=0',
    '-keypool=16',
    '-txindex=1',
    '-assetindex=1',
    '-addressindex=1',
    '-wallet=a.dat',
    '-wallet=b.dat',
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
)
const exit = new Promise((resolve) => node.once('exit', resolve))
function wallet(w) {
  return (...params) => {
    const s = execFileSync(
      join(bin, 'evrmore-cli'),
      [...args, '-rpcwallet=' + w + '.dat', ...params.map(String)],
      { encoding: 'utf8', stdio: 'pipe', timeout: 30000 },
    ).trim()
    try {
      return JSON.parse(s)
    } catch {
      return s
    }
  }
}
const a = wallet('a'),
  b = wallet('b'),
  net = 'regtest'
function utxo(address, asset) {
  const u = a('getaddressutxos', JSON.stringify({ addresses: [address], assetName: asset }))[0]
  const c = {
    txid: u.txid,
    index: u.outputIndex,
    value: BigInt(u.satoshis),
    script: u.script,
    asset: u.assetName,
    address,
    height: u.height,
  }
  verifyParent(c, a('getrawtransaction', u.txid), net)
  assert.throws(() =>
    verifyParent({ ...c, value: c.value + 1n }, a('getrawtransaction', u.txid), net),
  )
  return c
}
try {
  let ready = false
  for (let i = 0; i < 90 && node.exitCode === null; i++) {
    try {
      ready = a('getblockchaininfo').chain === 'regtest'
      if (ready) break
    } catch {}
    await delay(200)
  }
  assert(ready, 'Local regtest did not start.')
  a('generate', 432)
  const maker = a('getnewaddress'),
    buyer = b('getnewaddress')
  const c = challenge(maker, net, 'https://localhost')
  const sig = a('signmessage', maker, c.message)
  assert.equal(authenticate(c, sig, c.origin, net), maker)
  assert.throws(() => authenticate(c, sig, c.origin, net))
  console.log('PASS  Core signmessage, local verification and one-use challenge')
  a('issue', 'MAPLE', 300, maker, '', 2)
  a('sendtoaddress', buyer, 60)
  a('sendtoaddress', maker, 5)
  a('generate', 2)
  const asset = utxo(maker, 'MAPLE'),
    funds = utxo(buyer, 'EVR')
  const order = createSale(asset, 25n * COIN, net)
  const raw = a(
    'signrawtransaction',
    serialize(order.tx),
    'null',
    'null',
    'SINGLE|ANYONECANPAY',
  ).hex
  const sale = verifySale(asset, raw, net)
  const forged = parseTx(raw)
  forged.outputs[0].value -= 1n
  assert.throws(() => verifySale(asset, serialize(forged), net))
  assert.throws(() => verifySale(asset, a('signrawtransaction', serialize(order.tx)).hex, net))
  console.log('PASS  Maker partial, altered price and wrong sighash rejection')
  const plan = spend([funds], buyer, net, { sale })
  const signed = b('signrawtransaction', serialize(plan.tx))
  assert(signed.complete, JSON.stringify(signed.errors))
  const id = verifySigned(plan, signed.hex, net)
  const changed = parseTx(signed.hex)
  changed.outputs[1].value--
  assert.throws(() => verifySigned(plan, serialize(changed), net))
  assert.equal(b('sendrawtransaction', signed.hex), id)
  assert.equal(a('gettxout', asset.txid, asset.index, true), '')
  a('generate', 1)
  assert.equal(b('listassetbalancesbyaddress', buyer).MAPLE, 300)
  assert.equal(a('getaddressbalance', JSON.stringify({ addresses: [maker] })).balance, 30e8)
  assert.equal(
    b('getaddressbalance', JSON.stringify({ addresses: [buyer] })).balance,
    35e8 - Number(plan.fee),
  )
  console.log('PASS  Atomic fill mined, exact asset, EVR, fee and change, outpoint spent')
  const newAsset = utxo(buyer, 'MAPLE')
  const cancelPlan = createSale(newAsset, 3n * COIN, net)
  const second = b(
    'signrawtransaction',
    serialize(cancelPlan.tx),
    'null',
    'null',
    'SINGLE|ANYONECANPAY',
  ).hex
  const old = verifySale(newAsset, second, net)
  const stale = spend([utxo(maker, 'EVR')], maker, net, { sale: old })
  const staleRaw = a('signrawtransaction', serialize(stale.tx)).hex
  verifySigned(stale, staleRaw, net)
  const send = (request) => {
    const tx = spend([utxo(buyer, 'EVR')], buyer, net, request)
    const final = b('signrawtransaction', serialize(tx.tx))
    verifySigned(tx, final.hex, net)
    assert.equal(b('sendrawtransaction', final.hex), txid(final.hex))
    b('generate', 1)
  }
  send({ asset: newAsset, to: buyer, value: newAsset.value })
  assert.throws(() => a('sendrawtransaction', staleRaw))
  send({ asset: utxo(buyer, 'MAPLE'), to: maker, value: 125n * COIN })
  send({ to: maker, value: COIN })
  assert.equal(a('listassetbalancesbyaddress', maker).MAPLE, 125)
  assert.equal(b('listassetbalancesbyaddress', buyer).MAPLE, 175)
  console.log('PASS  Reclaim, stale fill rejection, partial asset transfer, EVR transfer')
} finally {
  if (node.exitCode === null) {
    node.kill('SIGTERM')
    await exit
  }
  rmSync(dir, { recursive: true, force: true })
}
