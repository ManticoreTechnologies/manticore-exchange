// Explicit operator action for the standalone Testnet service. No build secrets.
// The static Pages deploy is separate. Run from a reviewed checkout on the host.
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const account = process.env.CLOUDFLARE_ACCOUNT_ID
assert(/^[a-f0-9]{32}$/.test(account), 'Set CLOUDFLARE_ACCOUNT_ID.')
const subdomain = 'manticoreassetengine'
const name = 'mae-index'
const secret = readFileSync(process.env.MAE_CONNECTOR_FILE, 'utf8').trim()
assert(/^[a-f0-9]{64}$/.test(secret), 'Invalid connector secret.')
const token =
  process.env.CLOUDFLARE_API_TOKEN ||
  JSON.parse(
    execFileSync('wrangler', ['auth', 'token', '--json'], {
      shell: process.platform === 'win32',
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }),
  ).token
assert(token)
async function api(route, method = 'GET', body) {
  const response = await fetch(
    'https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/' + route,
    {
      method,
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}),
      },
      body,
      signal: AbortSignal.timeout(40000),
    },
  )
  const json = await response.json()
  if (!response.ok || !json.success)
    throw Error(
      'Cloudflare HTTP ' +
        response.status +
        ' ' +
        JSON.stringify(
          json.errors?.map((e) => [
            e.code,
            String(e.message).replaceAll(secret, '[redacted]').slice(0, 400),
          ]),
        ),
    )
  return json.result
}
assert.equal((await api('subdomain')).subdomain, subdomain)
const old = (await api('scripts')).find((s) => s.id === name)
if (old)
  assert.equal(
    old.migration_tag,
    'mae-index-v1',
    'Unexpected migration. Inspect the deployed service first.',
  )
const metadata = {
  main_module: 'worker.mjs',
  compatibility_date: '2026-12-15',
  bindings: [
    { name: 'INDEX', type: 'durable_object_namespace', class_name: 'IndexRelay' },
    {
      name: 'LIMIT',
      type: 'ratelimit',
      namespace_id: '275151',
      simple: { limit: 300, period: 60 },
    },
    { name: 'TEST_CONNECTOR', type: 'secret_text', text: secret },
  ],
  ...(!old ? { migrations: { new_tag: 'mae-index-v1', new_sqlite_classes: ['IndexRelay'] } } : {}),
  observability: {
    enabled: true,
    head_sampling_rate: 0.01,
    logs: { enabled: true, invocation_logs: false },
    traces: { enabled: true, head_sampling_rate: 0.01 },
  },
}
const form = new FormData()
form.set('metadata', JSON.stringify(metadata))
for (const file of ['worker.mjs', 'policy.mjs']) {
  const bytes = readFileSync(new URL(file, import.meta.url))
  form.set(file, new Blob([bytes], { type: 'application/javascript+module' }), file)
}
const script = await api('scripts/' + name, 'PUT', form)
console.log('Worker uploaded', script.id, script.migration_tag)
const route = await api(
  'scripts/' + name + '/subdomain',
  'POST',
  JSON.stringify({ enabled: true, previews_enabled: false }),
)
assert(route.enabled)
console.log('Testnet endpoint https://' + name + '.' + subdomain + '.workers.dev/rpc/test')
