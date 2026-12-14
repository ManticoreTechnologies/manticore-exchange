import {
  assetData,
  check,
  p2pkh,
  partial,
  ref,
  verifyParent,
  verifySale,
  txid,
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
const isId = (s: string) => /^[0-9a-f]{64}$/.test(s)
export const wrongNode = 'Could not reach the Evrmore node. Retry in a moment.'
// Preserve atomic units above Number.MAX_SAFE_INTEGER. Only these two numeric fields are normalized.
export function decodeJSON(s: string) {
  return JSON.parse(
    s.replace(/("(?:satoshis|amount)"\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])/g, '$1"$2"'),
  )
}
async function rpc<T>(net: Net, method: string, params: unknown[] = []): Promise<T> {
  const ac = new AbortController(),
    timer = setTimeout(() => ac.abort(), 16000)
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
    const text = await response.text()
    check(text.length < 4200000, 'This address has too many entries. Use Core for this operation.')
    const data = decodeJSON(text)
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
    clearTimeout(timer)
  }
}
export async function tip(net: Net) {
  const d = await rpc<Tip>(net, 'getblockchaininfo')
  check(
    d?.chain === net && isId(d.bestblockhash) && Number.isSafeInteger(d.blocks) && d.blocks > 0,
    'Wrong network or invalid chain tip.',
  )
  return d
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
    (d.toll_amount == null || Number(d.toll_amount) === 0) && !d.toll_address,
    'This asset needs toll support. Use a compatible Core wallet.',
  )
  return d
}
export async function balances(net: Net, address: string) {
  const dest = p2pkh(address, net)
  const result: Coin[] = []
  const all = await Promise.all(
    ['EVR', '*'].map((assetName) =>
      rpc<Utxo[]>(net, 'getaddressutxos', [{ addresses: [address], assetName }]),
    ),
  )
  const seen = new Set()
  for (const u of all.flat()) {
    check(
      u.address === address &&
        isId(u.txid) &&
        Number.isSafeInteger(u.outputIndex) &&
        u.outputIndex >= 0 &&
        Number.isInteger(u.height) &&
        u.script.startsWith(dest) &&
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
    if (seen.has(ref(c)) || c.value === 0n) continue
    if (c.asset === 'EVR') check(c.script === dest, 'Nonstandard EVR output.')
    else {
      const d = assetData(c.script)
      check(d.name === c.asset && d.value === c.value, 'Conflicting asset amounts.')
    }
    result.push(c)
    seen.add(ref(c))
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
    u && Number.isSafeInteger(u.confirmations) && u.confirmations >= (u.coinbase ? 101 : 1),
    'An input is spent, unconfirmed or missing. Refresh the wallet or request another offer.',
  )
  return u.scriptPubKey.hex
}
async function parent(net: Net, c: Coin) {
  const raw = await rpc<string>(net, 'getrawtransaction', [c.txid, false])
  check(typeof raw === 'string' && raw.length <= 2000000, 'Cannot verify the parent transaction.')
  verifyParent(c, raw, net)
}
export async function checkCoins(net: Net, coins: Coin[], rehash = true) {
  const info = await tip(net)
  check(
    Math.abs(Date.now() / 1000 - info.mediantime) < 7200,
    'The chain tip is stale or your clock is incorrect. Check Core before continuing.',
  )
  for (const c of coins) {
    const [script] = await Promise.all([
      lookup(net, c),
      rehash ? parent(net, c) : null,
      c.asset !== 'EVR' ? metadata(net, c.asset) : null,
    ])
    check(script === c.script, 'The node returned a different output.')
  }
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
  await parent(net, c)
  return sale
}
export async function broadcast(net: Net, raw: string, coins: Coin[]) {
  await checkCoins(net, coins, false)
  const id = await rpc<string>(net, 'sendrawtransaction', [raw])
  check(id === txid(raw), 'Unexpected transaction ID. Check your wallet before retrying.')
  return id
}
export async function status(net: Net, id: string) {
  check(isId(id))
  const v = await rpc<{ txid: string; confirmations?: number }>(net, 'getrawtransaction', [
    id,
    true,
  ])
  check(v?.txid === id, 'Transaction not found yet. Try again after the next block.')
  return v.confirmations || 0
}
