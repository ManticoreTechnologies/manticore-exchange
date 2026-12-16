// Disposable public Testnet wallets only. No server, wallet export or mainnet option.
// See docs/testnet.md for the separate funding step and explicit opt-in.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { coreClient, review } from '../review.mjs'

const env = process.env
const mode = process.argv[2] || 'login'
const origin = env.MAE_ORIGIN || 'https://manticore-asset-exchange.pages.dev'
const rpc = 'https://evr-rpc-testnet.evrmorecoin.org/rpc'
const indexURL = 'https://mae-index.manticoreassetengine.workers.dev/rpc/test'
const genesis = '00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4'
assert(/^https:\/\/(?:[0-9a-f]{8}\.)?manticore-asset-exchange\.pages\.dev$/.test(origin))
assert(['login', 'fill', 'cancel', 'asset', 'evr'].includes(mode))
assert(env.EVR_BIN && env.EVR_DATADIR && /^\d{4,5}$/.test(env.EVR_PORT))
const addresses = { seller: env.MAE_SELLER, buyer: env.MAE_BUYER }
const asset = env.MAE_ASSET
assert(addresses.seller !== addresses.buyer)
const reader = {}
function wallet(role, method, ...args) {
  assert(Object.hasOwn(addresses, role))
  assert(
    [
      'signmessage',
      'signrawtransaction',
      'getaddressutxos',
      'getrawtransaction',
      'listassetbalancesbyaddress',
      'gettransaction',
    ].includes(method),
  )
  const s = execFileSync(
    join(env.EVR_BIN, process.platform === 'win32' ? 'evrmore-cli.exe' : 'evrmore-cli'),
    [
      '-datadir=' + env.EVR_DATADIR,
      '-testnet',
      '-rpcconnect=127.0.0.1',
      '-rpcport=' + env.EVR_PORT,
      '-rpcwallet=mae-' + role + '.dat',
      method,
      ...args.map(String),
    ],
    { encoding: 'utf8', stdio: 'pipe', timeout: 20000 },
  ).trim()
  return method === 'signmessage' ? s : JSON.parse(s)
}
for (const role of ['seller', 'buyer']) {
  const core = coreClient('test', {
    bin: env.EVR_BIN,
    dir: env.EVR_DATADIR,
    port: env.EVR_PORT,
    wallet: 'mae-' + role + '.dat',
  })
  reader[role] = core
  assert.equal(core('getblockhash', 0), genesis)
  assert.equal(core('getblockchaininfo').chain, 'test')
  assert(/^([mn])[1-9A-HJ-NP-Za-km-z]{25,34}$/.test(addresses[role]))
  assert.equal(core('validateaddress', addresses[role]).ismine, true)
  assert.equal(
    core('validateaddress', addresses[role === 'seller' ? 'buyer' : 'seller']).ismine,
    false,
  )
}
if (mode !== 'login') {
  assert(env.MAE_CONFIRM === 'DISPOSABLE_TESTNET_ONLY' && /^MAE[A-Z0-9]{6,22}$/.test(asset))
  const d = reader.seller('getblockchaininfo')
  assert(
    d.blocks >= 1750000 &&
      d.headers - d.blocks <= 1 &&
      Math.abs(Date.now() / 1000 - d.mediantime) < 7200,
  )
}
const manifest = new Map(
  readFileSync(new URL('../docs/SHA256SUMS', import.meta.url), 'utf8')
    .trim()
    .split('\n')
    .map((row) => row.split(/\s+/).reverse()),
)
assert(manifest.has('index.html') && manifest.has('app.js'))
const browser = await chromium.launch({ channel: env.MAE_CHROME || 'chrome', headless: true })
let authorized = '',
  submitted = 0
