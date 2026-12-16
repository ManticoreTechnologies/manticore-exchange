import { verifyTip, type Net, type Tip } from './chain.ts'

export const endpoint = {
  main: 'https://evr-rpc-mainnet.evrmorecoin.org/rpc',
  test: 'https://evr-rpc-testnet.evrmorecoin.org/rpc',
}
export const indexOrigin = 'https://mae-index.manticoreassetengine.workers.dev'
const loopback = 'http://127.0.0.1:39751'
export const providerNames = { public: 'Evrmore', index: 'Manticore', local: 'Local Core' }
export type Provider = keyof typeof providerNames
type Failure = 'timeout' | 'http' | 'transport' | 'invalid' | 'chain' | 'rpc' | 'size'
export class RpcError extends Error {
  kind: Failure
  retry: boolean
  constructor(kind: Failure, message: string, retry = true) {
    super(message)
    this.kind = kind
    this.retry = retry
  }
}
type ReadMethod =
  | 'getblockchaininfo'
  | 'getblockhash'
  | 'gettxout'
  | 'getrawtransaction'
  | 'getaddressutxos'
  | 'getaddressmempool'
  | 'getaddresstxids'
  | 'getaddressdeltas'
  | 'getaddressbalance'
  | 'getassetdata'
  | 'listassets'
  | 'listaddressesbyasset'
  | 'getblock'
  | 'getverifierstring'
  | 'checkglobalrestriction'
  | 'listaddressesfortag'
export type Read = <T>(
  method: ReadMethod,
  params?: unknown[],
  decode?: (s: string) => unknown,
) => Promise<T>
export type Reader = { read: Read; tip: Tip; provider: Provider }
export type Health = {
  id: Provider
  state: 'idle' | 'checking' | 'ready' | 'failed'
  height?: number
  latency?: number
  error?: string
  at?: number
}
// Preserve atomic-unit precision before converting the JSON envelope to JS.
export function decodeJSON(s: string) {
  return JSON.parse(
    s.replace(/("(?:satoshis|amount)"\s*:\s*)(-?\d+(?:\.\d+)?)(?=\s*[,}])/g, '$1"$2"'),
  )
}
const cancelled = () => new DOMException('Request cancelled.', 'AbortError')

function url(net: Net, id: Provider) {
  if (id === 'public') return endpoint[net]
  return (id === 'index' ? indexOrigin : loopback) + '/rpc/' + net
}

