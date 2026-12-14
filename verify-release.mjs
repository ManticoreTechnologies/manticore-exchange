import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const host = new URL(process.argv[2] || 'https://manticore-asset-exchange.pages.dev/')
assert(host.protocol === 'https:' && !host.password && !host.username)
for (const line of readFileSync('docs/SHA256SUMS', 'utf8').trim().split('\n')) {
  const [expected, file] = line.split(/\s+/)
  assert(/^[A-Za-z0-9.]+$/.test(file))
  const r = await fetch(new URL(file === 'index.html' ? '/' : '/' + file, host), {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(30000),
  })
  assert.equal(r.status, 200, file)
  assert.equal(
    createHash('sha256')
      .update(new Uint8Array(await r.arrayBuffer()))
      .digest('hex'),
    expected,
    file,
  )
  if (file === 'index.html') {
    assert(r.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"))
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(r.headers.get('x-frame-options'), 'DENY')
  }
  console.log('Verified', file)
}
