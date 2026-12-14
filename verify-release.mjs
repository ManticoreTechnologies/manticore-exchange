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
    const policy = r.headers.get('content-security-policy') || ''
    assert(policy.includes("frame-ancestors 'none'"))
    const scriptHash = createHash('sha384').update(readFileSync('dist/app.js')).digest('base64')
    assert(policy.split(';').some((p) => p.trim() === "script-src 'sha384-" + scriptHash + "'"))
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(r.headers.get('cross-origin-opener-policy'), 'same-origin')
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'same-origin')
    assert.equal(r.headers.get('set-cookie'), null)
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(r.headers.get('x-frame-options'), 'DENY')
  }
  console.log('Verified', file)
}
