import {
  assetData,
  check,
  p2pkh,
  partial,
  ref,
  verifyParent,
  verifySale,
  verifySigned,
  parentId,
  type Plan,
  type Coin,
  type Network,
  type Outpoint,
  type Sale,
} from './evr.ts'
import { base58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'

export type Net = Exclude<Network, 'regtest'>
export const endpoint = {
  main: 'https://evr-rpc-mainnet.evrmorecoin.org/rpc',
  test: 'https://evr-rpc-testnet.evrmorecoin.org/rpc',
}
export type Tip = {
  chain: Net
  blocks: number
  headers: number
  bestblockhash: string
  difficulty: number
  mediantime: number
}
export type Asset = {
  name: string
  amount: string
  units: number
  reissuable: number
  block_height?: number
  ipfs_hash?: string
}
type Utxo = {
  address: string
  txid: string
  outputIndex: number
  script: string
  assetName: string
  satoshis: string
  height: number
}
type Unspent = { confirmations: number; coinbase: boolean; scriptPubKey: { hex: string } }
const isId = (s: string) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const genesis = {
  main: '0000007b11d0481b2420a7c656ef76775d54ab5b29ee7ea250bc768535693b05',
  test: '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4',
}
export const wrongNode = 'Could not reach the Evrmore node. Retry in a moment.'
// Preserve atomic units above Number.MAX_SAFE_INTEGER. Only these two numeric fields are normalized.
export function decodeJSON(s: string) {
  return JSON.parse(
    s.replace(/("(?:satoshis|amount)"\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])/g, '$1"$2"'),
  )
}
type ReadMethod =
  | 'listassets'
  | 'listaddressesbyasset'
  | 'getblock'
  | 'getblockhash'
  | 'getrawtransaction'
  | 'getaddressbalance'
  | 'getaddressdeltas'
  | 'getaddresstxids'
  | 'getverifierstring'
  | 'checkglobalrestriction'
  | 'listaddressesfortag'
