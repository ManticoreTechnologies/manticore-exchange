// Local read-only verifier. This file runs outside the website and has no npm dependencies.
// Use your own Core, a trusted copy of this file and independently entered terms.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const scale = 100000000n
function atomic(d) {
  const s = String(d)
  assert(/^(0|[1-9]\d{0,10})(\.\d{1,8})?$/.test(s), 'Invalid decimal value')
  const [a, b = ''] = s.split('.')
  const value = BigInt(a) * scale + BigInt(b.padEnd(8, '0'))
  assert(value <= 21000000000n * scale, 'Value exceeds the monetary range')
  return value
}
function format(n) {
  return String(n / scale) + '.' + String(n % scale).padStart(8, '0')
}
function point(x) {
  return x.txid + ':' + x.vout
}
const networks = {
  main: '0000007b11d0481b2420a7c656ef76775d54ab5b29ee7ea250bc768535693b05',
  test: '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4',
}
export function coreClient(net, { bin = '', dir, wallet, port } = {}) {
  assert(Object.hasOwn(networks, net), 'Specify main or test')
  const args = ['-rpcconnect=127.0.0.1', '-testnet=' + (net === 'test' ? '1' : '0'), '-regtest=0']
  if (dir) args.push('-datadir=' + dir)
  if (wallet) args.push('-rpcwallet=' + wallet)
  if (port) args.push('-rpcport=' + port)
  return (method, ...params) => {
    assert(
      [
        'getblockchaininfo',
        'getblockhash',
        'validateaddress',
        'decoderawtransaction',
        'gettxout',
        'getassetdata',
      ].includes(method),
    )
    const text = execFileSync(
      join(bin, 'evrmore-cli' + (process.platform === 'win32' ? '.exe' : '')),
      [...args, method, ...params.map(String)],
      { encoding: 'utf8', stdio: 'pipe', timeout: 20000 },
    ).trim()
    if (method === 'getblockhash') return text
    if (!text) return null
    return JSON.parse(text, (k, v, ctx) =>
      ['value', 'amount'].includes(k) && typeof v === 'number' ? ctx.source : v,
    )
  }
}
function addressScript(core, address, own = false) {
  assert(
    typeof address === 'string' && /^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(address),
    'Expected a standard address',
  )
  const a = core('validateaddress', address)
  assert(
    a?.isvalid && a.address === address && /^76a914[a-f0-9]{40}88ac$/.test(a.scriptPubKey),
    'Invalid wallet address',
  )
  if (own) assert(a.ismine === true, 'Address does not belong to this Core wallet')
  return a.scriptPubKey
}
function transfer(script, asset, n) {
  const name = Buffer.from(asset, 'ascii'),
    qty = Buffer.alloc(8)
  qty.writeBigUInt64LE(n)
  const data = Buffer.concat([Buffer.from('evrt'), Buffer.from([name.length]), name, qty])
  return (
    script +
    'c0' +
    (data.length > 75 ? '4c' : '') +
    Buffer.from([data.length]).toString('hex') +
    data.toString('hex') +
    '75'
  )
}
export function review(core, intent, hex) {
  const {
    network,
    action,
    owner,
    asset,
    quantity,
    price,
    recipient,
    outpoint,
    maxFee = '0.05',
  } = intent
  assert(
    /^[0-9a-f]{20,16398}$/.test(hex) && hex.length % 2 === 0,
    'Paste only unsigned hex or a single decode command',
  )
  const chain = core('getblockchaininfo')
  assert(
    chain.chain === network && ['test', 'main', 'regtest'].includes(network),
    'Wrong Core network',
  )
  if (network !== 'regtest') {
    assert(core('getblockhash', 0) === networks[network], 'Wrong genesis block')
    assert(
      chain.blocks > 0 &&
        Math.abs(chain.headers - chain.blocks) <= 2 &&
        Math.abs(Date.now() / 1000 - chain.mediantime) < 7200,
      'Core is not synced',
    )
  }
  assert(['sell', 'buy', 'send', 'reclaim'].includes(action), 'Unknown operation')
  const selling = action === 'sell',
    buying = action === 'buy',
    reclaiming = action === 'reclaim'
  const root = addressScript(core, owner, true),
    to = buying || action === 'send' ? addressScript(core, recipient) : root
  if (buying) assert(to !== root, 'Cannot buy your own offer')
  if (reclaiming || selling)
    assert(!recipient || recipient === owner, 'Payout must return to your own address')
  const tx = core('decoderawtransaction', hex)
  assert(
    tx.version === 2 && tx.locktime === 0 && tx.size === hex.length / 2 && tx.size === tx.vsize,
    'Unexpected transaction encoding, version or locktime',
  )
  assert(
    tx.vin.length >= 1 && tx.vin.length <= 17 && new Set(tx.vin.map(point)).size === tx.vin.length,
    'Unexpected or repeated input',
  )
  const isAsset = asset !== 'EVR',
    units = atomic(quantity)
  assert(units > 0n && (isAsset || action === 'send'), 'Invalid asset or quantity')
  if (isAsset) {
    assert(
      typeof asset === 'string' &&
        asset.length <= 64 &&
        /^[A-Z0-9_.]{3,30}(?:\/[A-Z0-9_.]+)*(?:#[A-Za-z0-9_.:@-]+)?$/.test(asset),
      'Unsupported asset',
    )
    assert(point(tx.vin[0]) === outpoint, 'Wrong asset outpoint')
    const m = core('getassetdata', asset)
    assert(
      m?.name === asset &&
        !m.toll_address &&
        (m.toll_amount === undefined ? String(m.version) !== '2' : m.toll_amount === 0),
      'Asset missing or requires tolls',
    )
    assert(
      Number.isInteger(m.units) &&
        m.units >= 0 &&
        m.units <= 8 &&
        units % 10n ** BigInt(8 - m.units) === 0n,
      'Invalid asset precision',
    )
  }
  let funds = 0n,
    lot = 0n
  for (const [i, x] of tx.vin.entries()) {
    assert(x.sequence === 4294967295 && !x.txinwitness, 'Unexpected input flags')
    if (buying && i === 0)
      assert(
        x.scriptSig.hex && x.scriptSig.asm.includes('[SINGLE|ANYONECANPAY]'),
        'Missing maker signature or wrong flags',
      )
    else assert(x.scriptSig?.hex === '', 'Unexpected existing signature')
    const u = core('gettxout', x.txid, x.vout, true)
    assert(u && u.confirmations >= (u.coinbase ? 101 : 1), 'Missing, spent or immature input')
    const p = u.scriptPubKey
    if (isAsset && i === 0) {
      assert(
        p.asset?.name === asset &&
          atomic(u.value) === 0n &&
          p.hex.startsWith((buying ? to : root) + 'c0'),
        'Wrong asset or owner',
      )
      lot = atomic(p.asset.amount)
      assert(
        action === 'send' ? lot >= units : lot === units,
        'Lot size differs from expected quantity',
      )
    } else {
      assert(
        p.hex === root && !p.asset && atomic(u.value) > 0n,
        'Unexpected funding address or type',
      )
      funds += atomic(u.value)
    }
  }
  const expected = []
  const add = (script, n) => expected.push([script, n])
  let payment = 0n
  if (selling || buying) {
    payment = atomic(price)
    assert(payment >= 1000n, 'Invalid payout')
    add(to, payment)
  }
  if (selling) {
    assert(tx.vin.length === 1 && funds === 0n, 'Maker must spend exactly one asset input')
  } else if (isAsset) {
    add(transfer(buying ? root : to, asset, units), 0n)
    if (lot > units) add(transfer(root, asset, lot - units), 0n)
  } else {
    payment = units
    add(to, units)
  }
  const actual = tx.vout.map((o) => [o.scriptPubKey.hex, atomic(o.value)])
  let fee = 0n
  if (!selling) {
    if (actual.length === expected.length + 1) {
      const at = buying ? 1 : 0,
        change = actual[at][1]
      assert(change >= 1000n, 'Invalid change')
      expected.splice(at, 0, [root, change])
    }
    fee = funds - actual.reduce((s, [, v]) => s + v, 0n)
    assert(
      fee > 0n && fee <= 5000000n && fee <= atomic(maxFee),
      'Fee exceeds your limit or inputs are insufficient',
    )
  }
  assert(
    actual.length === expected.length &&
      actual.every(([script, value], i) => script === expected[i][0] && value === expected[i][1]),
    'Unexpected payment, recipient, asset output or change',
  )
  return {
    network,
    action,
    owner,
    asset,
    quantity: format(units),
    recipient: recipient || owner,
    price: selling || buying ? format(payment) : undefined,
    fee: format(fee),
    inputs: tx.vin.map(point),
    command: 'signrawtransaction ' + hex + (selling ? ' null null "SINGLE|ANYONECANPAY"' : ''),
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert(process.argv.length === 3, 'Usage: node review.mjs intent.json < unsigned.txt')
    const intent = JSON.parse(readFileSync(process.argv[2], 'utf8'))
    const hex = readFileSync(0, 'utf8')
      .trim()
      .replace(/^decoderawtransaction /, '')
    const core = coreClient(intent.network, {
      bin: process.env.EVR_BIN,
      dir: process.env.EVR_DATADIR,
      wallet: process.env.EVR_WALLET,
      port: process.env.EVR_PORT,
    })
    const { command, ...terms } = review(core, intent, hex)
    console.log(terms)
    console.log(
      'Check the terms above. Only use this command in the same Core wallet if you agree.',
    )
    console.log(command)
  } catch (e) {
    console.error(
      e.code === 'ERR_ASSERTION'
        ? e.message
        : 'Cannot verify with Core. Check your node and inputs.',
    )
    process.exitCode = 1
  }
}
