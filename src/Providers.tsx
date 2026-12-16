import { RefreshCw, ChevronRight, Download } from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { providers, providerNames, type Health } from './providers.ts'
import { Button, External, netName, pretty, source, type AppState } from './ui.tsx'
import type { Net } from './chain.ts'

export function useHealth(net: Net) {
  const pool = providers[net]
  const [, update] = useState(0)
  useEffect(() => pool.subscribe(() => update((v) => v + 1)), [pool])
  return pool
}
export function ProviderLink({ app, balance = false }: { app: AppState; balance?: boolean }) {
  const pool = useHealth(app.net)
  const id = balance ? app.balanceSource : pool.active
  const failed = balance ? !!app.balanceError : pool.health.every((h) => h.state === 'failed')
  const label = id ? providerNames[id] : failed ? 'Unavailable' : 'Checking…'
  return (
    <button type="button" class="provider-link" onClick={() => app.open({ type: 'network' })}>
      <span>{balance ? 'Balance source' : 'Read provider'}</span>
      <span class="status">
        <i class={failed ? 'dim' : id ? 'online' : ''} />
        {label}
        <ChevronRight size={15} />
      </span>
    </button>
  )
}
function StatusRow({ health: h, active }: { health: Health; active: boolean }) {
  const ready = h.state === 'ready'
  return (
    <li>
      <div class="between">
        <strong class="status">
          <i class={ready ? 'online' : h.state === 'failed' ? 'dim' : ''} />
          {providerNames[h.id]}
        </strong>
        <span>
          {ready
            ? active
              ? 'Active'
              : 'Verified'
            : h.state === 'checking'
              ? 'Checking…'
              : h.state === 'idle'
                ? 'Standby'
                : 'Unavailable'}
        </span>
      </div>
      {ready && (
        <small>
          Block {pretty(h.height!)} · {h.latency} ms · {new Date(h.at!).toLocaleTimeString()}
        </small>
      )}
      {h.error && <small class="provider-error">{h.error}</small>}
    </li>
  )
}
export function ProviderSettings({ app }: { app: AppState }) {
  const pool = useHealth(app.net)
  const [busy, setBusy] = useState(false)
  const test = app.net === 'test'
  return (
    <>
      <div class="between">
        <h3>Provider health</h3>
        <button
          class="link"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await pool.probe()
              app.retryNetwork()
            } finally {
              setBusy(false)
            }
          }}
        >
          <RefreshCw size={14} class={busy ? 'spin' : ''} />
          Check now
        </button>
      </div>
      <ul class="health" aria-live="polite">
        {pool.health.map((h) => (
          <StatusRow key={h.id} health={h} active={pool.active === h.id} />
        ))}
      </ul>
      <p class="fine">
        {pool.local
          ? 'Only the local bridge can answer reads in this tab on this network. If Core disconnects, reads stop. Opened links in a new tab use public providers.'
          : test
            ? 'If a provider fails, the other provider can receive your address. Each read checks the network and chain tip.'
            : 'Mainnet uses Evrmore’s public node. The Manticore fallback is available on Testnet.'}
      </p>
      {!pool.local && (
        <details class="bridge-setup">
          <summary>Set up read-only Local Core</summary>
          <p>
            Sync {netName(app.net)} Core with the address, asset and transaction indexes. Use
            Node.js 24 to run the bridge on the same computer.
          </p>
          <a href="/mae-core.mjs" download="mae-core.mjs">
            <Download size={15} />
            Download the bridge
          </a>
          <code>node mae-core.mjs {app.net}</code>
          <p>
            Check the download against the release checksums before running it. Keep the terminal
            open and allow access to 127.0.0.1. Never enter wallet or RPC credentials on this site.
          </p>
          <External href={source + '/docs/providers.md'}>Setup and custom RPC ports</External>
        </details>
      )}
      {app.account && pool.local && (
        <p class="fine">Returning to public reads signs you out before any address lookup.</p>
      )}
      <Button secondary onClick={() => app.useLocal(!pool.local)}>
        {pool.local ? 'Return to public reads' : 'Use Local Core only'}
      </Button>
    </>
  )
}
