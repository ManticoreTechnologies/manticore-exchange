import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ArrowUpRight, ChevronDown, CodeXml, Wallet } from 'lucide-preact'
import { Market, WalletPage, AssetInfo } from './Market.tsx'
import { Explorer } from './Explorer.tsx'
import { explorerNet, home } from './explorer.ts'
import { Content } from './trade.tsx'
import { walletSnapshot, tip, type Net, type Tip } from './network.ts'
import { useHealth } from './Providers.tsx'
import { providers, type Provider } from './providers.ts'
import { ref, type Coin, type Sale } from './evr.ts'
import { join } from './peers.ts'
import { Modal, netName, shorten, source, message, type AppState, type Dialog } from './ui.tsx'

const titles = {
  login: 'Sign in with Core',
  accept: 'Review purchase',
  send: 'Send funds',
  sell: 'Create offer',
  import: 'Open an offer',
  asset: 'Asset details',
  sale: 'Signed offer',
  guide: 'How it works',
  peers: 'Discover peer offers',
  network: 'Network & providers',
  receive: 'Receive',
  receipt: 'Transaction status',
}
const fragment = location.hash.startsWith('#offer=') ? location.hash.slice(0, 1600) : ''
const initialExplorer = explorerNet(location.hash)
const testnet =
  location.hash === '#testnet' || fragment.startsWith('#offer=test.') || initialExplorer === 'test'
// Preserve only the local-read preference on a private history entry.
// Refreshing it or visiting it via Back must not replay a lookup in public.
const initialNet = testnet ? 'test' : 'main'
if (history.state?.localCore === initialNet) providers[initialNet].configure(true)
function localState(net: Net) {
  return providers[net].local ? { localCore: net } : null
}
function rememberNetwork(net: Net) {
  history.replaceState(localState(net), '', location.pathname + (net === 'test' ? '#testnet' : ''))
}
if (!initialExplorer && (location.hash || location.search))
  rememberNetwork(testnet ? 'test' : 'main')
else if (initialExplorer && location.search)
  history.replaceState(localState(initialNet), '', location.pathname + location.hash)
