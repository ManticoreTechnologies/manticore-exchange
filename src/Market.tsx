import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Activity,
  ArrowDown,
  ArrowDownUp,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Link2,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-preact'
import { amount, ref, tradable } from './evr.ts'
import { catalog, testCatalog } from './catalog.ts'
import { history, metadata, search, type Asset, type Tip } from './network.ts'
import {
  Button,
  CopyBox,
  ErrorText,
  Pair,
  Token,
  netName,
  pretty,
  shorten,
  useTask,
  type AppState,
} from './ui.tsx'
import { ProviderLink } from './Providers.tsx'
import { Globe } from './Globe.tsx'
import { assetLink, home, kind, link, registryHeight } from './explorer.ts'

type Props = { app: AppState }
const type = kind
export function AssetInfo({ app, asset }: Props & { asset: Asset }) {
  const [live, set] = useState<Asset>()
  const { busy, run, error } = useTask()
  const a = live || asset
  const offers = app.offers.filter((o) => o.coin.asset === a.name)
  return (
    <>
      <div class="assetline title">
        <Token name={a.name} />
        {a.name}
      </div>
      <div class="summary">
        <Pair label="Type">{type(a.name)}</Pair>
        <Pair label="Supply">{pretty(a.amount)}</Pair>
        <Pair label="Decimal places">{a.units}</Pair>
        <Pair label="Reissuable">{a.reissuable ? 'Yes' : 'No'}</Pair>
        {!!asset.block_height && <Pair label="Registry block">{pretty(asset.block_height)}</Pair>}
      </div>
      {a.ipfs_hash && <CopyBox label="Metadata reference" value={a.ipfs_hash} />}
      <a href={assetLink(app.net, a.name)}>
        Explore holders and issuance <ArrowRight size={15} />
      </a>
      <p class="fine">
        {live
          ? 'Checked with the selected provider.'
          : 'Use the selected provider to check the current supply.'}{' '}
        Asset names and metadata do not prove issuer identity or value.
      </p>
      <ErrorText error={error} />
      <Button
        busy={busy}
        secondary
        onClick={() => run(async () => set(await metadata(app.net, a.name)))}
      >
        <RefreshCw size={16} />
        Check on chain
      </Button>
      {offers.map((o) => (
        <button class="row" key={o.raw} onClick={() => app.open({ type: 'sale', sale: o })}>
          {amount(o.coin.value)} for {amount(o.price)} EVR <ArrowRight size={16} />
        </button>
      ))}
      {tradable(a.name) && (
        <Button onClick={() => app.act({ type: 'sell', asset: a.name })}>Create sell offer</Button>
      )}
    </>
  )
}
function Directory({ app }: Props) {
  const [q, query] = useState(''),
    [page, go] = useState(0),
    [remote, update] = useState<Asset[] | null>(null)
  const [sort, order] = useState<'amount' | 'block_height' | 'name' | ''>(''),
    [asc, dir] = useState(false)
  const { busy, error, run, fail } = useTask()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !document.querySelector('dialog') &&
        document.activeElement !== input.current
      ) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', focus)
    return () => document.removeEventListener('keydown', focus)
  }, [])
  const name = q
    .trim()
    .split('#')
    .map((v, i) => (i ? v : v.toUpperCase()))
    .join('#')
  const list = (
    remote ??
    (app.net === 'main' ? catalog : testCatalog).filter((a) =>
      a.name.toUpperCase().includes(name.toUpperCase()),
    )
  ).map((a) => ({
    ...a,
    block_height: a.block_height && registryHeight(app.net, a.name, a.block_height),
  }))
  const sorted = !sort
    ? list
    : [...list].sort(
        (a, b) =>
          (asc ? 1 : -1) *
          (sort === 'name'
            ? a.name.localeCompare(b.name)
            : Number(a[sort] ?? 0) - Number(b[sort] ?? 0)),
      )
  function sortBy(key: typeof sort) {
    order(key)
    dir(sort === key ? !asc : key === 'name')
    go(0)
  }
  const submit = () =>
    run(async () => {
      const found = await search(app.net, name)
      if (input.current?.value === q) {
        update(found)
        go(0)
      }
    })
  function revise(v: string) {
    query(v)
    update(null)
    go(0)
    fail('')
  }
  const field = (n: typeof sort, label: string) => (
    <button onClick={() => sortBy(n)}>
      {label}
      {sort === n ? asc ? <ArrowUp /> : <ArrowDown /> : <ArrowDownUp />}
    </button>
  )
  return (
    <section class="panel directory">
      <div class="directoryhead">
        <div>
          <h2>Asset directory</h2>
          <a href={home(app.net)}>
            Full explorer <ArrowRight size={14} />
          </a>
        </div>
        <div class="search">
          <Search size={17} />
          <input
            ref={input}
            value={q}
            aria-label="Search assets"
            maxLength={64}
            onInput={(e) => revise(e.currentTarget.value)}
            placeholder="Search assets"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.length >= 2) void submit()
            }}
          />
          {q ? (
            <button class="icon" aria-label="Clear search" onClick={() => revise('')}>
              <X />
            </button>
          ) : (
            <kbd>/</kbd>
          )}
        </div>
      </div>
      {(q || app.net === 'test') && (
        <div class="searchtools">
          <span>
            {remote
              ? 'On-chain prefix matches'
              : app.net === 'test'
                ? 'Search Testnet by prefix'
                : 'Search the full registry by prefix'}
          </span>
          <button class="link" disabled={busy || name.length < 2} onClick={submit}>
            {busy ? 'Searching…' : 'Search chain'} <ArrowRight size={14} />
          </button>
        </div>
      )}
      {error && (
        <div class="pad">
          <ErrorText error={error} />
        </div>
      )}
      <div class="thead gridrow">
        <div>{field('name', 'Asset')}</div>
        <div>Type</div>
        <div>{field('amount', 'Supply')}</div>
        <div>Decimals</div>
        <div>{field('block_height', 'Registry block')}</div>
        <div />
      </div>
      {sorted.slice(page * 7, page * 7 + 7).map((a) => (
        <button
          class="gridrow assetrow"
          key={a.name}
          onClick={() => app.open({ type: 'asset', asset: a })}
        >
          <span class="assetline">
            <Token name={a.name} />
            <span class="clip">{a.name}</span>
          </span>
          <span>{type(a.name)}</span>
          <span>{pretty(a.amount)}</span>
          <span>{a.units}</span>
          <span>{a.block_height ? pretty(a.block_height) : '—'}</span>
          <ChevronRight size={16} />
        </button>
      ))}
      {!sorted.length && (
        <div class="nothing">
          {busy
            ? 'Checking Evrmore…'
            : name.length < 2
              ? 'Enter at least two characters to search.'
              : remote
                ? 'No matching assets found.'
                : 'No local match. Search the chain for this prefix.'}
        </div>
      )}
      <div class="pages">
        <small>
          {remote
            ? 'Live lookup · up to 40 results'
            : app.net === 'main'
              ? 'Registry sample · Dec 14, 2026'
              : 'Testnet sample · Dec 14, 2026'}
        </small>
        <div>
          <span>
            {list.length ? page * 7 + 1 : 0}–{Math.min(page * 7 + 7, list.length)} of {list.length}
          </span>
          <button
            class="icon"
            aria-label="Previous assets"
            disabled={!page}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            class="icon"
            aria-label="Next assets"
            disabled={(page + 1) * 7 >= list.length}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </section>
  )
}
function Offers({ app }: Props) {
  return (
    <section class="panel side offers">
      <div class="between">
        <h2>Peer offers</h2>
        <Radio size={19} class={app.connected ? 'green' : ''} />
      </div>
      {app.offers.map((s) => (
        <button key={s.raw} class="offerrow" onClick={() => app.open({ type: 'sale', sale: s })}>
          <Token name={s.coin.asset} />
          <span>
            <b>{s.coin.asset}</b>
            <small>
              {amount(s.coin.value, true)} units {s.coin.address === app.account ? ' · Yours' : ''}
            </small>
          </span>
          <strong>{amount(s.price, true)} EVR</strong>
          <ChevronRight size={16} />
        </button>
      ))}
      {!app.offers.length && (
        <div class="listen">
          <svg viewBox="0 0 220 74" width="204" aria-hidden="true" fill="none">
            <path
              d="M0 37h220M35 19l37 18-37 18M185 19l-37 18 37 18M78 9l-6 28 6 28M142 9l6 28-6 28"
              stroke="#444856"
              stroke-dasharray="3 4"
            />
            {[35, 185].map((x) => (
              <g key={x}>
                <circle cx={x} cy="19" r="3" fill="#706043" />
                <circle cx={x} cy="55" r="3" fill="#706043" />
              </g>
            ))}
            {[72, 148].map((x) => (
              <g key={x}>
                <circle cx={x} cy="37" r="15" stroke="#765427" />
                <circle cx={x} cy="37" r="10" stroke="#e09a2d" fill="#2d2114" />
                <circle cx={x} cy="37" r="4" fill="#ffb340" />
              </g>
            ))}
            <path
              d="M98 32h23l-5-5m6 15H99l5 5"
              stroke="#ffb340"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <h3>
            {!app.joined
              ? 'Find offers from peers'
              : app.connected
                ? 'Listening for offers'
                : 'Waiting for relays'}
          </h3>
          <p>
            {!app.joined
              ? 'Connect to public relays to see signed offers, or open a link from a seller.'
              : app.connected
                ? 'Verified offers appear here as peers announce them.'
                : 'If relays are unavailable, use a direct offer link.'}
          </p>
        </div>
      )}
      {!app.joined ? (
        <Button secondary onClick={() => app.open({ type: 'peers' })}>
          <Radio size={16} />
          Connect to peers
        </Button>
      ) : (
        <div class="between">
          <small>{app.connected} / 2 relays connected</small>
          <button class="link" onClick={() => app.connect(false)}>
            Disconnect
          </button>
        </div>
      )}
    </section>
  )
}
export function Market({
  app,
  tip,
  offline,
  retry,
}: {
  app: AppState
  tip?: Tip
  offline: boolean
  retry: () => void
}) {
  return (
    <>
      <section class="hero">
        <div class="wrap">
          <Globe />
          <div class="intro">
            <div class="eyebrow">
              <i /> Evrmore <span>/</span> Peer to peer
            </div>
            <h1>Asset Exchange</h1>
            <p>Trade native Evrmore assets directly from your wallet.</p>
            <div class="actions">
              <button class="button primary" onClick={() => app.act({ type: 'sell' })}>
                <Plus size={18} /> Create offer
              </button>
              <button class="button secondary" onClick={() => app.open({ type: 'import' })}>
                <Link2 size={17} /> Open offer
              </button>
            </div>
          </div>
        </div>
      </section>
      <div class="wrap layout">
        <Directory key={app.net} app={app} />
        <div class="rail">
          <Offers app={app} />
          <section class="panel side chain">
            <div class="between">
              <h2>Network</h2>
              <button class="icon" aria-label="Refresh network" onClick={retry}>
                <RefreshCw />
              </button>
            </div>
            <Pair label="Evrmore">
              <span class={'status ' + (offline ? 'offline' : tip ? 'good' : '')}>
                <i />
                {netName(app.net)}
              </span>
            </Pair>
            <ProviderLink app={app} />
            {offline ? (
              <p class="fine">
                Live checks paused. Open the provider settings to retry or switch sources.
              </p>
            ) : (
              <>
                <Pair label="Block height">{tip ? pretty(tip.blocks) : 'Checking…'}</Pair>
                <Pair label="Latest hash">{tip ? shorten(tip.bestblockhash) : '—'}</Pair>
              </>
            )}
          </section>
        </div>
      </div>
    </>
  )
}
function ActivityList({ app }: Props) {
  const { run, busy, error } = useTask()
  const [ids, set] = useState<string[]>()
  return (
    <section class="panel side">
      <div class="between">
        <h2>Activity</h2>
        <Activity size={18} />
      </div>
      <p class="fine">Recent confirmed transactions for this address.</p>
      {!ids ? (
        <Button
          busy={busy}
          secondary
          onClick={() => run(async () => set(await history(app.net, app.account)))}
        >
          Load activity
        </Button>
      ) : ids.length ? (
        ids.map((id) => (
          <button class="row" key={id} onClick={() => app.open({ type: 'receipt', id })}>
            {shorten(id)} <ChevronRight size={16} />
          </button>
        ))
      ) : (
        <p class="fine">No recorded transactions.</p>
      )}
      <ErrorText error={error} />
    </section>
  )
}
export function WalletPage({ app }: Props) {
  const { account, coins } = app
  if (!account)
    return (
      <div class="wrap slim">
        <section class="panel side center">
          <Wallet class="amber" size={34} />
          <h1>My wallet</h1>
          <p>
            Sign a message in Evrmore Core to see your EVR and assets at one address. Your signing
            keys stay in Core.
          </p>
          <Button onClick={() => app.open({ type: 'login' })}>Sign in with Core</Button>
          <button class="link" onClick={() => app.open({ type: 'guide' })}>
            How it works
          </button>
        </section>
      </div>
    )
  const assets = coins?.filter((c) => c.asset !== 'EVR') || []
  return (
    <div class="wrap walletpage">
      <div class="between">
        <h1>My wallet</h1>
        <button class="sub" onClick={app.signout}>
          <LogOut size={16} />
          Sign out
        </button>
      </div>
      <div class="layout">
        <div class="rail">
          <section class="panel side balance">
            <div class="between">
              <h2>Confirmed balance</h2>
              <button class="icon" aria-label="Reload wallet" onClick={app.refresh}>
                <RefreshCw />
              </button>
            </div>
            <div class="big" aria-live="polite">
              {coins
                ? amount(
                    coins.filter((c) => c.asset === 'EVR').reduce((s, c) => s + c.value, 0n),
                    true,
                  )
                : '—'}{' '}
              <small>{app.net === 'test' ? 'tEVR' : 'EVR'}</small>
            </div>
            <p class="fine">
              Only the signed-in address is shown.
              {app.balanceHeight ? ' Checked at block ' + pretty(app.balanceHeight) + '.' : ''}
            </p>
            <ProviderLink app={app} balance />
            <CopyBox label="Signed-in address" value={account} />
            <a href={link(app.net, 'address', account)}>
              Explore this address <ArrowRight size={15} />
            </a>
            <ErrorText error={app.balanceError} />
            {app.balanceError && (
              <button class="link" onClick={app.refresh}>
                Retry balance
              </button>
            )}
            <div class="actions">
              <button class="button primary" onClick={() => app.act({ type: 'send' })}>
                <ArrowUp size={17} />
                Send
              </button>
              <button class="button secondary" onClick={() => app.act({ type: 'receive' })}>
                <ArrowDown size={17} />
                Receive
              </button>
            </div>
          </section>
          <section class="panel side holdings">
            <div class="between">
              <h2>Asset outputs</h2>
              <button class="link" onClick={() => app.act({ type: 'sell' })}>
                <Plus size={16} />
                Create offer
              </button>
            </div>
            {assets.map((c) => (
              <div class="holding" key={ref(c)}>
                <Token name={c.asset} />
                <span class="clip" title={c.asset}>
                  <a href={assetLink(app.net, c.asset)}>{c.asset}</a>
                  <small>
                    <a href={link(app.net, 'tx', c.txid)}>
                      {shorten(c.txid)}:{c.index}
                    </a>
                  </small>
                </span>
                <b>{amount(c.value, true)}</b>
                {tradable(c.asset) ? (
                  <button class="link" onClick={() => app.act({ type: 'send', coin: c })}>
                    Send
                  </button>
                ) : (
                  <small>View only</small>
                )}
              </div>
            ))}
            {!assets.length && (
              <p class="fine">
                {coins
                  ? 'No confirmed asset outputs at this address.'
                  : app.balanceError
                    ? 'Balance unavailable.'
                    : 'Loading balance…'}
              </p>
            )}
          </section>
        </div>
        <div class="rail">
          <ActivityList app={app} />
          <Offers app={app} />
        </div>
      </div>
    </div>
  )
}
