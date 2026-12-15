import { base58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { amount, assetData, check, readParent } from './evr.ts'
import { query, type Net } from './network.ts'

const codec = base58check(sha256)
export function addressOK(net: Net, s: unknown): s is string {
  if (typeof s !== 'string' || s.length < 25 || s.length > 35) return false
  try {
    const bytes = codec.decode(s)
    return (
      bytes.length === 21 &&
      (net === 'main' ? [33, 92] : [111, 196]).includes(bytes[0]) &&
      codec.encode(bytes) === s
    )
  } catch {
    return false
  }
}
export const isHash = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
export const assetOK = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length >= 3 &&
  v.length <= 31 &&
  /^(?:[$#]?[A-Z0-9_.]+(?:\/#?[A-Z0-9_.]+)*(?:[#~][A-Za-z0-9_.:@&()$-]+)?)$/.test(v) &&
  /[A-Z0-9]/.test(v)
const heightOK = (id: string) => /^(?:0|[1-9]\d{0,8})$/.test(id)
export function kind(name: string) {
  if (name.startsWith('#')) return 'Qualifier'
  if (name.startsWith('$')) return 'Restricted'
  if (name.includes('#')) return 'Unique'
  if (name.includes('~')) return 'Channel'
  if (name.includes('/')) return 'Subasset'
  return 'Root'
}
export function parentOf(name: string) {
  if (name.startsWith('$')) return name.slice(1)
  const pos =
    kind(name) === 'Unique'
      ? name.indexOf('#')
      : kind(name) === 'Channel'
        ? name.indexOf('~')
        : name.lastIndexOf('/')
  return pos > 0 ? name.slice(0, pos) : ''
}
export function related(name: string, child: string) {
  return child === '$' + name || ['/', '#', '~'].some((mark) => child.startsWith(name + mark))
}
type Page = 'asset' | 'address' | 'tx' | 'block'
export const home = (net: Net) => '#explorer/' + net
export const link = (net: Net, page: Page, id: string | number, focus?: string) =>
  home(net) +
  '/' +
  page +
  '/' +
  encodeURIComponent(String(id)) +
  (focus ? '/' + encodeURIComponent(focus) : '')
export const assetLink = (net: Net, name: string) => link(net, 'asset', name.replace(/!$/, ''))
export const explorerNet = (hash: string) =>
  /^#explorer\/(main|test)(?:[/?]|$)/.exec(hash)?.[1] as Net | undefined
export function route(
  net: Net,
  hash: string,
): { page: Page | 'registry' | 'invalid'; id: string; focus?: string } {
  try {
    const [base, chain, page, id, focus, ...extra] = hash
      .split('?')[0]
      .split('/')
      .map(decodeURIComponent)
    if (hash.length <= 600 && base === '#explorer' && chain === net && !extra.length) {
      if (!page && !id) return { page: 'registry', id: '' }
      if (page === 'address' && addressOK(net, id) && (!focus || assetOK(focus.replace(/!$/, ''))))
        return { page, id, focus }
      if (focus === undefined && id) {
        if (page === 'asset' && assetOK(id)) return { page, id }
        if (page === 'tx' && isHash(id)) return { page, id }
        if (page === 'block' && (isHash(id) || heightOK(id))) return { page, id }
      }
    }
  } catch {}
  return { page: 'invalid', id: '' }
}
export function target(net: Net, text: string, names: Set<string>) {
  const q = text.trim()
  if (addressOK(net, text.trim())) return link(net, 'address', q)
  const block = q.replace(/^block:\s*/i, '').toLowerCase()
  if (isHash(block))
    return link(net, /^block:/i.test(q) || /^00000/.test(block) ? 'block' : 'tx', block)
  if (/^tx:/i.test(q) && isHash(q.slice(3).trim().toLowerCase()))
    return link(net, 'tx', q.slice(3).trim().toLowerCase())
  const name = q.replace(/!$/, '')
  if (names.has(name)) return assetLink(net, name)
  if (names.has(normalizeName(name))) return assetLink(net, normalizeName(name))
  if (heightOK(block)) return link(net, 'block', block)
  return ''
}
export function normalizeName(s: string) {
  const name = s.trim().replace(/!$/, '')
  const index = name.startsWith('#') ? -1 : name.search(/[#~]/)
  return index < 0 ? name.toUpperCase() : name.slice(0, index).toUpperCase() + name.slice(index)
}
// Keep fixed-point values as text, including a holder map whose keys are addresses.
export function decodeRead(s: string) {
  return JSON.parse(
    s.replace(
      /("(?:balance|received|valueSat|amount|satoshis|toll_amount|burned_total|currently_burned|reminted_total|[1-9A-HJ-NP-Za-km-z]{25,35})"\s*:\s*)(-?\d+(?:\.\d+)?(?:[Ee][+-]?\d+)?)(?=\s*[,}])/g,
      '$1"$2"',
    ),
  )
}
export function atomic(s: string) {
  check(typeof s === 'string' && s.length <= 40, 'Invalid quantity.')
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(s)
  check(m, 'Invalid quantity.')
  const shift = 8 + Number(m[3] || 0) - (m[2]?.length || 0)
  check(Math.abs(shift) <= 40, 'Unsupported precision.')
  const value = BigInt(m[1] + (m[2] || ''))
  const scale = 10n ** BigInt(Math.abs(shift))
  if (shift >= 0) return value * scale
  check(value % scale === 0n, 'Unsupported precision.')
  return value / scale
}
function sats(s: unknown) {
  check(typeof s === 'string' && /^-?\d{1,30}$/.test(s), 'Invalid atomic balance.')
  return BigInt(s)
}
export const fmt = (s: string) => amount(atomic(s), true)
export function percent(part: bigint, whole: bigint) {
  if (whole <= 0n) return '—'
  const p = (part * 10000n) / whole
  return part > 0n && p === 0n ? '<0.01%' : Number(p) / 100 + '%'
}
export const descending = (a: bigint, b: bigint) => (a === b ? 0 : a > b ? -1 : 1)

// Hints for anomalous zero-hash index records. A hint alone never establishes
// issuance. Look the block up by height, check the exact output and require the txid.
const origins = [
  {
    net: 'test',
    name: 'NEUBTRINO_DEFI',
    reported: 21921,
    height: 1077002,
    id: 'e8adcc1faf694880c070d926981a635a3abe7f214f7d7c237ae35eac7d8c8966',
  },
  {
    net: 'main',
    name: 'IMS',
    reported: 32660,
    height: 1308973,
    id: '83fb7bf8760034b5ecd317eb8bee2af75bac89957b3ef1251cce9706c833bf3c',
  },
  {
    net: 'main',
    name: 'RBHZ',
    reported: 32660,
    height: 14191,
    id: '4d0ab314b0811b1f1a8a7eb1c194db99b15f9b5f939345ce41a345f68c0decbb',
  },
  {
    net: 'main',
    name: 'SAT0RINET',
    reported: 22013,
    height: 891453,
    id: 'bd1d7649092e390def537ddd18dc3970bc973acb61f5a5dfcde5b6f086a1e9bb',
  },
  {
    net: 'main',
    name: 'EVRCASH/YELLOW',
    reported: 22013,
    height: 930130,
    id: 'ddcd99b2cdb550012b1dac3a9445019980547971d7457d655207c9239d661abd',
  },

  {
    net: 'main',
    name: 'SATORI',
    reported: 21933,
    height: 33177,
    id: 'df745a3ee1050a9557c3b449df87bdd8942980dff365f7f5a93bc10cb1080188',
  },
]
const hint = (net: Net, name: string, height: number) =>
  origins.find((v) => v.net === net && v.name === name && v.reported === height)
export function registryHeight(net: Net, name: string, height: number) {
  return hint(net, name, height)?.height ?? height
}

export type Row = {
  name: string
  type: string
  supply: bigint | null
  units: number
  height: number
  flags: number
}
export type Registry = { height: number; hash: string; rows: Row[]; names: Set<string> }
declare const __REGISTRIES__: Record<Net, string>
const cached: Partial<Record<Net, Registry>> = {}
export async function registry(net: Net, signal: AbortSignal): Promise<Registry> {
  if (cached[net]) return cached[net]
  const r = await fetch('/registry.' + net + '.json', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
    integrity: __REGISTRIES__[net],
    signal,
  })
  check(r.ok, 'Registry unavailable.')
  const data = await r.json()
  check(
    data.net === net && isHash(data.hash) && Number.isSafeInteger(data.height),
    'Invalid registry.',
  )
  const rows: Row[] = data.rows.map(
    ([name, raw, units, height, flags]: [string, string, number, number, number]) => ({
      name,
      type: kind(name),
      supply: atomic(raw),
      units,
      height: registryHeight(net, name, height),
      flags,
    }),
  )
  return (cached[net] = {
    rows,
    height: data.height,
    hash: data.hash,
    names: new Set(rows.map((a) => a.name)),
  })
}
export async function syncNames(net: Net, base: Registry, signal: AbortSignal) {
  const names = await query<string[]>(net, 'listassets', ['*', false], signal, decodeRead)
  check(Array.isArray(names) && names.length > 0 && names.every(assetOK), 'Incomplete asset list.')
  const next = new Set(names)
  check(
    next.size === names.length && base.rows.every((r) => next.has(r.name)),
    'Registry changed. Try again after the next block.',
  )
  const added = names
    .filter((n) => !base.names.has(n))
    .map((name) => ({ name, type: kind(name), supply: null, units: 0, height: 0, flags: 0 }))
  return (cached[net] = { ...base, names: next, rows: [...added, ...base.rows] })
}
export type Detail = {
  name: string
  amount: string
  units: number
  reissuable: number
  block_height: number
  blockhash: string
  ipfs_hash?: string
  permanent_ipfs_hash?: string
  toll_amount?: string
  toll_address?: string
  toll_address_mutability?: number
  toll_amount_mutability?: number
  remintable?: number
  burned_total?: string
  currently_burned?: string
  reminted_total?: string
}
export async function detail(net: Net, name: string, signal: AbortSignal) {
  check(assetOK(name), 'Invalid asset name.')
  const map = await query<Record<string, Detail>>(
    net,
    'listassets',
    [name, true, 1],
    signal,
    decodeRead,
  )
  const d = map?.[name]
  check(d?.name === name, 'No matching asset on this network.')
  check(
    Number.isSafeInteger(d.block_height) &&
      isHash(d.blockhash) &&
      Number.isInteger(d.units) &&
      d.units >= 0 &&
      d.units <= 8 &&
      [0, 1].includes(d.reissuable),
    'Invalid asset details.',
  )
  atomic(d.amount)
  for (const v of [d.ipfs_hash, d.permanent_ipfs_hash, d.toll_address])
    check(v === undefined || (typeof v === 'string' && v.length < 150), 'Invalid reference.')
  for (const v of [d.toll_amount, d.burned_total, d.currently_burned, d.reminted_total])
    if (v !== undefined) atomic(v)
  return d
}
export type Holder = { address: string; value: bigint }
export async function holders(net: Net, name: string, offset: number, signal: AbortSignal) {
  const count = name.endsWith('!') ? 1 : 1000
  const map = await query<Record<string, string>>(
    net,
    'listaddressesbyasset',
    [name, false, count + 1, offset],
    signal,
    decodeRead,
  )
  check(map && typeof map === 'object' && !Array.isArray(map), 'No holder index available.')
  const rows = Object.entries(map).map(([address, v]) => {
    check(addressOK(net, address), 'Unrecognized holder address.')
    return { address, value: atomic(v) }
  })
  return { more: rows.length > count, rows: rows.slice(0, count) }
}
export async function portfolio(net: Net, address: string, signal: AbortSignal) {
  check(addressOK(net, address))
  const rows = await query<{ assetName: string; balance: string; received: string }[]>(
    net,
    'getaddressbalance',
    [{ addresses: [address] }, true],
    signal,
    decodeRead,
  )
  check(Array.isArray(rows), 'No address index available.')
  return rows.map((r) => {
    check(
      typeof r.assetName === 'string' && assetOK(r.assetName.replace(/!$/, '')),
      'Invalid asset in address index.',
    )
    return { name: r.assetName, balance: sats(r.balance), received: sats(r.received) }
  })
}
export type Activity = { id: string; change?: bigint; height?: number }
export async function activity(
  net: Net,
  address: string,
  focus: string | undefined,
  signal: AbortSignal,
): Promise<Activity[]> {
  check(addressOK(net, address))
  if (!focus) {
    const ids = await query<string[]>(
      net,
      'getaddresstxids',
      [{ addresses: [address] }, true],
      signal,
      decodeRead,
    )
    check(Array.isArray(ids) && ids.every(isHash), 'Invalid transaction index.')
    return ids.reverse().map((id) => ({ id }))
  }
  const events = await query<
    { address: string; assetName: string; txid: string; satoshis: string; height: number }[]
  >(net, 'getaddressdeltas', [{ addresses: [address], assetName: focus }], signal, decodeRead)
  check(Array.isArray(events), 'No activity index available.')
  const totals = new Map<string, Activity>()
  for (const v of events) {
    check(
      v.address === address &&
        v.assetName === focus &&
        isHash(v.txid) &&
        Number.isSafeInteger(v.height),
      'Inconsistent address history.',
    )
    totals.set(v.txid, {
      id: v.txid,
      height: v.height,
      change: (totals.get(v.txid)?.change ?? 0n) + sats(v.satoshis),
    })
  }
  return [...totals.values()].reverse()
}
type Input = {
  txid?: string
  vout?: number
  coinbase?: string
  address?: string
  valueSat?: string
}
type Output = {
  n: number
  spentTxId?: string
  scriptPubKey: {
    hex: string
    type: string
    asset?: { name: string; amount?: string }
    addresses?: string[]
  }
}
type Transaction = {
  txid: string
  hex: string
  height?: number
  confirmations?: number
  blockhash?: string
  time?: number
  vin: Input[]
  vout: Output[]
}
type Block<T> = {
  hash: string
  height: number
  confirmations: number
  time: number
  previousblockhash?: string
  nextblockhash?: string
  size: number
  tx: T[]
  merkleroot: string
}
export async function issuance(net: Net, d: Detail, signal: AbortSignal) {
  const unresolved = d.blockhash === '0'.repeat(64)
  const correction = unresolved ? hint(net, d.name, d.block_height) : undefined
  const height = correction?.height ?? d.block_height
  const hash = unresolved
    ? await query<string>(net, 'getblockhash', [height], signal, decodeRead)
    : d.blockhash
  check(isHash(hash) && hash !== '0'.repeat(64), 'Missing issue block.')
  const b = await query<Block<Transaction>>(net, 'getblock', [hash, 2], signal, decodeRead)
  check(b?.hash === hash && b.height === height && Array.isArray(b.tx), 'Unknown issue block.')
  const tx = b.tx.find((t) =>
    t.vout.some(
      (v) => v.scriptPubKey.asset?.name === d.name && v.scriptPubKey.type === 'new_asset',
    ),
  )
  if (!tx) return null
  check(isHash(tx.txid) && (!correction || tx.txid === correction.id), 'Invalid issue transaction.')
  return { id: tx.txid, time: b.time, height: b.height }
}
export async function block(net: Net, id: string, signal: AbortSignal) {
  const hash = isHash(id)
    ? id
    : await query<string>(net, 'getblockhash', [Number(id)], signal, decodeRead)
  check(isHash(hash), 'Block not found.')
  const b = await query<Block<string>>(net, 'getblock', [hash, 1], signal, decodeRead)
  check(
    b?.hash === hash &&
      Number.isSafeInteger(b.height) &&
      (isHash(id) || b.height === Number(id)) &&
      isHash(b.merkleroot) &&
      Array.isArray(b.tx) &&
      b.tx.every(isHash),
    'Inconsistent block data.',
  )
  return b
}
function outputAddress(net: Net, script: string) {
  const payload = /^76a914([a-f0-9]{40})88ac(?:$|c0)/.exec(script)
  const redeem = /^a914([a-f0-9]{40})87(?:$|c0)/.exec(script)
  const hash = payload?.[1] ?? redeem?.[1]
  if (!hash) return
  const prefix = payload ? (net === 'main' ? 33 : 111) : net === 'main' ? 92 : 196
  return codec.encode(Uint8Array.of(prefix, ...hexToBytes(hash)))
}
export async function transaction(net: Net, id: string, signal: AbortSignal) {
  const t = await query<Transaction>(net, 'getrawtransaction', [id, true], signal, decodeRead)
  check(t?.txid === id && Array.isArray(t.vin) && Array.isArray(t.vout), 'Transaction unavailable.')
  const raw = readParent(id, t.hex)
  check(
    (t.height === undefined || Number.isSafeInteger(t.height)) &&
      (t.confirmations === undefined || Number.isSafeInteger(t.confirmations)),
    'Invalid transaction height.',
  )
  check(
    raw.inputs.length === t.vin.length && raw.outputs.length === t.vout.length,
    'Inconsistent transaction size.',
  )
  const inputs = raw.inputs.map((v, i) => {
    const info = t.vin[i]
    if (v.txid === '0'.repeat(64) && v.index === 0xffffffff) return { id: '', index: 0 }
    check(info.txid === v.txid && v.index === info.vout, 'Inconsistent transaction input.')
    return {
      id: v.txid,
      index: v.index,
      address: addressOK(net, info.address) ? info.address : undefined,
      value: info.valueSat === undefined ? undefined : sats(info.valueSat),
    }
  })
  const outputs = raw.outputs.map((v, i) => {
    const { n, scriptPubKey: s, spentTxId } = t.vout[i]
    check(
      i === n && v.script === s.hex && typeof s.type === 'string',
      'Inconsistent transaction output.',
    )
    const a = s.asset
    if (a)
      check(
        typeof a.name === 'string' && assetOK(a.name.replace(/!$/, '')),
        'Invalid output asset.',
      )
    let quantity = a?.amount === undefined ? undefined : atomic(a.amount)
    const address = outputAddress(net, v.script)
    if (address && s.addresses?.length)
      check(address === s.addresses[0], 'Output address does not match its script.')
    if (/^76a914[a-f0-9]{40}88acc0(?:4c)?[a-f0-9]{2}657672(?:74|71|6f)/.test(v.script)) {
      const decoded = assetData(v.script)
      check(
        a?.name === decoded.name && (quantity === undefined || decoded.value === quantity),
        'Asset does not match its output script.',
      )
      quantity = decoded.value
    }
    return {
      index: i,
      type: s.type.replaceAll('_', ' '),
      script: v.script,
      address: address ?? (addressOK(net, s.addresses?.[0]) ? s.addresses![0] : undefined),
      value: v.value,
      asset: a?.name,
      quantity,
      spent: isHash(spentTxId) ? spentTxId : undefined,
    }
  })
  const fee = inputs.every((v) => v.value !== undefined)
    ? inputs.reduce((sum, v) => sum + v.value!, 0n) - outputs.reduce((sum, v) => sum + v.value, 0n)
    : undefined
  return {
    hex: t.hex,
    blockhash: isHash(t.blockhash) ? t.blockhash : undefined,
    height: t.height,
    confirmations: t.confirmations,
    time: t.time,
    inputs,
    outputs,
    fee,
  }
}
export async function policy(net: Net, name: string, signal: AbortSignal) {
  const [expression, frozen] = await Promise.all([
    query<string>(net, 'getverifierstring', [name], signal, decodeRead),
    query<boolean>(net, 'checkglobalrestriction', [name], signal, decodeRead),
  ])
  check(
    typeof expression === 'string' && expression.length < 500 && typeof frozen === 'boolean',
    'Invalid policy response.',
  )
  return { expression, frozen }
}
export async function tagged(net: Net, name: string, signal: AbortSignal) {
  const list = await query<string[]>(net, 'listaddressesfortag', [name], signal, decodeRead)
  check(Array.isArray(list) && list.every((a) => addressOK(net, a)), 'Invalid tag index.')
  return list
}

export type Issue = NonNullable<Awaited<ReturnType<typeof issuance>>>
export type Trace = {
  id: string
  height?: number
  action: string
  total: bigint
  outputs: number
  spends: { id: string; index: number }[]
}
// Follow a bounded set of explicit spent-output pointers on demand. A different
// issuance branch can exist. Every link must spend the named predecessor.
export async function traceStep(
  net: Net,
  name: string,
  issue: Issue,
  seen: Trace[],
  signal: AbortSignal,
) {
  const visited = new Set(seen.map((r) => r.id))
  const source = seen
    .flatMap((row) => row.spends.map((spend) => ({ ...spend, parent: row.id })))
    .find((x) => !visited.has(x.id))
  if (seen.length && !source) return null
  const id = source?.id ?? issue.id
  const tx = await transaction(net, id, signal)
  if (source)
    check(
      tx.inputs.some((i) => i.id === source.parent && i.index === source.index),
      'The spend does not reference this output.',
    )
  const outputs = tx.outputs.filter((o) => o.asset === name)
  if (!source)
    check(
      tx.height === issue.height && outputs.some((o) => o.type === 'new asset'),
      'Issue transaction does not match the asset.',
    )
  const spends = outputs.flatMap((o) => (o.spent ? [{ id: o.spent, index: o.index }] : []))
  return {
    id,
    height: tx.height,
    action: !source
      ? 'Issued'
      : outputs.some((o) => o.type === 'reissue asset')
        ? 'Reissued'
        : outputs.length
          ? 'Transferred'
          : 'Spent',
    total: outputs.reduce((a, o) => a + (o.quantity ?? 0n), 0n),
    outputs: outputs.length,
    spends,
  }
}
