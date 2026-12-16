// These are the exact read shapes used by the Exchange. Validate at both ends
// of the relay. Never accept a user-supplied host, wallet path, headers or batch.
export const production = 'https://manticore-asset-exchange.pages.dev'
export const bridgeOrigin = 'http://127.0.0.1:39751'
export const maxBody = 4096
export const maxReply = 4199999
const id = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
const uint = (x, max = 2147483647) => Number.isSafeInteger(x) && x >= 0 && x <= max
const name = (x) => typeof x === 'string' && /^[a-zA-Z0-9_.@#$:/!~&()-]{1,64}$/.test(x)
const fields = (x, keys) =>
  x !== null &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  keys.length === Object.keys(x).length &&
  keys.every((k) => Object.hasOwn(x, k))
export function allowed(data, net) {
  if (
    !['test', 'main'].includes(net) ||
    !fields(data, ['method', 'params']) ||
    !Array.isArray(data.params)
  )
    return false
  const { method, params } = data
  const [a, b, c, d] = params,
    n = params.length
  const addresses = (asset = false, limit = 1) =>
    fields(a, asset ? ['addresses', 'assetName'] : ['addresses']) &&
    Array.isArray(a.addresses) &&
    a.addresses.length > 0 &&
    a.addresses.length <= limit &&
    a.addresses.every(
      (x) =>
        typeof x === 'string' &&
        /^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(x) &&
        (net === 'test' ? /^[mn2]/ : /^[Ee]/).test(x),
    )
  switch (method) {
    case 'getblockchaininfo':
      return n === 0
    case 'getblockhash':
      return n === 1 && uint(a)
    case 'getblock':
      return n === 2 && id(a) && (b === 1 || b === 2)
    case 'getrawtransaction':
      return n === 2 && id(a) && typeof b === 'boolean'
    case 'gettxout':
      return n === 3 && id(a) && uint(b) && c === true
    case 'getaddressutxos':
      return n === 1 && addresses(true) && (a.assetName === 'EVR' || a.assetName === '*')
    case 'getaddressmempool':
      return n === 2 && addresses(false, 2) && b === true
    case 'getaddresstxids':
    case 'getaddressbalance':
      return n === 2 && addresses() && b === true
    case 'getaddressdeltas':
      return n === 1 && addresses(true) && name(a.assetName)
    case 'listassets':
      return (
        (n === 2 && a === '*' && b === false) ||
        (n === 3 &&
          b === true &&
          ((name(a) && c === 1) ||
            (typeof a === 'string' &&
              a.endsWith('*') &&
              a.length >= 3 &&
              name(a.slice(0, -1)) &&
              c === 40)))
      )
    case 'listaddressesbyasset':
      return n === 4 && name(a) && b === false && uint(c, 1001) && c >= 1 && uint(d, 10000000)
    case 'getassetdata':
    case 'getverifierstring':
    case 'checkglobalrestriction':
    case 'listaddressesfortag':
      return n === 1 && name(a)
    default:
      return false
  }
}

export async function bounded(stream, limit) {
  if (!stream) throw Error('Missing body')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0,
    body = ''
  for await (const chunk of stream) {
    bytes += chunk.byteLength
    if (bytes > limit) throw Error('Body too large')
    body += decoder.decode(chunk, { stream: true })
  }
  return body + decoder.decode()
}

export function headers(origin) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
    ...(origin
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'POST',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
        }
      : {}),
  }
}
export const jsonType = (value) =>
  typeof value === 'string' && /^application\/json(?:;\s*charset=utf-8)?$/i.test(value)