function App() {
  const [net, network] = useState<Net>(testnet ? 'test' : 'main')
  const [view, page] = useState<'market' | 'wallet' | 'explorer'>(
    initialExplorer ? 'explorer' : 'market',
  )
  const [hash, setHash] = useState(location.hash)
  const [dialog, setDialog] = useState<Dialog | null>(
    fragment ? { type: 'import', initial: fragment } : null,
  )
  const [account, setAccount] = useState('')
  const [coins, setCoins] = useState<Coin[] | null>(null)
  const pool = useHealth(net)
  const [balanceSource, setBalanceSource] = useState<Provider>()
  const [balanceHeight, setBalanceHeight] = useState<number>()
  const [balanceError, fail] = useState('')
  const [rev, refresh] = useState(0)
  const [retry, reload] = useState(0)
  const [head, headSet] = useState<Tip>()
  const [offline, isOffline] = useState(false)
  const [shared, announce] = useState('')
  const [channel, attach] = useState<ReturnType<typeof join> | null>(null)
  const [connected, count] = useState(0),
    [acks, ack] = useState(0)
  const [offers, setOffers] = useState<(Sale & { expires: number })[]>([])
  const [notice, tell] = useState('')
  const epoch = useRef(0)
  const token = epoch.current
  const active = () => epoch.current === token
  function open(d: Dialog | null) {
    if (active()) {
      epoch.current++
      setDialog(d)
    }
  }
  function navigate(v: 'market' | 'wallet') {
    if (explorerNet(location.hash))
      history.pushState(localState(net), '', location.pathname + (net === 'test' ? '#testnet' : ''))
    page(v)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    function change() {
      const h = location.hash
      const next = explorerNet(h)
      if (
        h.startsWith('#offer=') ||
        (next || (h === '#testnet' ? 'test' : 'main')) !== net ||
        (history.state?.localCore === net && !pool.local)
      ) {
        location.reload()
        return
      }
      if (pool.local) history.replaceState(localState(net), '')
      epoch.current++
      setDialog(null)
      setHash(h)
      page(next ? 'explorer' : 'market')
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [net])
  function save(s: Sale, ttl = Infinity) {
    setOffers((old) =>
      [
        {
          ...s,
          expires: old.some((v) => v.raw === s.raw && v.expires === Infinity) ? Infinity : ttl,
        },
        ...old.filter((v) => v.raw !== s.raw),
      ].slice(0, 40),
    )
  }
  function connect(start: boolean) {
    if (start && channel) return channel
    channel?.close()
    count(0)
    ack(0)
    announce('')
    const c = start
      ? join(
          net,
          (s) => save(s, Date.now() + 125000),
          (n, a) => {
            count(n)
            ack(a)
          },
          () => {
            announce('')
            tell(
              'Announcement paused. Check the offered output in Core. A copied offer may still be valid.',
            )
          },
        )
      : null
    attach(c)
    if (!start) setOffers((old) => old.filter((v) => v.expires === Infinity))
    return c
  }
  function clear() {
    connect(false)
    setAccount('')
    setCoins(null)
    setBalanceSource(undefined)
    setBalanceHeight(undefined)
    fail('')
    setOffers([])
    epoch.current++
    setDialog(null)
  }
  useEffect(() => {
    if (!account) return
    let timer: ReturnType<typeof setTimeout>
    const expire = () => {
      clear()
      tell('Signed out after 15 minutes of inactivity. Existing offers remain valid.')
    }
    let last = Date.now()
    const reset = () => {
      if (Date.now() - last >= 900000) {
        expire()
        return
      }
      last = Date.now()
      clearTimeout(timer)
      timer = setTimeout(expire, 900000)
    }
    const visibility = () => {
      if (!document.hidden && Date.now() - last >= 900000) expire()
    }
    document.addEventListener('visibilitychange', visibility)
    const events = ['pointerdown', 'keydown', 'touchstart']
    events.forEach((e) => window.addEventListener(e, reset))
    window.addEventListener('pagehide', clear)
    reset()
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      clearTimeout(timer)
      events.forEach((e) => window.removeEventListener(e, reset))
      window.removeEventListener('pagehide', clear)
    }
  }, [account, channel])
  useEffect(() => {
    let valid = true
    const controller = new AbortController()
    async function sync() {
      try {
        const result = await tip(net, controller.signal)
        if (valid) {
          headSet(result)
          isOffline(false)
        }
      } catch {
        if (valid) isOffline(true)
      }
    }
    void sync()
    const t = setInterval(() => {
      if (!document.hidden) void sync()
    }, 60000)
    return () => {
      valid = false
      controller.abort()
      clearInterval(t)
    }
  }, [net, retry])
  useEffect(() => {
    const id = setInterval(
      () =>
        setOffers((old) =>
          old.some((o) => o.expires < Date.now()) ? old.filter((o) => o.expires > Date.now()) : old,
        ),
      12000,
    )
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!account) return
    let valid = true
    setCoins(null)
    setBalanceSource(undefined)
    setBalanceHeight(undefined)
    fail('')
    const controller = new AbortController()
    walletSnapshot(net, account, controller.signal)
      .then(({ coins, provider, height }) => {
        if (valid) {
          setCoins(coins)
          setBalanceSource(provider)
          setBalanceHeight(height)
        }
      })
      .catch((e) => {
        if (valid) fail(message(e))
      })
    return () => {
      valid = false
      controller.abort()
    }
  }, [account, net, rev])
  const app: AppState = {
    net,
    account,
    coins,
    balanceError,
    balanceSource,
    balanceHeight,
    useLocal(local) {
      if (!active() || pool.local === local) return
      pool.configure(local)
      history.replaceState(localState(net), '')
      headSet(undefined)
      isOffline(false)
      if (local) {
        setCoins(null)
        setBalanceSource(undefined)
        setBalanceHeight(undefined)
        fail('')
        connect(false)
        refresh((r) => r + 1)
        open(null)
      } else {
        clear()
        // Discard private explorer routes before returning to public RPC.
        if (view === 'explorer') {
          history.replaceState(null, '', location.pathname + home(net))
          setHash(home(net))
        }
      }
      reload((r) => r + 1)
      tell(local ? 'Local Core only. Public fallback is off.' : 'Public reads enabled.')
    },
    retryNetwork() {
      if (active()) {
        reload((r) => r + 1)
        if (account && balanceError) refresh((r) => r + 1)
      }
    },
    active,
    open,
    act(a) {
      open(account ? a : { type: 'login', next: a })
    },
    login(a, next) {
      if (!active()) return
      setAccount(a)
      tell('')
      open(
        next?.type === 'accept' && next.sale.coin.address === a
          ? { type: 'sale', sale: next.sale }
          : next || null,
      )
      if (!next) navigate('wallet')
    },
    signout() {
      clear()
      navigate('market')
    },
    refresh() {
      if (active()) refresh((r) => r + 1)
    },
    switchNet(n) {
      if (net === n) {
        open(null)
        return
      }
      clear()
      providers[net].configure(pool.local)
      network(n)
      headSet(undefined)
      isOffline(false)
      if (view === 'explorer') {
        history.replaceState(localState(n), '', location.pathname + home(n))
        setHash(home(n))
        window.scrollTo(0, 0)
      } else {
        rememberNetwork(n)
        navigate('market')
      }
    },
    connect,
    joined: !!channel,
    connected,
    acks,
    shared,
    offers,
    save(s) {
      if (active()) save(s)
    },
    share(s) {
      if (!active()) return
      const c = s ? connect(true) : channel
      c?.share(s)
      announce(s?.raw || '')
    },
    spent(inputs) {
      if (!active()) return
      if (offers.some((o) => o.raw === shared && inputs.some((c) => ref(o.coin) === ref(c)))) {
        channel?.share(null)
        announce('')
      }
      setOffers((old) => old.filter((o) => !inputs.some((c) => ref(o.coin) === ref(c))))
      refresh((r) => r + 1)
    },
  }
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => tell(''), 7000)
    return () => clearTimeout(t)
  }, [notice])
  const failed = pool.health.every((row) => row.state === 'failed')
  const unavailable = failed || (!pool.active && offline)
  const liveTip = pool.active ? pool.last : head
  return (
    <>
      <header class="top">
        <div class="wrap topbar">
          <button
            class="brand"
            aria-label="Manticore Asset Exchange home"
            onClick={() => navigate('market')}
          >
            <img src="/manticore.png" alt="Manticore Technologies" />
          </button>
          <nav aria-label="Primary">
            <button class={view === 'market' ? 'selected' : ''} onClick={() => navigate('market')}>
              Marketplace
            </button>
            <button
              class={view === 'explorer' ? 'selected' : ''}
              onClick={() => {
                location.hash = home(net)
                window.scrollTo(0, 0)
              }}
            >
              Explorer
            </button>
            <button class={view === 'wallet' ? 'selected' : ''} onClick={() => navigate('wallet')}>
              My wallet
            </button>
            <button onClick={() => open({ type: 'guide' })}>How it works</button>
          </nav>
          <div class="tools">
            <button
              class="status"
              title="Network and provider health"
              onClick={() => open({ type: 'network' })}
            >
              <i class={unavailable ? 'dim' : pool.active ? 'online' : ''} />
              {netName(net)} <ChevronDown size={14} />
            </button>
            <button
              class="button topwallet"
              onClick={() => (account ? navigate('wallet') : open({ type: 'login' }))}
            >
              <Wallet size={17} />
              {account ? shorten(account) : 'Sign in'}
            </button>
          </div>
        </div>
      </header>
      {notice && (
        <div class="banner" role="status">
          {notice}
        </div>
      )}
      {net === 'test' && <div class="banner">Testnet · No real funds</div>}
      {pool.local && <div class="banner">Local Core only · Public fallback off</div>}
      <main key={net + (pool.local ? '-local' : '-auto')}>
        {view === 'market' ? (
          <Market
            app={app}
            tip={liveTip}
            offline={unavailable}
            retry={() => reload((v) => v + 1)}
          />
        ) : view === 'explorer' ? (
          <Explorer
            key={net}
            app={app}
            hash={hash}
            tip={liveTip}
            offline={unavailable}
            retry={() => reload((v) => v + 1)}
          />
        ) : (
          <WalletPage app={app} />
        )}
      </main>
      <footer class="wrap">
        <span>
          Manticore Asset Exchange <span>·</span> Public beta
        </span>
        <div>
          <button onClick={() => open({ type: 'guide' })}>Security &amp; privacy</button>
          <a href={source} target="_blank" rel="noopener noreferrer">
            <CodeXml size={16} />
            Source code
            <ArrowUpRight size={13} />
          </a>
        </div>
      </footer>
      {dialog && (
        <Modal
          net={net}
          title={dialog.type === 'send' && dialog.reclaim ? 'Reclaim output' : titles[dialog.type]}
          key={dialog.type}
          close={() => open(null)}
        >
          {dialog.type === 'asset' ? (
            <AssetInfo app={app} asset={dialog.asset} />
          ) : (
            <Content app={app} d={dialog} />
          )}
        </Modal>
      )}
    </>
  )
}
const el = document.getElementById('app')!
if (window.top !== window.self || !window.isSecureContext)
  el.textContent = 'Open Manticore in a top-level HTTPS browser tab.'
else render(<App />, el)
