import { secp256k1 as secp } from '@noble/curves/secp256k1.js'
import { ripemd160 } from '@noble/hashes/legacy.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { concatBytes, bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { base58check, base64 } from '@scure/base'

export type Network = 'main' | 'test' | 'regtest'
export type Outpoint = { txid: string; index: number }
export type Coin = Outpoint & {
  address: string
  script: string
  value: bigint
  asset: string
  height: number
}
type Input = Outpoint & { sig: string; sequence: number }
type Output = { value: bigint; script: string }
export type Tx = { version: number; inputs: Input[]; outputs: Output[]; lock: number }
export type Sale = { coin: Coin; price: bigint; raw: string }
export type Plan = { coins: Coin[]; tx: Tx; fee: bigint }
export const COIN = 100000000n
const MAX = 21000000000n * COIN
const b58 = base58check(sha256)
const cat = concatBytes,
  hex = bytesToHex,
  bytes = hexToBytes,
  utf = utf8ToBytes
export const hash = (data: Uint8Array) => sha256(sha256(data))
const keyHash = (key: Uint8Array) => ripemd160(sha256(key))
export function check(ok: unknown, msg = 'Invalid or unsupported transaction.'): asserts ok {
  if (!ok) throw new Error(msg)
}
export function parseAmount(s: string, units = 8) {
  check(
    /^(0|[1-9]\d{0,10})(\.\d{1,8})?$/.test(s),
    'Enter a positive decimal amount with up to eight places.',
  )
  const [whole, frac = ''] = s.split('.')
  check(frac.length <= units, 'This asset allows ' + units + ' decimal places.')
  const n = BigInt(whole) * COIN + BigInt(frac.padEnd(8, '0'))
  check(n > 0n && n <= MAX, 'Amount is outside the permitted range.')
  return n
}
export function amount(n: bigint, commas = false) {
  const sign = n < 0n ? '-' : ''
  if (n < 0n) n = -n
  const w = (n / COIN).toString(),
    f = (n % COIN).toString().padStart(8, '0').replace(/0+$/, '')
  return sign + (commas ? w.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : w) + (f ? '.' + f : '')
}
export function addressFrom(key: Uint8Array, net: Network) {
  return b58.encode(cat(Uint8Array.of(net === 'main' ? 33 : 111), keyHash(key)))
}
export function p2pkh(address: string, net: Network) {
  try {
    check(address.length <= 35)
    const a = b58.decode(address)
    check(a.length === 21 && a[0] === (net === 'main' ? 33 : 111) && b58.encode(a) === address)
    return '76a914' + hex(a.slice(1)) + '88ac'
  } catch {
    throw new Error(
      'Use a valid ' +
        (net === 'main' ? 'mainnet E' : 'test network m or n') +
        ' address from Evrmore Core.',
    )
  }
}
function le(n: bigint | number, size = 4) {
  let k = BigInt(n)
  check(k >= 0n && k < 1n << BigInt(size * 8))
  const b = new Uint8Array(size)
  for (let i = 0; i < size; i++) {
    b[i] = Number(k & 255n)
    k >>= 8n
  }
  return b
}
function size(n: number) {
  return n < 253 ? le(n, 1) : n <= 65535 ? cat(le(253, 1), le(n, 2)) : cat(le(254, 1), le(n))
}
function vec(data: Uint8Array) {
  return cat(size(data.length), data)
}
export function messageHash(message: string) {
  return hash(cat(vec(utf('Evrmore Signed Message:\n')), vec(utf(message))))
}
export function challenge(address: string, net: Network, origin: string, now = Date.now()) {
  p2pkh(address, net)
  const expires = now + 300000
  const message = [
    'Manticore Asset Exchange',
    'Sign in only. No payment or trading authorization.',
    origin,
    net,
    address,
    hex(crypto.getRandomValues(new Uint8Array(24))),
    new Date(expires).toISOString(),
  ].join(' | ')
  return { address, net, origin, message, expires, used: false }
}
export function authenticate(
  c: ReturnType<typeof challenge>,
  signature: string,
  origin: string,
  net: Network,
  now = Date.now(),
) {
  check(
    !c.used && c.origin === origin && c.net === net && now < c.expires && now >= c.expires - 300000,
    'Challenge expired or already used. Request a new message.',
  )
  try {
    const s = base64.decode(signature.trim())
    check(s.length === 65 && s[0] >= 27 && s[0] <= 34)
    const raw = secp.recoverPublicKey(
      cat(Uint8Array.of((s[0] - 27) & 3), s.slice(1)),
      messageHash(c.message),
      { prehash: false },
    )
    check(addressFrom(secp.Point.fromBytes(raw).toBytes(s[0] >= 31), net) === c.address)
  } catch {
    throw new Error(
      'Signature does not match. Sign the exact message with this address in Evrmore Core.',
    )
  }
  c.used = true
  return c.address
}
class Reader {
  data: Uint8Array
  cursor = 0
  constructor(data: Uint8Array) {
    this.data = data
  }
  take(n: number) {
    check(n >= 0 && this.cursor + n <= this.data.length)
    const i = this.cursor
    this.cursor += n
    return this.data.subarray(i, this.cursor)
  }
  int(n = 4) {
    let v = 0n
    const buf = this.take(n)
    for (let i = n - 1; i >= 0; i--) v = (v << 8n) + BigInt(buf[i])
    return v
  }
  count(max = 100000) {
    const t = Number(this.int(1))
    check(t < 255)
    const n = t < 253 ? t : Number(this.int(t === 253 ? 2 : 4))
    check(n <= max && (t < 253 || n >= (t === 253 ? 253 : 65536)))
    return n
  }
  field() {
    return hex(this.take(this.count()))
  }
  end() {
    check(this.cursor === this.data.length)
  }
}
export function parseTx(raw: string): Tx {
  check(raw.length > 18 && raw.length <= 2000000 && /^[0-9a-fA-F]+$/.test(raw))
  const r = new Reader(bytes(raw)),
    version = Number(r.int())
  const inputs = Array.from({ length: r.count(15000) }, () => ({
    txid: hex(r.take(32).slice().reverse()),
    index: Number(r.int()),
    sig: r.field(),
    sequence: Number(r.int()),
  }))
  const outputs = Array.from({ length: r.count(50000) }, () => ({
    value: r.int(8),
    script: r.field(),
  }))
  const lock = Number(r.int())
  r.end()
  check(inputs.length && outputs.length)
  return { version, inputs, outputs, lock }
}
export function serialize(t: Tx) {
  return hex(
    cat(
      le(t.version),
      size(t.inputs.length),
      ...t.inputs.map((i) =>
        cat(bytes(i.txid).reverse(), le(i.index), vec(bytes(i.sig)), le(i.sequence)),
      ),
      size(t.outputs.length),
      ...t.outputs.map((o) => cat(le(o.value, 8), vec(bytes(o.script)))),
      le(t.lock),
    ),
  )
}
export const txid = (raw: string) => hex(hash(bytes(raw)).reverse())
export const ref = (c: Outpoint) => c.txid + ':' + c.index
export function tradable(name: string) {
  // Ordinary fungible assets, subassets and unique assets. No ownership or policy tokens.
  return (
    name !== 'EVR' &&
    name.length <= 64 &&
    /^[A-Z0-9_.]{3,30}(?:\/[A-Z0-9_.]+)*(?:#[A-Za-z0-9_.:@-]+)?$/.test(name)
  )
}
function transfer(dest: string, name: string, n: bigint) {
  check(tradable(name) && n > 0n && n <= MAX, 'Unsupported asset transfer.')
  const payload = cat(utf('evrt'), vec(utf(name)), le(n, 8))
  return dest + 'c0' + (payload.length > 75 ? '4c' : '') + hex(vec(payload)) + '75'
}
export function assetData(script: string) {
  check(/^76a914[0-9a-f]{40}88acc0.*75$/.test(script), 'Expected an Evrmore asset output.')
  const r = new Reader(bytes(script.slice(52, -2)))
  let len = Number(r.int(1))
  if (len === 76) len = Number(r.int(1))
  check(len <= 255)
  const a = new Reader(r.take(len))
  r.end()
  const op = hex(a.take(4))
  check(
    ['65767274', '65767271', '65767272', '6576726f'].includes(op),
    'Unsupported asset operation.',
  )
  const name = String.fromCharCode(...a.take(a.count(64)))
  const value = op === '6576726f' ? COIN : a.int(8)
  check(/^[\x21-\x7e]+$/.test(name) && value > 0n && value <= MAX)
  return { name, value }
}
// Integrity of payment inputs does not depend on values from the address index.
// Rehash the parent, inspect its exact output and check the live UTXO separately.
export function verifyParent(c: Coin, raw: string, net: Network) {
  check(txid(raw) === c.txid, 'The node supplied a different parent transaction.')
  const out = parseTx(raw).outputs[c.index]
  const destination = p2pkh(c.address, net)
  check(
    out && out.script === c.script && c.value > 0n && c.value <= MAX,
    'The input differs from the indexed output.',
  )
  if (c.asset === 'EVR')
    check(
      out.script === destination && out.value === c.value,
      'Incorrect EVR input amount or owner.',
    )
  else {
    const a = assetData(out.script)
    check(
      out.script.startsWith(destination) &&
        out.value === 0n &&
        a.name === c.asset &&
        a.value === c.value,
      'Asset name, owner or quantity mismatch.',
    )
  }
}
const input = (c: Coin): Input => ({ txid: c.txid, index: c.index, sig: '', sequence: 0xffffffff })
function validateSignature(t: Tx, i: number, c: Coin, mode: 1 | 131, net: Network) {
  check(ref(t.inputs[i]) === ref(c))
  const r = new Reader(bytes(t.inputs[i].sig))
  const sig = r.take(r.count(73)),
    pub = r.take(r.count(65))
  r.end()
  check(
    sig.length >= 9 && sig[sig.length - 1] === mode && (pub.length === 33 || pub.length === 65),
    'Unexpected signature flags.',
  )
  check(
    addressFrom(pub, net) === c.address && c.script.startsWith(p2pkh(c.address, net)),
    'Wrong signing key.',
  )
  // SINGLE|ANYONECANPAY is valid only for the maker at index zero with output zero.
  check(mode === 1 || (i === 0 && !!t.outputs[0]))
  const htx = {
    ...t,
    inputs:
      mode === 131
        ? [{ ...t.inputs[0], sig: c.script }]
        : t.inputs.map((v, j) => ({ ...v, sig: i === j ? c.script : '' })),
    outputs: mode === 131 ? [t.outputs[0]] : t.outputs,
  }
  const digest = hash(cat(bytes(serialize(htx)), le(mode)))
  check(
    secp.verify(sig.slice(0, -1), digest, pub, { prehash: false, format: 'der', lowS: true }),
    'The transaction signature is invalid.',
  )
}
export function createSale(c: Coin, price: bigint, net: Network): Plan {
  check(
    tradable(c.asset) && c.value > 0n && c.value <= MAX,
    'Select one transferable asset output.',
  )
  check(price >= 1000n && price <= MAX, 'Enter a total price of at least 0.00001 EVR.')
  return {
    coins: [c],
    fee: 0n,
    tx: {
      version: 2,
      lock: 0,
      inputs: [input(c)],
      outputs: [{ value: price, script: p2pkh(c.address, net) }],
    },
  }
}
export function partial(raw: string) {
  check(raw.length < 1200, 'Offer is too large.')
  const t = parseTx(raw)
  check(
    t.inputs.length === 1 && t.outputs.length === 1 && t.inputs[0].sig,
    'Only single-output signed sales are supported.',
  )
  return t
}
export function fromCore(s: string) {
  const v = s.trim()
  check(v.length < 25000, 'Response is too long.')
  const h = v.startsWith('{') ? JSON.parse(v).hex : v
  check(
    typeof h === 'string' && /^[0-9a-f]+$/i.test(h) && h.length < 16400,
    'Paste the signed hex or the complete Core signing result.',
  )
  return h.toLowerCase()
}
export function verifySigned(plan: Plan, raw: string, net: Network, maker = false) {
  const t = parseTx(raw),
    expected = plan.tx
  check(t.inputs.length === expected.inputs.length && plan.coins.length === t.inputs.length)
  const clean = { ...t, inputs: t.inputs.map((v, i) => ({ ...v, sig: expected.inputs[i].sig })) }
  check(
    serialize(clean) === serialize(expected),
    'Signed transaction changed the inputs, payment, change or lock time.',
  )
  t.inputs.forEach((v, i) => {
    const preset = expected.inputs[i].sig
    if (preset) check(preset === v.sig, 'The maker signature was changed.')
    validateSignature(t, i, plan.coins[i], maker || preset ? 131 : 1, net)
  })
  return txid(raw)
}
export function verifySale(c: Coin, raw: string, net: Network): Sale {
  const price = partial(raw).outputs[0].value
  verifySigned(createSale(c, price, net), raw, net, true)
  return { coin: c, price, raw }
}
export function spend(
  wallet: Coin[],
  owner: string,
  net: Network,
  request: { sale: Sale } | { to: string; value: bigint; asset?: Coin },
): Plan {
  const change = p2pkh(owner, net)
  const tx: Tx = { version: 2, inputs: [], outputs: [], lock: 0 }
  const coins: Coin[] = []
  let needed = 0n
  if ('sale' in request) {
    const s = verifySale(request.sale.coin, request.sale.raw, net)
    check(s.coin.address !== owner, 'This is your offer. Reclaim its output to cancel.')
    const offer = partial(s.raw)
    tx.inputs.push(...offer.inputs)
    tx.outputs.push(...offer.outputs)
    coins.push(s.coin)
    needed = s.price
    tx.outputs.push({ value: 0n, script: transfer(change, s.coin.asset, s.coin.value) })
  } else {
    const dest = p2pkh(request.to, net),
      { asset, value } = request
    check(value > 0n && value <= MAX)
    if (asset) {
      check(asset.address === owner && value <= asset.value, 'Amount exceeds this output.')
      coins.push(asset)
      tx.inputs.push(input(asset))
      tx.outputs.push({ value: 0n, script: transfer(dest, asset.asset, value) })
      if (value < asset.value)
        tx.outputs.push({ value: 0n, script: transfer(change, asset.asset, asset.value - value) })
    } else {
      check(value >= 1000n, 'Payment is below 0.00001 EVR.')
      needed = value
      tx.outputs.push({ value, script: dest })
    }
  }
  const candidates = wallet
    .filter((c) => c.asset === 'EVR' && c.address === owner && c.value > 0n)
    .sort((a, b) => (a.value > b.value ? -1 : a.value < b.value ? 1 : 0))
  let paid = 0n
  for (const coin of candidates.slice(0, 16)) {
    check(!coins.some((x) => ref(x) === ref(coin)), 'Duplicate input.')
    paid += coin.value
    coins.push(coin)
    tx.inputs.push(input(coin))
    // Bound worst-case uncompressed signatures, a change output and legacy relay fees.
    const maxBytes = serialize(tx).length / 2 + tx.inputs.filter((v) => !v.sig).length * 140 + 34
    const fee = BigInt(maxBytes) * 1050n
    if (paid < needed + fee) continue
    const leftover = paid - needed - fee
    const withChange = leftover >= 1000n
    if (withChange)
      tx.outputs.splice('sale' in request ? 1 : 0, 0, { value: leftover, script: change })
    const actual = withChange ? fee : fee + leftover
    check(actual <= 5000000n, 'Fee exceeds the 0.05 EVR limit.')
    return { tx, coins, fee: actual }
  }
  throw new Error(
    'Insufficient confirmed EVR at this address for payment and fees. Consolidate small inputs in Core if needed.',
  )
}
