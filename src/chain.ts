export type Net = 'main' | 'test'
export type Tip = {
  chain: Net
  blocks: number
  headers: number
  bestblockhash: string
  difficulty: number
  mediantime: number
}
export const genesis = {
  main: '0000007b11d0481b2420a7c656ef76775d54ab5b29ee7ea250bc768535693b05',
  test: '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4',
}

export function verifyTip(net: Net, info: Tip, first: unknown, now = Date.now()) {
  if (!info || info.chain !== net || first !== genesis[net])
    throw Error('Network or genesis block mismatch.')
  if (
    !Number.isSafeInteger(info.blocks) ||
    info.blocks < 1 ||
    !Number.isSafeInteger(info.headers) ||
    info.headers < 1 ||
    !Number.isSafeInteger(info.mediantime) ||
    typeof info.bestblockhash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(info.bestblockhash)
  )
    throw Error('Invalid chain tip.')
  if (Math.abs(info.headers - info.blocks) > 2) throw Error('Node is still syncing.')
  if (Math.abs(now / 1000 - info.mediantime) >= 7200)
    throw Error('Stale chain tip or incorrect clock.')
  return info
}