export async function request<T>(
  net: Net,
  id: Provider,
  method: ReadMethod | 'sendrawtransaction',
  params: unknown[] = [],
  signal?: AbortSignal,
  decode: (text: string) => unknown = decodeJSON,
  timeout = method === 'getblockchaininfo' || method === 'getblockhash'
    ? id === 'index'
      ? 8000
      : 4500
    : 16000,
): Promise<T> {
  if (id === 'index' && net !== 'test') throw Error('Manticore serves Testnet only.')
  if (method === 'sendrawtransaction' && id !== 'public')
    throw Error('Read-only provider. Broadcast in Core.')
  if (signal?.aborted) throw cancelled()
  const ac = new AbortController()
  const abort = () => ac.abort()
  signal?.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, timeout)
  const label = providerNames[id] + ' · ' + method
  const invalid = () => new RpcError('invalid', label + ' returned an invalid RPC response.')
  try {
    const response = await fetch(url(net, id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, params }),
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      signal: ac.signal,
    })
    if (!response.ok) {
      ac.abort()
      const hint =
        response.status === 429
          ? ' Rate limit reached.'
          : response.status === 503 && id !== 'public'
            ? ' Indexed Core is unavailable or syncing.'
            : response.status >= 500
              ? ' Service unavailable.'
              : ''
      throw new RpcError('http', label + ' returned HTTP ' + response.status + '.' + hint)
    }
    const limit = 4200000
    const tooLarge = () =>
      new RpcError('size', label + ' exceeded the response limit. Use Core for this lookup.', false)
    if (Number(response.headers.get('Content-Length')) >= limit) {
      ac.abort()
      throw tooLarge()
    }
    const stream = response.body?.getReader()
    if (!stream) throw invalid()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let text = '',
      received = 0
    for (;;) {
      const part = await stream.read()
      if (part.done) break
      received += part.value.byteLength
      if (received >= limit) {
        ac.abort()
        throw tooLarge()
      }
      try {
        text += decoder.decode(part.value, { stream: true })
      } catch {
        throw invalid()
      }
    }
    let data
    try {
      data = decode(text + decoder.decode()) as {
        result: T
        error?: { code?: number; message?: string }
      }
    } catch {
      throw invalid()
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid()
    if (data.error != null) {
      const code = data.error.code
      if (typeof code !== 'number' || !Number.isSafeInteger(code)) throw invalid()
      const index =
        typeof data.error.message === 'string' &&
        /(?:address|asset|tx)index|index (?:disabled|not enabled)/i.test(data.error.message)
      // Do not reflect untrusted node messages or switch providers on a negative lookup.
      throw new RpcError(
        'rpc',
        label +
          ' returned RPC error ' +
          code +
          '.' +
          (index
            ? ' Enable the required Core indexes.'
            : code === -28
              ? ' Node is warming up.'
              : ''),
        index || code === -28 || code === -32601 || code === -32603,
      )
    }
    if (
      !Object.prototype.hasOwnProperty.call(data, 'result') ||
      (data.result === null && method !== 'gettxout')
    )
      throw invalid()
    if (
      [
        'getaddressutxos',
        'getaddressmempool',
        'getaddressdeltas',
        'getaddresstxids',
        'getaddressbalance',
        'listaddressesfortag',
      ].includes(method) &&
      !Array.isArray(data.result)
    )
      throw invalid()
    return data.result
  } catch (e) {
    if (signal?.aborted) throw cancelled()
    if (e instanceof RpcError) throw e
    if (ac.signal.aborted)
      throw new RpcError('timeout', label + ' timed out after ' + timeout / 1000 + ' s.')
    if (!(e instanceof TypeError || e instanceof DOMException)) throw e
    throw new RpcError(
      'transport',
      label +
        (id === 'local'
          ? ' could not connect. Start the local bridge and allow local network access.'
          : ' could not connect. Check your network or browser permissions.'),
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export async function confirmChain(net: Net, read: Read, prior?: Tip) {
  const [info, first] = await Promise.all([
    read<Tip>('getblockchaininfo'),
    read<string>('getblockhash', [0]),
  ])
  try {
    verifyTip(net, info, first)
  } catch (e) {
    throw new RpcError('chain', e instanceof Error ? e.message : 'Invalid chain.')
  }
  if ((await read<string>('getblockhash', [info.blocks])) !== info.bestblockhash)
    throw new RpcError('chain', 'Best block hash does not match the reported height.')
  if (prior && Date.now() / 1000 - prior.mediantime < 7200) {
    if (info.blocks < prior.blocks)
      throw new RpcError('chain', 'Provider is behind the last verified block.')
    const common =
      info.blocks === prior.blocks
        ? info.bestblockhash
        : await read<string>('getblockhash', [prior.blocks])
    if (common !== prior.bestblockhash)
      throw new RpcError('chain', 'Providers disagree on the chain. Check Core before continuing.')
  }
  return info
}

// Keep each operation on one node. Only connection, protocol and chain validation
// failures can restart it. No signed bytes or transaction decisions enter this loop.
export class ProviderPool {
  net: Net
  local = false
  active?: Provider
  last?: Tip
  private records = new Map<Provider, Health>()
  private listeners = new Set<() => void>()
  private session = new AbortController()
  constructor(net: Net) {
    this.net = net
  }
  get ids(): Provider[] {
    if (this.local) return ['local']
    return this.net === 'test' ? ['public', 'index'] : ['public']
  }
  get health(): Health[] {
    return this.ids.map((id) => this.records.get(id) ?? { id, state: 'idle' })
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }
  private emit() {
    this.listeners.forEach((fn) => fn())
  }
  configure(local: boolean) {
    this.session.abort()
    this.session = new AbortController()
    this.local = local
    this.active = undefined
    this.last = undefined
    this.records.clear()
    this.emit()
  }
  private async attempt<T>(
    id: Provider,
    job: (node: Reader) => Promise<T>,
    signal?: AbortSignal,
    probe = false,
  ) {
    const session = this.session.signal
    const controller = new AbortController()
    const stop = () => controller.abort()
    if (session.aborted || signal?.aborted) throw cancelled()
    session.addEventListener('abort', stop, { once: true })
    signal?.addEventListener('abort', stop, { once: true })
    const read: Read = (method, params, decode) =>
      request(this.net, id, method, params, controller.signal, decode)
    const start = Date.now()
    const old = this.records.get(id)
    let verified: Health | undefined
    if (!old || probe || old.state === 'failed') {
      this.records.set(id, { id, state: 'checking' })
      this.emit()
    }
    try {
      const tip = await confirmChain(this.net, read, id !== this.active ? this.last : undefined)
      if (controller.signal.aborted) throw cancelled()
      const at = Date.now()
      verified = { id, state: 'ready', height: tip.blocks, latency: at - start, at }
      const result = await job({ read, tip, provider: id })
      if (controller.signal.aborted) throw cancelled()
      if (!probe && (!this.last || tip.blocks >= this.last.blocks || !this.active)) {
        this.active = id
        this.last = tip
      }
      if ((this.records.get(id)?.at ?? 0) <= at) {
        this.records.set(id, verified)
        this.emit()
      }
      return result
    } catch (e) {
      if (controller.signal.aborted) {
        if (!session.aborted && this.records.get(id)?.state === 'checking') {
          if (old && old.state !== 'checking') this.records.set(id, old)
          else this.records.delete(id)
          this.emit()
        }
        throw cancelled()
      }
      // A node that cannot answer the chain handshake is unusable, even
      // if it reported a terminal RPC error. A negative lookup after a
      // successful handshake must never be tried on a different node.
      if (e instanceof RpcError && (e.retry || !verified)) {
        const detail = e.kind === 'chain' ? providerNames[id] + ' · ' + e.message : e.message
        this.records.set(id, { id, state: 'failed', error: detail, at: Date.now() })
        if (this.active === id) this.active = undefined
        this.emit()
        throw new RpcError(e.kind, detail)
      }
      if (verified && this.records.get(id)?.state === 'checking') {
        this.records.set(id, verified)
        this.emit()
      }
      throw e
    } finally {
      controller.abort()
      signal?.removeEventListener('abort', stop)
      session.removeEventListener('abort', stop)
    }
  }
  async run<T>(job: (node: Reader) => Promise<T>, signal?: AbortSignal) {
    const session = this.session.signal
    const failures: RpcError[] = []
    const score = (id: Provider) => {
      const status = this.records.get(id)
      if (status?.state === 'failed' && Date.now() - status.at! < 30000) return 2
      return id === this.active ? 0 : 1
    }
    for (const id of this.ids.sort((a, b) => score(a) - score(b))) {
      if (session.aborted || signal?.aborted) throw cancelled()
      try {
        return await this.attempt(id, job, signal)
      } catch (e) {
        if (!(e instanceof RpcError) || !e.retry) throw e
        failures.push(e)
      }
    }
    throw new RpcError(
      failures[0].kind,
      failures.map((e) => e.message).join(' ') + (this.local ? '' : ' Retry or choose Local Core.'),
    )
  }
  async probe(signal?: AbortSignal) {
    await Promise.allSettled(
      this.ids.map((id) => this.attempt(id, async (node) => node.tip, signal, true)),
    )
  }
}
export const providers = { main: new ProviderPool('main'), test: new ProviderPool('test') }
