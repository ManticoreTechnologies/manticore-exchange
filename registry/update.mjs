// Release-time refresh only. No balances, holder addresses, personal queries or offers.
import { brotliCompressSync, constants } from 'node:zlib'
import { writeFileSync, renameSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const genesis = {
  main: '0000007b11d0481b2420a7c656ef76775d54ab5b29ee7ea250bc768535693b05',
  test: '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4',
}
async function update(net) {
  assert(Object.hasOwn(genesis, net))
  async function read(method, params = []) {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await fetch('https://evr-rpc-' + net + 'net.evrmorecoin.org/rpc', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ method, params }),
          signal: AbortSignal.timeout(60000),
          redirect: 'error',
        })
        assert(response.ok)
        const raw = await response.text()
        const data = JSON.parse(raw, (k, v, ctx) =>
          k === 'amount' && typeof v === 'number' ? ctx.source : v,
        )
        assert(!data.error && data.result != null)
        return data.result
      } catch (e) {
        if (attempt === 3) throw e
        await delay(2000 * (attempt + 1))
      }
    }
  }
  assert.equal(await read('getblockhash', [0]), genesis[net])
  const { chain, blocks, bestblockhash } = await read('getblockchaininfo')
  assert.equal(chain, net)
  const size = net === 'main' ? 4500 : 3000
  const rows = new Map()
  function add(data) {
    for (const [name, a] of Object.entries(data)) {
      assert(name === a.name && /^[\x21-\x7e]{1,64}$/.test(name))
      if (a.blockhash === '0'.repeat(64))
        console.warn('Verify missing issuance hash', net, name, a.block_height)
      assert(
        typeof a.amount === 'string' &&
          a.amount.length < 40 &&
          Number.isInteger(a.units) &&
          a.units >= 0 &&
          a.units <= 8,
      )
      assert(Number.isInteger(a.block_height) && a.block_height >= 0)
      const flags =
        (a.reissuable ? 1 : 0) |
        (a.has_ipfs || a.permanent_ipfs_hash ? 2 : 0) |
        (a.toll_address || a.toll_amount ? 4 : 0)
      rows.set(name, [name, a.amount, a.units, a.block_height, flags])
    }
  }
  for (let start = 0; start < 250000; start += size) {
    const data = await read('listassets', ['*', true, size, start])
    add(data)
    console.log(net, 'read', rows.size)
    if (Object.keys(data).length < size) break
    await delay(350)
  }
  const names = await read('listassets', ['*', false])
  assert(Array.isArray(names) && names.length > 0 && new Set(names).size === names.length)
  const missing = names.filter((n) => !rows.has(n))
  assert(missing.length <= 50, 'Index changed during paging. Refresh again.')
  for (const name of missing) add(await read('listassets', [name, true, 1]))
  assert(names.every((n) => rows.has(n)))
  assert.equal(await read('getblockhash', [blocks]), bestblockhash)
  const index = { net, height: blocks, hash: bestblockhash, rows: names.map((n) => rows.get(n)) }
  const bytes = brotliCompressSync(Buffer.from(JSON.stringify(index)), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 8 },
  })
  const path = new URL(net + '.json.br', import.meta.url)
  const tmp = new URL(net + '.tmp', import.meta.url)
  writeFileSync(tmp, bytes)
  renameSync(tmp, path)
  console.log(net, blocks, names.length, bytes.length)
}
for (const net of process.argv.length > 2 ? process.argv.slice(2) : ['main', 'test'])
  await update(net)