export function query<T>(
  net: Net,
  method: ReadMethod,
  params: unknown[],
  signal: AbortSignal,
  decode: (s: string) => unknown,
) {
  return rpc<T>(net, method, params, signal, decode)
}
async function rpc<T>(
  net: Net,
  method: string,
  params: unknown[] = [],
  signal?: AbortSignal,
  decode?: (s: string) => unknown,
): Promise<T> {
  const ac = new AbortController(),
    timer = setTimeout(() => ac.abort(), signal ? 32000 : 16000)
  const stop = () => ac.abort()
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
  try {
    const response = await fetch(endpoint[net], {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params }),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: ac.signal,
    })
    check(response.ok && Number(response.headers.get('Content-Length') || 0) < 4200000, wrongNode)
    const stream = response.body?.getReader()
    check(stream, wrongNode)
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let text = '',
      received = 0
    for (;;) {
      const part = await stream.read()
      if (part.done) break
      received += part.value.byteLength
      if (received >= 4200000) {
        ac.abort()
        throw Error('This address has too many entries. Use Core for this operation.')
      }
      text += decoder.decode(part.value, { stream: true })
    }
    text += decoder.decode()
    const data = decode ? (decode(text) as { result: T; error?: unknown }) : decodeJSON(text)
    check(
      !data.error && 'result' in data,
      method === 'sendrawtransaction'
        ? 'Broadcast not confirmed. Check the transaction ID in Core before doing anything else.'
        : 'Evrmore did not return a usable response for ' + method + '.',
    )
    return data.result
  } catch (e) {
    if (e instanceof TypeError || e instanceof DOMException || e instanceof SyntaxError)
      throw Error(wrongNode)
    throw e
  } finally {
    signal?.removeEventListener('abort', stop)
    clearTimeout(timer)
  }
}
export async function tip(net: Net) {
  const d = await rpc<Tip>(net, 'getblockchaininfo')
  check(
    d?.chain === net &&
      isId(d.bestblockhash) &&
      Number.isSafeInteger(d.blocks) &&
      d.blocks > 0 &&
      Number.isSafeInteger(d.headers) &&
      d.headers >= 0 &&
      Number.isSafeInteger(d.mediantime),
    'Wrong network or invalid chain tip.',
  )
  return d
}
async function checkNetwork(net: Net) {
  const [info, first] = await Promise.all([tip(net), rpc<string>(net, 'getblockhash', [0])])
  check(first === genesis[net], 'Wrong network genesis block. Check the network in Core.')
  check(
    Math.abs(info.headers - info.blocks) <= 2 &&
      Math.abs(Date.now() / 1000 - info.mediantime) < 7200,
    'The chain tip is stale or your clock is incorrect. Check Core before continuing.',
  )
  return info
}
export async function search(net: Net, name: string) {
  check(
    /^[A-Z0-9_.]{2,30}(?:\/[A-Z0-9_.]*)*(?:#[a-zA-Z0-9_.:@-]*)?$/.test(name) && name.length <= 64,
    'Use at least two letters of an Evrmore asset name.',
  )
  const result = await rpc<Record<string, Asset>>(net, 'listassets', [name + '*', true, 40])
  return Object.values(result || {})
    .filter(
      (x) => x?.name?.startsWith(name) && typeof x.amount === 'string' && Number.isInteger(x.units),
    )
    .slice(0, 40)
}
export async function metadata(net: Net, name: string) {
  const d = await rpc<Asset & { toll_amount?: number; toll_address?: string }>(
    net,
    'getassetdata',
    [name],
  )
  check(
    d?.name === name && Number.isInteger(d.units) && d.units >= 0 && d.units <= 8,
    'This asset could not be confirmed on this network.',
  )
  check(
    (d.toll_amount === undefined &&
      d.toll_address === undefined &&
      !('version' in d && String(d.version) === '2')) ||
      (d.toll_amount === 0 && d.toll_address === ''),
    'This asset needs toll support. Use a compatible Core wallet.',
  )
  return d
}
async function pendingSpends(net: Net, addresses: string[]) {
  const pending = await rpc<{ prevtxid?: string; prevout?: number }[]>(net, 'getaddressmempool', [
    { addresses },
    true,
  ])
  check(Array.isArray(pending), wrongNode)
  const spent = new Set<string>()
  for (const row of pending) {
    if (row.prevtxid === undefined && row.prevout === undefined) continue
    check(
      typeof row.prevtxid === 'string' &&
        isId(row.prevtxid) &&
        Number.isSafeInteger(row.prevout) &&
        typeof row.prevout === 'number' &&
        row.prevout >= 0,
      wrongNode,
    )
    spent.add(row.prevtxid + ':' + row.prevout)
  }
  return spent
}
export async function balances(net: Net, address: string) {
  const dest = p2pkh(address, net)
  const result: Coin[] = []
  const [spent, ...all] = await Promise.all([
    pendingSpends(net, [address]),
    ...['EVR', '*'].map((assetName) =>
      rpc<Utxo[]>(net, 'getaddressutxos', [{ addresses: [address], assetName }]),
    ),
  ] as const)
  check(all.every(Array.isArray), wrongNode)
  const seen = new Map<string, Coin>()
  for (const u of all.flat()) {
    check(
      u.address === address &&
        isId(u.txid) &&
        Number.isSafeInteger(u.outputIndex) &&
        u.outputIndex >= 0 &&
        Number.isSafeInteger(u.height) &&
        u.height > 0 &&
        typeof u.script === 'string' &&
        u.script.length <= 1058 &&
        u.script.startsWith(dest) &&
        typeof u.satoshis === 'string' &&
        /^\d{1,19}$/.test(u.satoshis),
      'Invalid entry in node balance data.',
    )
    const c = {
      address,
      txid: u.txid,
      index: u.outputIndex,
      script: u.script,
      asset: u.assetName,
      value: BigInt(u.satoshis),
      height: u.height,
    }
    if (spent.has(ref(c)) || c.value === 0n) continue
    const prior = seen.get(ref(c))
    if (prior) {
      check(
        prior.value === c.value && prior.asset === c.asset && prior.script === c.script,
        'Conflicting address index entries.',
      )
      continue
    }
    if (c.asset === 'EVR') check(c.script === dest, 'Nonstandard EVR output.')
    else {
      const d = assetData(c.script)
      check(d.name === c.asset && d.value === c.value, 'Conflicting asset amounts.')
    }
    result.push(c)
    seen.set(ref(c), c)
  }
  return result
}
export async function history(net: Net, address: string) {
  p2pkh(address, net)
  const ids = await rpc<string[]>(net, 'getaddresstxids', [{ addresses: [address] }, true])
  return Array.from(new Set(ids.filter(isId)))
    .slice(-20)
    .reverse()
}
async function lookup(net: Net, point: Outpoint) {
  const u = await rpc<Unspent | null>(net, 'gettxout', [point.txid, point.index, true])
  check(
    u &&
      typeof u.coinbase === 'boolean' &&
      Number.isSafeInteger(u.confirmations) &&
      u.confirmations >= (u.coinbase ? 101 : 1),
    'An input is spent, unconfirmed or missing. Refresh the wallet or request another offer.',
  )
  return u.scriptPubKey.hex
}
async function parent(net: Net, c: Coin) {
  const raw = await rpc<string>(net, 'getrawtransaction', [c.txid, false])
  check(typeof raw === 'string' && raw.length <= 2000000, 'Cannot verify the parent transaction.')
  verifyParent(c, raw, net)
}
export async function checkCoins(net: Net, coins: Coin[]) {
  check(coins.length > 0 && coins.length <= 17 && new Set(coins.map(ref)).size === coins.length)
  for (const c of coins) {
    const [script] = await Promise.all([
      lookup(net, c),
      parent(net, c),
      c.asset !== 'EVR' ? metadata(net, c.asset) : null,
    ])
    check(script === c.script, 'The node returned a different output.')
  }
  // The proxy may cache gettxout until the next block. Check live mempool deltas last.
  const [, spent] = await Promise.all([
    checkNetwork(net),
    pendingSpends(net, [...new Set(coins.map((c) => c.address))]),
  ])
  check(
    !coins.some((c) => spent.has(ref(c))),
    'A pending transaction already spends this output. Check Core.',
  )
}
export async function inspect(net: Net, raw: string): Promise<Sale> {
  const p = partial(raw).inputs[0]
  const script = await lookup(net, p)
  const { name, value } = assetData(script)
  const address = base58check(sha256).encode(
    Uint8Array.of(net === 'main' ? 33 : 111, ...hexToBytes(script.slice(6, 46))),
  )
  const c = { address, script, txid: p.txid, index: p.index, asset: name, value, height: 0 }
  const sale = verifySale(c, raw, net)
  const [spent] = await Promise.all([
    pendingSpends(net, [address]),
    parent(net, c),
    metadata(net, name),
    checkNetwork(net),
  ])
  check(!spent.has(ref(c)), 'This offer has a pending spend. Check Core.')
  return sale
}
export class UncertainBroadcast extends Error {}
export async function broadcast(
  net: Net,
  raw: string,
  plan: Plan,
  owner: string,
  active: () => boolean,
) {
  const expected = verifySigned(plan, raw, net)
  check(plan.coins[plan.coins.length - 1].address === owner, 'The wallet has changed.')
  await checkCoins(net, plan.coins)
  check(active(), 'The review was closed. Nothing was submitted.')
  let id
  try {
    id = await rpc<string>(net, 'sendrawtransaction', [raw])
  } catch {
    throw new UncertainBroadcast(
      'The node did not confirm submission. The payment may have been sent. Check this ID in Core before doing anything else.',
    )
  }
  if (id !== expected)
    throw new UncertainBroadcast(
      'Unexpected transaction ID. Check this ID in Core before doing anything else.',
    )
  return id
}
export async function status(net: Net, id: string) {
  check(isId(id))
  const v = await rpc<{
    txid: string
    hex: string
    confirmations?: number
    height: number
    blockhash: string
  }>(net, 'getrawtransaction', [id, true])
  check(
    v?.txid === id && typeof v.hex === 'string' && parentId(v.hex) === id,
    'Transaction not found yet. Try again after the next block.',
  )
  const n = v.confirmations === undefined ? 0 : v.confirmations
  check(Number.isSafeInteger(n) && n >= 0, 'Unreliable transaction status. Check Core.')
  if (n > 0) {
    check(
      isId(v.blockhash) && Number.isSafeInteger(v.height) && v.height > 0,
      'Missing block information. Check Core.',
    )
    const [head, block] = await Promise.all([
      checkNetwork(net),
      rpc(net, 'getblockhash', [v.height]),
    ])
    check(
      block === v.blockhash && n <= head.blocks - v.height + 1,
      'Inconsistent chain state. Check Core.',
    )
  }
  return n
}
