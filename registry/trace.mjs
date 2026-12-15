// Find candidate issuance transactions for broken index entries without saving addresses.
// Run with Node 24. Stop at ambiguous ownership transfers and verify any candidate in the block.
import { activity, assetOK, detail, holders, issuance, kind, transaction } from '../src/explorer.ts'
import assert from 'node:assert/strict'
const [net, ...names] = process.argv.slice(2)
assert(['main', 'test'].includes(net) && names.length && names.every(assetOK))
for (const name of names) {
  try {
    const signal = AbortSignal.timeout(180000)
    const d = await detail(net, name, signal)
    assert(['Root', 'Subasset'].includes(kind(name)) && d.blockhash === '0'.repeat(64))
    const owner = name + '!'
    let a = (await holders(net, owner, 0, signal)).rows[0]?.address
    const visited = new Set()
    let found = false
    for (let i = 0; i < 64 && a && !visited.has(a); i++) {
      visited.add(a)
      const rows = await activity(net, a, owner, signal)
      const first = rows.at(-1)
      if (!first) break
      const t = await transaction(net, first.id, signal)
      const out = t.outputs.find((v) => v.asset === owner && v.address === a)
      if (!out) break
      if (
        out.type === 'new asset' &&
        t.outputs.some((o) => o.asset === name && o.type === 'new asset')
      ) {
        assert(t.blockhash && t.height === first.height)
        const match = await issuance(
          net,
          { ...d, blockhash: t.blockhash, block_height: t.height },
          signal,
        )
        assert.equal(match?.id, first.id)
        console.log(
          JSON.stringify({ net, name, reported: d.block_height, height: t.height, id: first.id }),
        )
        found = true
        break
      }
      const prev = t.inputs.filter((x) => x.value === 0n && x.address)
      if (prev.length !== 1) break
      a = prev[0].address
    }
    if (!found) throw Error('No unambiguous path. Check an independent index.')
  } catch (e) {
    process.exitCode = 1
    console.error(name, e.message)
  }
}