const failures = []
const clicks = (page, text) => page.getByRole('button', { name: text, exact: true }).first().click()
async function open(width, link = origin + '/#testnet') {
  const page = await browser.newPage({ viewport: { width, height: 920 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(45000)
  page.on('pageerror', () => failures.push('uncaught browser error'))
  await page.route('**/*', async (route) => {
    try {
      const r = route.request(),
        url = new URL(r.url())
      if (url.origin === origin && !url.search && r.method() === 'GET') {
        const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
        assert(manifest.has(file))
        const response = await route.fetch({ maxRedirects: 0 })
        assert(response.status() === 200)
        const body = await response.body()
        assert(createHash('sha256').update(body).digest('hex') === manifest.get(file))
        return await route.fulfill({ response, body })
      }
      assert(url.href === rpc || url.href === indexURL)
      if (r.method() === 'OPTIONS') return await route.continue()
      assert(r.method() === 'POST')
      const { method, params } = r.postDataJSON()
      assert(
        [
          'getblockchaininfo',
          'getblockhash',
          'getassetdata',
          'listassets',
          'gettxout',
          'getrawtransaction',
          'getaddressutxos',
          'getaddressmempool',
          'getaddresstxids',
          'sendrawtransaction',
        ].includes(method),
      )
      if (method === 'sendrawtransaction') {
        assert(
          url.href === rpc &&
            mode !== 'login' &&
            authorized &&
            params.length === 1 &&
            params[0] === authorized &&
            submitted === 0,
        )
        submitted++
      }
      await route.continue()
    } catch {
      failures.push('unexpected request or build mismatch')
      await route.abort().catch(() => {})
    }
  })
  await page.goto(link)
  await page.getByText('Testnet · No real funds', { exact: true }).waitFor()
  assert(page.url() === origin + '/#testnet')
  return page
}
async function login(page, role, button = 'Sign in') {
  const address = addresses[role]
  await clicks(page, button)
  await page.getByLabel('Wallet address').fill(address)
  await clicks(page, 'Create challenge')
  const challenge = await page.getByLabel('Sign-in message').inputValue()
  const fields = challenge.split(' | ')
  assert(
    fields.length === 7 &&
      fields[0] === 'Manticore Asset Exchange' &&
      fields[1] === 'Sign in only. No payment or trading authorization.' &&
      fields[2] === origin &&
      fields[3] === 'test' &&
      fields[4] === address &&
      /^[0-9a-f]{48}$/.test(fields[5]),
  )
  const lifetime = Date.parse(fields[6]) - Date.now()
  assert(lifetime > 0 && lifetime <= 301000 && new Date(fields[6]).toISOString() === fields[6])
  const sig = wallet(role, 'signmessage', address, challenge)
  assert(/^[0-9a-zA-Z+/]{87}=$/.test(sig))
  await page.getByLabel('Signature', { exact: true }).fill(sig)
  await clicks(page, 'Verify and sign in')
  await page
    .locator('.topwallet')
    .filter({ hasText: address.slice(0, 7) })
    .waitFor()
  if (button === 'Sign in') {
    await page.locator('.balance .big').filter({ hasText: /[0-9]/ }).waitFor()
    assert((await page.getByLabel('Signed-in address').inputValue()) === address)
    await clicks(page, 'Receive')
    await page.locator('dialog .qr').waitFor()
    assert((await page.getByLabel('Receive address').inputValue()) === address)
    await clicks(page, 'Close')
  }
  console.log('PASS', role, 'Core challenge and verified address')
}
function lot(role) {
  const rows = wallet(
    role,
    'getaddressutxos',
    JSON.stringify({ addresses: [addresses[role]], assetName: asset }),
  )
  assert(rows.length === 1 && rows[0].assetName === asset && rows[0].satoshis === 300e8)
  return rows[0].txid + ':' + rows[0].outputIndex
}
async function sign(page, role, terms) {
  await clicks(page, 'Review transaction')
  const label = await page.getByLabel('1. Decode in Core').inputValue()
  assert(/^decoderawtransaction [a-f0-9]+$/.test(label))
  const raw = label.split(' ')[1]
  const intent = { network: 'test', owner: addresses[role], asset, maxFee: '0.01', ...terms }
  const result = review(reader[role], intent, raw)
  await page.locator('dialog input[type=checkbox]').check()
  assert((await page.getByLabel('2. Sign in Core').inputValue()) === result.command)
  const maker = intent.action === 'sell'
  const signed = wallet(
    role,
    'signrawtransaction',
    raw,
    ...(maker ? ['null', 'null', 'SINGLE|ANYONECANPAY'] : []),
  )
  assert(/^[0-9a-f]+$/.test(signed.hex))
  if (!maker) {
    assert(signed.complete && role === 'buyer')
    authorized = signed.hex
  }
  await page.getByPlaceholder('Paste Core’s signing result or signed hex').fill(signed.hex)
  await clicks(page, maker ? 'Verify and create offer' : 'Verify signed transaction')
  console.log('PASS', intent.action, 'local Core terms, fee', result.fee)
}
async function offer(page, role, price) {
  const outpoint = lot(role)
  await clicks(page, 'Create offer')
  const select = page.locator('dialog select')
  await select.selectOption({ value: outpoint })
  await page.getByPlaceholder('0.00').fill(price)
  await sign(page, role, { action: 'sell', quantity: '300', price, outpoint })
  const link = await page.getByLabel('Direct offer link').inputValue()
  assert(
    link.startsWith(origin + '/#offer=test.') &&
      /^[a-f0-9]+$/.test(link.slice(link.indexOf('test.') + 5)),
  )
  return { link, outpoint }
}
async function send(page) {
  const id = await page.getByLabel('Transaction ID').inputValue()
  assert(/^[a-f0-9]{64}$/.test(id) && reader.buyer('decoderawtransaction', authorized).txid === id)
  console.log('Reviewed transaction', id)
  await clicks(page, 'Broadcast on Testnet')
  await page.getByRole('heading', { name: 'Transaction status' }).waitFor()
  assert(submitted === 1)
  for (let i = 0; i < 90; i++) {
    try {
      const t = wallet('buyer', 'getrawtransaction', id, true)
      if (
        t.confirmations >= 1 &&
        t.hex === authorized &&
        reader.buyer('getblockhash', t.height) === t.blockhash
      ) {
        console.log('PASS', mode, 'confirmed by Core at', t.height, t.blockhash)
        await clicks(page, 'Check again')
        await page.getByText('The selected provider reports', { exact: false }).waitFor()
        assert((await page.getByLabel('Transaction ID').inputValue()) === id)
        console.log('PASS public RPC receipt')
        return
      }
    } catch (e) {
      if (e.code === 'ERR_ASSERTION') throw e
    }
    await delay(8000)
  }
  throw Error('No confirmed transaction yet. Inspect the printed ID in Core.')
}
try {
  let buyer, old
  if (mode === 'login') {
    for (const role of ['seller', 'buyer']) {
      const page = await open(role === 'buyer' ? 390 : 1366)
      await login(page, role)
      await clicks(page, 'Sign out')
      await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor()
      assert(
        (await page.evaluate(() => localStorage.length + sessionStorage.length)) === 0 &&
          !(await page.context().cookies()).length,
      )
      await page.close()
    }
    assert(submitted === 0)
  } else if (mode === 'fill') {
    const seller = await open(1366)
    await login(seller, 'seller')
    old = await offer(seller, 'seller', '25')
    buyer = await open(390, old.link)
    await clicks(buyer, 'Verify offer')
    await login(buyer, 'buyer', 'Sign in to buy')
    await sign(buyer, 'buyer', {
      action: 'buy',
      quantity: '300',
      price: '25',
      outpoint: old.outpoint,
      recipient: addresses.seller,
    })
  } else {
    buyer = await open(390)
    await login(buyer, 'buyer')
    if (mode === 'cancel') {
      old = await offer(buyer, 'buyer', '3')
      await clicks(buyer, 'Cancel by reclaiming this output')
      await sign(buyer, 'buyer', { action: 'reclaim', quantity: '300', outpoint: old.outpoint })
    } else {
      const isAsset = mode === 'asset'
      const terms = isAsset
        ? { quantity: '125.25', outpoint: lot('buyer') }
        : { asset: 'EVR', quantity: '1' }
      if (isAsset)
        await buyer
          .locator('.holding')
          .filter({ hasText: asset })
          .getByRole('button', { name: 'Send' })
          .click()
      else await buyer.locator('.balance .primary').click()
      await buyer.getByPlaceholder('Evrmore address').fill(addresses.seller)
      await buyer.getByPlaceholder('0.00').fill(terms.quantity)
      await sign(buyer, 'buyer', { action: 'send', recipient: addresses.seller, ...terms })
    }
  }
  if (buyer) {
    await send(buyer)
    if (old) {
      const [txid, index] = old.outpoint.split(':')
      assert(reader.buyer('gettxout', txid, index, true) === null)
      const expired = await open(390, old.link)
      await clicks(expired, 'Verify offer')
      await expired.getByText('An input is spent', { exact: false }).waitFor()
      console.log('PASS old offer rejected')
    }
    const expected = ['asset', 'evr'].includes(mode) ? 174.75 : 300
    assert(wallet('buyer', 'listassetbalancesbyaddress', addresses.buyer)[asset] === expected)
    assert(
      (wallet('seller', 'listassetbalancesbyaddress', addresses.seller)[asset] || 0) ===
        300 - expected,
    )
  }
  assert.equal(failures.length, 0)
  console.log('PASS', mode, 'on public Testnet')
} catch (e) {
  // Keep command text, offer links and signatures out of diagnostics.
  console.error(
    'FAILED',
    mode,
    e.name,
    failures,
    String(e.stack)
      .split('\n')
      .filter((l) => l.includes('public-testnet.mjs:'))
      .slice(-3)
      .map((l) => l.split('public-testnet.mjs:').pop()),
  )
  for (const c of browser.contexts())
    for (const page of c.pages()) {
      const alert = await page
        .locator('[role=alert]')
        .first()
        .textContent({ timeout: 600 })
        .catch(() => '')
      if (alert) console.error(alert.replace(/[a-f0-9]{50,}/gi, '[tx]').slice(0, 200))
    }
  process.exitCode = 1
} finally {
  await browser.close()
}
