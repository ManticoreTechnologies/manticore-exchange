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
  type Outpoint,
  type Sale,
} from './evr.ts'
import { base58check } from '@scure/base'
import { sha256 } from '@noble/hashes/sha2.js'
import { hexToBytes } from '@noble/hashes/utils.js'

import { confirmChain, providers, request, type Read, type Reader } from './providers.ts'
import type { Net } from './chain.ts'
export type { Net, Tip } from './chain.ts'
export { decodeJSON, endpoint } from './providers.ts'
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
const wrongNode = 'Invalid or incomplete address index response.'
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
  return providers[net].run(({ read }) => read<T>(method, params, decode), signal)
}
export function tip(net: Net, signal?: AbortSignal) {
  return providers[net].run(async (node) => node.tip, signal)
}
export async function search(net: Net, name: string) {
  check(
    /^[A-Z0-9_.]{2,30}(?:\/[A-Z0-9_.]*)*(?:#[a-zA-Z0-9_.:@-]*)?$/.test(name) && name.length <= 64,
    'Use at least two letters of an Evrmore asset name.',
  )
  const result = await providers[net].run(({ read }) =>
    read<Record<string, Asset>>('listassets', [name + '*', true, 40]),
  )
  return Object.values(result || {})
    .filter(
      (x) => x?.name?.startsWith(name) && typeof x.amount === 'string' && Number.isInteger(x.units),
    )
    .slice(0, 40)
}
export function metadata(net: Net, name: string) {
  return providers[net].run(({ read }) => readAsset(read, name))
}
async function readAsset(read: Read, name: string) {
  const d = await read<Asset & { toll_amount?: number; toll_address?: string }>('getassetdata', [
    name,
  ])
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
async function pendingSpends(read: Read, addresses: string[]) {
  const pending = await read<{ prevtxid?: string; prevout?: number }[]>('getaddressmempool', [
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
export async function balances(net: Net, address: string, signal?: AbortSignal) {
  return (await walletSnapshot(net, address, signal)).coins
}
export async function walletSnapshot(net: Net, address: string, signal?: AbortSignal) {
  const dest = p2pkh(address, net)
  return providers[net].run(async ({ read, tip, provider }) => {
    const result: Coin[] = []
    const [spent, ...all] = await Promise.all([
      pendingSpends(read, [address]),
      ...['EVR', '*'].map((assetName) =>
        read<Utxo[]>('getaddressutxos', [{ addresses: [address], assetName }]),
      ),
    ] as const)
    check(all.every(Array.isArray), wrongNode)
    const seen = new Map<string, Coin>()
    for (const u of all.flat()) {
      check(
        u &&
          u.address === address &&
          isId(u.txid) &&
          Number.isSafeInteger(u.outputIndex) &&
          u.outputIndex >= 0 &&
          Number.isSafeInteger(u.height) &&
          u.height > 0 &&
          u.height <= tip.blocks + 1 &&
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
    return { coins: result, provider, height: tip.blocks }
  }, signal)
}
export async function history(net: Net, address: string) {
  p2pkh(address, net)
  const ids = await providers[net].run(({ read }) =>
    read<string[]>('getaddresstxids', [{ addresses: [address] }, true]),
  )
  return Array.from(new Set(ids.filter(isId)))
    .slice(-20)
    .reverse()
}
async function lookup(read: Read, point: Outpoint) {
  const u = await read<Unspent | null>('gettxout', [point.txid, point.index, true])
  check(
    u &&
      typeof u.coinbase === 'boolean' &&
      Number.isSafeInteger(u.confirmations) &&
      u.confirmations >= (u.coinbase ? 101 : 1),
    'An input is spent, unconfirmed or missing. Refresh the wallet or request another offer.',
  )
  return u.scriptPubKey.hex
}
async function parent(read: Read, net: Net, c: Coin) {
  const raw = await read<string>('getrawtransaction', [c.txid, false])
  check(typeof raw === 'string' && raw.length <= 2000000, 'Cannot verify the parent transaction.')
  verifyParent(c, raw, net)
}
export async function checkCoins(net: Net, coins: Coin[]) {
  return providers[net].run(async (node) => {
    await verifyInputs(node, net, coins)
    return node.provider
  })
}
async function verifyInputs({ read, tip }: Reader, net: Net, coins: Coin[]) {
  check(coins.length > 0 && coins.length <= 17 && new Set(coins.map(ref)).size === coins.length)
  for (const c of coins) {
    const [script] = await Promise.all([
      lookup(read, c),
      parent(read, net, c),
      c.asset !== 'EVR' ? readAsset(read, c.asset) : null,
    ])
    check(script === c.script, 'The node returned a different output.')
  }
  // The proxy may cache gettxout until the next block. Check live mempool deltas last.
  const [, spent] = await Promise.all([
    confirmChain(net, read, tip),
    pendingSpends(read, [...new Set(coins.map((c) => c.address))]),
  ])
  check(
    !coins.some((c) => spent.has(ref(c))),
    'A pending transaction already spends this output. Check Core.',
  )
}
export async function inspect(net: Net, raw: string): Promise<Sale> {
  const p = partial(raw).inputs[0]
  return providers[net].run(async ({ read, tip }) => {
    const script = await lookup(read, p)
    const { name, value } = assetData(script)
    const address = base58check(sha256).encode(
      Uint8Array.of(net === 'main' ? 33 : 111, ...hexToBytes(script.slice(6, 46))),
    )
    const c = { address, script, txid: p.txid, index: p.index, asset: name, value, height: 0 }
    const sale = verifySale(c, raw, net)
    const [spent] = await Promise.all([
      pendingSpends(read, [address]),
      parent(read, net, c),
      readAsset(read, name),
      confirmChain(net, read, tip),
    ])
    check(!spent.has(ref(c)), 'This offer has a pending spend. Check Core.')
    return sale
  })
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
  const canSubmit = () => !providers[net].local && providers[net].active !== 'index'
  check(canSubmit(), 'This provider is read-only. Submit the transaction in Core.')
  // The public broadcast service must pass every check itself. Never retry a POST
  // of signed bytes or switch to the read-only bridge.
  const read: Read = (method, params, decode) =>
    request(net, 'public', method, params, undefined, decode)
  const head = await confirmChain(net, read, providers[net].last)
  await verifyInputs({ read, tip: head, provider: 'public' }, net, plan.coins)
  check(
    active() && canSubmit(),
    'The review was closed or the provider changed. Nothing was submitted.',
  )
  let id
  try {
    id = await request<string>(net, 'public', 'sendrawtransaction', [raw])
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
  return providers[net].run(async ({ read, tip }) => {
    const v = await read<{
      txid: string
      hex: string
      confirmations?: number
      height: number
      blockhash: string
    }>('getrawtransaction', [id, true])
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
        confirmChain(net, read, tip),
        read('getblockhash', [v.height]),
      ])
      check(
        block === v.blockhash && n <= head.blocks - v.height + 1,
        'Inconsistent chain state. Check Core.',
      )
    }
    return n
  })
}
