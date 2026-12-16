import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import {
  ArrowRight,
  ArrowLeft,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Check,
  Copy,
  Download,
  Search,
  RefreshCw,
  Boxes,
  Box,
  Plus,
  X,
} from 'lucide-preact'
import { amount, tradable } from './evr.ts'
import type { Net, Tip } from './network.ts'
import {
  Token,
  Pair,
  CopyBox,
  External,
  pretty,
  netName,
  message,
  shorten,
  type AppState,
} from './ui.tsx'
import {
  home,
  link,
  assetLink,
  route,
  target,
  kind,
  parentOf,
  related,
  normalizeName,
  assetOK,
  isHash,
  addressOK,
  atomic,
  fmt,
  percent,
  descending,
  registry,
  syncNames,
  detail,
  issuance,
  policy,
  tagged,
  holders,
  portfolio,
  activity,
  transaction,
  block,
  traceStep,
  type Trace,
  type Issue as Origin,
  type Registry,
  type Detail,
  type Holder,
  type Activity,
} from './explorer.ts'

type Props = { app: AppState; hash: string; tip?: Tip; offline: boolean; retry: () => void }
type RecordProps = { net: Net; id: string }
type Load<T> = { data?: T; error: string; retry: () => void }
function useLoad<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>): Load<T> {
  const [rev, setRev] = useState(0)
  const [state, set] = useState<{ key: string; data?: T; error?: string }>({ key: '' })
  const token = key + '@' + rev
  useEffect(() => {
    if (!key) return
    const ac = new AbortController()
    fetcher(ac.signal).then(
      (data) => {
        if (!ac.signal.aborted) set({ key: token, data })
      },
      (e) => {
        if (!ac.signal.aborted) set({ key: token, error: message(e) })
      },
    )
    return () => ac.abort()
  }, [token])
  return {
    data: token === state.key ? state.data : undefined,
    error: (token === state.key && state.error) || '',
    retry: () => setRev((v) => v + 1),
  }
}
function Status({ load, what }: { load: Load<unknown>; what: string }) {
  return (
    <div class="ex-status" role="status">
      {load.error ? (
        <>
          {load.error}{' '}
          <button class="link" onClick={load.retry}>
            Retry
          </button>
        </>
      ) : (
        'Loading ' + what + '…'
      )}
    </div>
  )
}
const date = (v?: number) =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 1e11
    ? new Date(v * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
    : '—'
function Pager({
  page,
  set,
  total,
  size = 12,
}: {
  page: number
  set: (p: number) => void
  total: number
  size?: number
}) {
  return (
    <div class="pages">
      <small>
        {total ? pretty(page * size + 1) : 0}–{pretty(Math.min((page + 1) * size, total))} of{' '}
        {pretty(total)}
      </small>
      <div>
        <button
          class="icon"
          aria-label="Previous page"
          disabled={!page}
          onClick={() => set(page - 1)}
        >
          <ChevronLeft />
        </button>
        <button
          class="icon"
          aria-label="Next page"
          disabled={(page + 1) * size >= total}
          onClick={() => set(page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
function Paged<T>({
  rows,
  render,
  empty = 'No records found.',
}: {
  rows: T[]
  render: (v: T, i: number) => ComponentChildren
  empty?: string
}) {
  const [current, go] = useState(0)
  const page = Math.max(0, Math.min(current, Math.ceil(rows.length / 12) - 1))
  if (!rows.length) return <div class="ex-status">{empty}</div>
  return (
    <>
      {rows.slice(page * 12, (page + 1) * 12).map((v, i) => render(v, page * 12 + i))}
      {rows.length > 12 && <Pager page={page} set={go} total={rows.length} />}
    </>
  )
}
function download(file: string, rows: string[][]) {
  const csv = rows
    .map((row) =>
      row
        .map((v) => '"' + (/^[=+@\-\s]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"')
        .join(','),
    )
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = file + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function Share() {
  const [text, set] = useState('Copy link')
  return (
    <button
      class="link"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.href)
          set('Copied')
        } catch {
          set('Copy the URL above')
        }
        setTimeout(() => set('Copy link'), 2400)
      }}
    >
      {text === 'Copied' ? <Check size={15} /> : <Copy size={15} />}
      {text}
    </button>
  )
}
function Address({ net, id, focus }: { net: Net; id: string; focus?: string }) {
  return (
    <a class="ex-id" href={link(net, 'address', id, focus)} title={id}>
      {id}
    </a>
  )
}
function Hash({ net, id }: { net: Net; id: string }) {
  return (
    <a class="ex-id" title={id} href={link(net, 'tx', id)}>
      {shorten(id)}
    </a>
  )
}
function Asset({ net, name }: { net: Net; name: string }) {
  return (
    <a class="assetline" href={assetLink(net, name)}>
      <Token name={name} />
      <span class="clip" title={name}>
        {name}
      </span>
    </a>
  )
}
function Height({ net, n }: { net: Net; n: number }) {
  return <a href={link(net, 'block', n)}>{pretty(n)}</a>
}
const colors: Record<string, string> = {
  Root: '#ffad38',
  Subasset: '#63d7b3',
  Unique: '#8996ff',
  Qualifier: '#ed83a8',
  Restricted: '#5dc7ed',
  Channel: '#d7db83',
}
function Dot({ type }: { type: string }) {
  return (
    <svg width="8" height="8" aria-hidden="true">
      <circle cx="4" cy="4" r="3.5" fill={colors[type]} />
    </svg>
  )
}
type Filter = {
  query: string
  type: string
  flag: string
  sort: 'name' | 'supply' | 'height'
  asc: boolean
  page: number
}
const initial: Filter = { query: '', type: '', flag: '', sort: 'height', asc: false, page: 0 }
function SearchBar({
  net,
  value,
  onChange,
  names,
  landing,
  browse,
}: {
  net: Net
  value: string
  onChange: (v: string) => void
  names: Set<string>
  landing: boolean
  browse: (v: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, fail] = useState('')
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !document.querySelector('dialog') &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')
      ) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', focus)
    return () => document.removeEventListener('keydown', focus)
  }, [])
  const submit = () => {
    const to = target(net, value, names)
    const name = normalizeName(value)
    if (to) location.hash = to
    else if (name && [...names].some((n) => n.toUpperCase().includes(name.toUpperCase())))
      browse(value)
    else if (assetOK(name) && name.length >= 3) location.hash = assetLink(net, name)
    else
      fail(
        'Enter an asset name, a ' +
          netName(net) +
          ' address, a transaction ID or a block height. Prefix a height with “block:” to distinguish it from a numbered asset.',
      )
  }
  return (
    <div>
      <form
        class="ex-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Search size={20} />
        <input
          ref={input}
          aria-label="Explore assets, addresses, transactions and blocks"
          type="text"
          autoComplete="off"
          autoCapitalize="off"
          spellcheck={false}
          maxLength={75}
          value={value}
          placeholder={
            matchMedia('(max-width: 580px)').matches
              ? 'Asset, address, tx or block'
              : 'Asset name, address, transaction ID or block'
          }
          onInput={(e) => {
            onChange(e.currentTarget.value)
            fail('')
          }}
        />
        {value ? (
          <button
            type="button"
            aria-label="Clear search"
            class="icon"
            onClick={() => {
              onChange('')
              fail('')
              input.current?.focus()
            }}
          >
            <X />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
        <button class="button primary" type="submit" disabled={!value.trim()}>
          Search <ArrowRight size={16} />
        </button>
      </form>
      {error && <small role="alert">{error}</small>}
      {!landing && value && (
        <button class="link ex-return" onClick={() => browse(value)}>
          Search the registry <ArrowRight size={14} />
        </button>
      )}
    </div>
  )
}
function Distribution({
  index,
  filter,
  apply,
}: {
  index: Registry
  filter: Filter
  apply: (patch: Partial<Filter>) => void
}) {
  const counts = useMemo(
    () =>
      Object.keys(colors)
        .map((type) => ({
          type,
          n: index.rows.reduce((acc, r) => acc + Number(r.type === type), 0),
        }))
        .filter((v) => v.n)
        .sort((a, b) => b.n - a.n),
    [index],
  )
  let offset = 0
  return (
    <section class="panel side ex-chart">
      <div class="between">
        <h2>Asset types</h2>
        <Boxes size={19} />
      </div>
      <div class="ex-ring">
        <svg viewBox="0 0 180 180" aria-hidden="true">
          {counts.map(({ type, n }) => {
            const p = (100 * n) / index.rows.length,
              start = offset
            offset += p
            const length = Math.max(p - Math.min(p * 0.15, 0.55), 0.08)
            return (
              <circle
                key={type}
                cx="90"
                cy="90"
                r="80"
                pathLength={100}
                transform="rotate(-90 90 90)"
                fill="none"
                stroke={colors[type]}
                stroke-dasharray={length + ' ' + (100 - length)}
                stroke-dashoffset={-start}
                opacity={!filter.type || filter.type === type ? 1 : 0.25}
              />
            )
          })}
        </svg>
        <div>
          <strong>{pretty(index.rows.length)}</strong>
          <small>Registered assets</small>
        </div>
      </div>
      <div>
        {counts.map(({ type, n }) => (
          <button
            key={type}
            class="ex-legend"
            aria-pressed={filter.type === type}
            onClick={() => apply({ type: filter.type === type ? '' : type })}
          >
            <Dot type={type} />
            {type}
            <span>{pretty(n)}</span>
            <small>{percent(BigInt(n), BigInt(index.rows.length))}</small>
          </button>
        ))}
      </div>
    </section>
  )
}
function Catalog({
  net,
  index,
  filter,
  set,
  tip,
  offline,
  retry,
  updated,
}: {
  net: Net
  index: Registry
  filter: Filter
  set: (f: Filter) => void
  updated: (data: Registry) => void
} & Pick<Props, 'tip' | 'offline' | 'retry'>) {
  const { query, type, flag, sort, asc } = filter
  const apply = (patch: Partial<Filter>) => set({ ...filter, page: 0, ...patch })
  const rows = useMemo(() => {
    const q = query.trim().toUpperCase()
    const matches = index.rows.filter(
      (r) =>
        (!type || type === r.type) &&
        (!q || r.name.toUpperCase().includes(q)) &&
        (!flag ||
          (r.supply !== null && (flag === 'fixed' ? !(r.flags & 1) : !!(r.flags & Number(flag))))),
    )
    return matches.sort((a, b) => {
      if (q && a.name.toUpperCase() !== b.name.toUpperCase()) {
        if (a.name.toUpperCase() === q) return -1
        if (b.name.toUpperCase() === q) return 1
      }
      const cmp =
        sort === 'name'
          ? a.name.localeCompare(b.name, 'en')
          : sort === 'supply'
            ? descending(b.supply ?? -1n, a.supply ?? -1n)
            : (a.height || Infinity) - (b.height || Infinity)
      return (asc ? cmp : -cmp) || a.name.localeCompare(b.name, 'en')
    })
  }, [index, query, type, flag, sort, asc])
  const page = Math.min(filter.page, Math.max(0, Math.ceil(rows.length / 12) - 1))
  const ac = useRef<AbortController | null>(null)
  const [sync, setSync] = useState('')
  useEffect(() => () => ac.current?.abort(), [])
  const syncIndex = async () => {
    const c = new AbortController()
    ac.current = c
    setSync('Checking…')
    try {
      const result = await syncNames(net, index, c.signal)
      if (c.signal.aborted) return
      updated(result)
      setSync(
        result.rows.length === index.rows.length
          ? 'All names current.'
          : pretty(result.rows.length - index.rows.length) +
              ' new names. Open a record for details.',
      )
    } catch (e) {
      if (!c.signal.aborted) setSync(message(e))
    }
  }
  function field(key: Filter['sort'], label: string) {
    return (
      <button onClick={() => apply({ sort: key, asc: sort === key ? !asc : key === 'name' })}>
        {label} {sort === key ? asc ? '↑' : '↓' : <ArrowUpDown size={12} />}
      </button>
    )
  }
  const open = target(net, query, index.names)
  const exact = normalizeName(query)
  return (
    <div class="ex-grid">
      <section class="panel ex-catalog">
        <div class="ex-title">
          <h2>
            Asset registry <small aria-live="polite">{pretty(rows.length)}</small>
          </h2>
          <div class="ex-controls">
            <select
              aria-label="Asset type"
              value={type}
              onChange={(e) => apply({ type: e.currentTarget.value })}
            >
              <option value="">All types</option>
              {Object.keys(colors).map((t) => (
                <option value={t}>{t}</option>
              ))}
            </select>
            <select
              aria-label="Asset properties"
              value={flag}
              onChange={(e) => apply({ flag: e.currentTarget.value })}
            >
              <option value="">All properties</option>
              <option value="1">Reissuable</option>
              <option value="fixed">Fixed supply</option>
              <option value="2">Metadata</option>
              <option value="4">Transfer toll</option>
            </select>
            <button
              class="icon"
              title="Export filtered assets to CSV"
              aria-label="Export filtered assets to CSV"
              disabled={!rows.length}
              onClick={() =>
                download('evrmore-' + net + '-' + index.height, [
                  [
                    'Asset',
                    'Type',
                    'Supply',
                    'Decimals',
                    'Registry block',
                    'Reissuable',
                    'Metadata',
                    'Toll',
                  ],
                  ...rows.map((r) => [
                    r.name,
                    r.type,
                    ...(r.supply === null
                      ? ['', '', '', '', '', '']
                      : [
                          amount(r.supply),
                          String(r.units),
                          String(r.height),
                          ...[1, 2, 4].map((f) => (r.flags & f ? 'Yes' : 'No')),
                        ]),
                  ]),
                ])
              }
            >
              <Download />
            </button>
          </div>
        </div>
        {open && !open.includes('/asset/') && (
          <div class="ex-status">
            <a href={open}>
              Open{' '}
              {open.includes('/address/')
                ? 'address'
                : open.includes('/block/')
                  ? 'block'
                  : 'transaction'}{' '}
              <ArrowRight size={15} />
            </a>
          </div>
        )}
        <div class="ex-row ex-col">
          {field('name', 'Asset')}
          <span>Type</span>
          {field('supply', 'Supply')}
          {field('height', 'Block')}
        </div>
        {rows.slice(page * 12, page * 12 + 12).map((r) => (
          <div class="ex-row" key={r.name}>
            <Asset name={r.name} net={net} />
            <span class="ex-type">
              <Dot type={r.type} />
              {r.type}
            </span>
            <span class="ex-number">{r.supply === null ? '—' : amount(r.supply, true)}</span>
            {r.height ? <Height net={net} n={r.height} /> : <small>New</small>}
          </div>
        ))}
        {!rows.length && (
          <div class="ex-empty">
            <h3>No matching assets</h3>
            {assetOK(exact) && !index.names.has(exact) && (
              <a href={assetLink(net, exact)}>
                Look up {exact} on the node <ArrowRight size={14} />
              </a>
            )}
            <button class="link" onClick={() => set(initial)}>
              Clear filters
            </button>
          </div>
        )}
        <Pager
          total={rows.length}
          page={page}
          set={(p) => {
            apply({ page: p })
            document.querySelector('.ex-catalog')?.scrollIntoView({ block: 'start' })
          }}
        />
      </section>
      <aside class="ex-stack">
        <Distribution index={index} filter={filter} apply={apply} />
        <section class="panel side">
          <div class="between">
            <h2>{netName(net)} index</h2>
            <Box size={18} />
          </div>
          <div>
            <Pair label="Latest block">
              {tip && !offline ? (
                <Height net={net} n={tip.blocks} />
              ) : (
                <button class="link" onClick={retry}>
                  {offline ? 'Retry' : 'Connecting…'}
                </button>
              )}
            </Pair>
            <Pair label="Registry snapshot">
              <Height net={net} n={index.height} />
            </Pair>
          </div>
          <small>
            Supply and properties come from the snapshot. Open an asset for current data.
          </small>
          <button class="button secondary" disabled={sync === 'Checking…'} onClick={syncIndex}>
            <RefreshCw size={15} />
            {sync === 'Checking…' ? sync : 'Check for new assets'}
          </button>
          {sync && sync !== 'Checking…' && <small role="status">{sync}</small>}
        </section>
      </aside>
    </div>
  )
}

function Reference({ net, label, value }: { net: Net; label: string; value: string }) {
  return (
    <div class="ex-ref">
      <CopyBox label={label} value={value} />
      {isHash(value) ? (
        <a href={link(net, 'tx', value)}>
          Open transaction <ArrowRight size={14} />
        </a>
      ) : /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(value) ? (
        <External href={'https://ipfs.io/ipfs/' + value}>Open on IPFS</External>
      ) : null}
    </div>
  )
}
function HolderTable({ net, d }: { net: Net; d: Detail }) {
  const [batch, setBatch] = useState<{ rows: Holder[]; more: boolean }>()
  const [start, offset] = useState(0)
  const [q, set] = useState('')
  const load = useLoad(d.name + ':' + start, (s) => holders(net, d.name, start, s))
  useEffect(() => {
    if (!load.data) return
    const { rows, more } = load.data
    setBatch((old) => ({
      rows: [...(start && old ? old.rows.slice(0, start) : []), ...rows],
      more,
    }))
  }, [load.data])
  const list = useMemo(
    () =>
      [...new Map((batch?.rows || []).map((r) => [r.address, r])).values()].sort((a, b) =>
        descending(a.value, b.value),
      ),
    [batch],
  )
  const rows = list.filter((r) => r.address.toLowerCase().includes(q.trim().toLowerCase()))
  const total = atomic(d.amount)
  const partial = batch?.more || list.length !== batch?.rows.length
  return (
    <section class="panel">
      <div class="ex-title">
        <h2>
          Holders{' '}
          {batch && (
            <small>
              {pretty(list.length)}
              {partial ? ' loaded' : ''}
            </small>
          )}
        </h2>
        {batch && (
          <div class="ex-controls">
            <input
              class="ex-filter"
              placeholder="Filter addresses"
              aria-label="Filter holder addresses"
              value={q}
              onInput={(e) => set(e.currentTarget.value)}
            />
            <button
              class="icon"
              disabled={!rows.length}
              title="Export displayed holder list"
              aria-label="Export displayed holder list"
              onClick={() =>
                download('evrmore-' + net + '-holders' + (partial ? '-partial' : ''), [
                  ['Asset', 'Address', 'Amount', 'Share of supply'],
                  ...rows.map((h) => [d.name, h.address, amount(h.value), percent(h.value, total)]),
                ])
              }
            >
              <Download />
            </button>
          </div>
        )}
      </div>
      {partial && batch && (
        <div class="ex-note">
          Partial list. Search and ranking cover loaded addresses only. Shares use total issued
          supply.
        </div>
      )}
      {batch && (
        <>
          <div class="ex-dist ex-col">
            <span>Address</span>
            <span>Balance</span>
            <span>Share</span>
          </div>
          <Paged
            key={q}
            rows={rows}
            empty={q ? 'No matching loaded addresses.' : 'No indexed balances.'}
            render={(r) => (
              <div key={r.address} class="ex-dist">
                <Address net={net} id={r.address} focus={d.name} />
                <span class="ex-number">{amount(r.value, true)}</span>
                <span class="ex-share">
                  {percent(r.value, total)}
                  <svg width="64" height="4" viewBox="0 0 64 4" aria-hidden="true">
                    <rect width="64" height="4" rx="2" fill="#303540" />
                    <rect
                      width={total > 0n ? Math.min(64, Number((r.value * 6400n) / total) / 100) : 0}
                      height="4"
                      rx="2"
                      fill="#ffad38"
                    />
                  </svg>
                </span>
              </div>
            )}
          />
        </>
      )}
      {!load.data ? (
        <Status load={load} what="holders" />
      ) : batch?.more ? (
        <div class="ex-note">
          <button class="link" onClick={() => offset(batch.rows.length)}>
            Load more holders <Plus size={14} />
          </button>
        </div>
      ) : (
        list.length > 0 && (
          <div class="ex-note">Select an address to see its {d.name} transfers.</div>
        )
      )}
    </section>
  )
}
function Issue({ net, d, load }: { net: Net; d: Detail; load: Load<Origin | null> }) {
  return (
    <section class="panel side">
      <h2>Issuance</h2>
      <div>
        <Pair label={load.data ? 'Block' : 'Registry block'}>
          <Height net={net} n={load.data?.height ?? d.block_height} />
        </Pair>
        {load.data ? (
          <>
            <Pair label="Time">{date(load.data.time)}</Pair>
            {load.data.height !== d.block_height && (
              <small>
                The public index reports {pretty(d.block_height)}. The creation output is in block{' '}
                {pretty(load.data.height)}.
              </small>
            )}
            <Pair label="Transaction">
              <Hash net={net} id={load.data.id} />
            </Pair>
          </>
        ) : load.data === null ? (
          <p>
            This block has no matching creation output. The original transaction could not be
            identified.
          </p>
        ) : (
          <Status load={load} what="issue transaction" />
        )}
      </div>
    </section>
  )
}
function Transfers({ net, id, origin }: RecordProps & { origin: Origin }) {
  const [rows, set] = useState<Trace[]>([])
  const [busy, start] = useState(false)
  const [error, fail] = useState('')
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const done = new Set(rows.map((r) => r.id))
  const more = !rows.length || rows.some((r) => r.spends.some((s) => !done.has(s.id)))
  async function load() {
    if (controller.current) return
    const ac = new AbortController()
    controller.current = ac
    start(true)
    fail('')
    const list = [...rows]
    try {
      for (let i = 0; i < 5; i++) {
        const next = await traceStep(net, id, origin, list, ac.signal)
        if (!next || ac.signal.aborted) break
        list.push(next)
        set([...list])
      }
    } catch (e) {
      if (!ac.signal.aborted) fail(message(e))
    } finally {
      start(false)
      controller.current = null
    }
  }
  return (
    <section class="panel">
      <div class="ex-title">
        <h2>Transfer history {rows.length > 0 && <small>{pretty(rows.length)} loaded</small>}</h2>
        {busy ? (
          <button class="link" onClick={() => controller.current?.abort()}>
            Stop tracing
          </button>
        ) : (
          more && (
            <button class="link" onClick={load}>
              {error ? 'Retry' : rows.length ? 'Trace more' : 'Trace transfers'}{' '}
              <ArrowRight size={15} />
            </button>
          )
        )}
      </div>
      <div class="ex-note">
        Follow spent outputs from issuance, five transactions at a time. Totals include change.
        Separate reissues and missing spend links can leave gaps.
      </div>
      {rows.length > 0 && (
        <Paged
          rows={rows}
          render={(r) => (
            <div class="ex-flow" key={r.id}>
              <div class="between">
                <b>{r.action}</b>
                {r.height !== undefined && <Height net={net} n={r.height} />}
              </div>
              <div class="between">
                <Hash net={net} id={r.id} />
                <span class="ex-number">
                  {amount(r.total, true)} · {r.outputs} {r.outputs === 1 ? 'output' : 'outputs'}
                </span>
              </div>
            </div>
          )}
        />
      )}
      <div role="status">
        {busy ? (
          <div class="ex-note">Reading linked transactions…</div>
        ) : error ? (
          <div class="ex-note">{error}</div>
        ) : (
          !more && <div class="ex-note">No further linked spends reported by the node.</div>
        )}
      </div>
    </section>
  )
}
function Control({ net, id }: RecordProps) {
  const load = useLoad(id, (s) => holders(net, id + '!', 0, s))
  const owner = load.data?.rows[0]
  return (
    <section class="panel side">
      <h2>Ownership token</h2>
      <small>{id}! · Current holder</small>
      {owner ? (
        <Address net={net} id={owner.address} focus={id + '!'} />
      ) : load.data ? (
        <small>No indexed holder.</small>
      ) : (
        <Status load={load} what="owner" />
      )}
    </section>
  )
}
function Restrictions({ net, id }: RecordProps) {
  const load = useLoad(id, (s) => policy(net, id, s))
  return (
    <section class="panel side">
      <h2>Transfer rules</h2>
      {load.data ? (
        <div>
          <Pair label="Verifier">{load.data.expression}</Pair>
          <Pair label="Globally frozen">{load.data.frozen ? 'Yes' : 'No'}</Pair>
        </div>
      ) : (
        <Status load={load} what="rules" />
      )}
    </section>
  )
}
function Tags({ net, id }: RecordProps) {
  const load = useLoad(id, (s) => tagged(net, id, s))
  return (
    <section class="panel">
      <div class="ex-title">
        <h2>Tagged addresses {load.data && <small>{pretty(load.data.length)}</small>}</h2>
      </div>
      {load.data ? (
        <Paged
          rows={load.data}
          render={(a) => (
            <div class="ex-item">
              <Address net={net} id={a} />
            </div>
          )}
        />
      ) : (
        <Status load={load} what="tags" />
      )}
    </section>
  )
}
function Related({ net, id, index }: { net: Net; id: string; index: Load<Registry> }) {
  const [q, set] = useState('')
  const children = useMemo(
    () => index.data?.rows.filter((r) => related(id, r.name)) || [],
    [index.data, id],
  )
  if (!index.data) return <Status load={index} what="related assets" />
  if (!children.length) return null
  return (
    <section class="panel">
      <div class="ex-title">
        <h2>
          Related assets <small>{pretty(children.length)}</small>
        </h2>
        {children.length > 12 && (
          <input
            class="ex-filter"
            placeholder="Filter related assets"
            aria-label="Filter related assets"
            value={q}
            onInput={(e) => set(e.currentTarget.value)}
          />
        )}
      </div>
      <Paged
        key={q}
        rows={children.filter((v) => v.name.toUpperCase().includes(q.toUpperCase()))}
        render={(r) => (
          <div class="ex-item" key={r.name}>
            <Asset name={r.name} net={net} />
            <small>{r.type}</small>
          </div>
        )}
      />
    </section>
  )
}
function AssetPage({ app, id, index }: { app: AppState; id: string; index: Load<Registry> }) {
  const { net } = app
  const load = useLoad(id, (s) => detail(net, id, s))
  const d = load.data
  const issued = useLoad(d ? id : '', (s) => issuance(net, d!, s))
  const type = kind(id),
    parent = parentOf(id)
  const offers = app.offers.filter((o) => o.coin.asset === id)
  const toll = !!(d?.toll_address || (d?.toll_amount && atomic(d.toll_amount)))
  const canTrade = tradable(id) && !toll
  const snapshot = useMemo(
    () => (load.error ? index.data?.rows.find((row) => row.name === id) : undefined),
    [load.error, index.data, id],
  )
  return (
    <>
      <div class="ex-name">
        <Token name={id} />
        <div>
          <small>
            {type} asset
            {parent && (
              <>
                {' '}
                · <a href={assetLink(net, parent)}>{parent}</a>
              </>
            )}
          </small>
          <h1>{id}</h1>
        </div>
      </div>
      {d ? (
        <div class="ex-grid">
          <div class="ex-stack">
            <section class="panel side">
              <h2>Asset details</h2>
              <div class="ex-facts">
                <div>
                  <small>Issued supply</small>
                  <b>{fmt(d.amount)}</b>
                </div>
                <div>
                  <small>Decimal places</small>
                  <b>{d.units}</b>
                </div>
                <div>
                  <small>Reissuable</small>
                  <b>{d.reissuable ? 'Yes' : 'No'}</b>
                </div>
              </div>
              {d.ipfs_hash && (
                <Reference label="Metadata reference" value={d.ipfs_hash} net={net} />
              )}
              {d.permanent_ipfs_hash && (
                <Reference label="Permanent reference" value={d.permanent_ipfs_hash} net={net} />
              )}
              {!d.ipfs_hash && !d.permanent_ipfs_hash && (
                <small>No metadata reference on record.</small>
              )}
              {(toll || !!d.remintable || (d.burned_total && atomic(d.burned_total) > 0n)) && (
                <div>
                  {toll && (
                    <>
                      <Pair label="Transfer toll">
                        {d.toll_amount ? fmt(d.toll_amount) + ' EVR' : '—'}
                      </Pair>
                      {addressOK(net, d.toll_address) && (
                        <Pair label="Toll receiver">
                          <Address net={net} id={d.toll_address} />
                        </Pair>
                      )}
                      <Pair label="Toll can change">{d.toll_amount_mutability ? 'Yes' : 'No'}</Pair>
                      <Pair label="Receiver can change">
                        {d.toll_address_mutability ? 'Yes' : 'No'}
                      </Pair>
                    </>
                  )}
                  <Pair label="Remintable">{d.remintable ? 'Yes' : 'No'}</Pair>
                  {d.burned_total && <Pair label="Total burned">{fmt(d.burned_total)}</Pair>}
                  {d.currently_burned && (
                    <Pair label="Currently burned">{fmt(d.currently_burned)}</Pair>
                  )}
                  {d.reminted_total && <Pair label="Reminted">{fmt(d.reminted_total)}</Pair>}
                </div>
              )}
              <small>
                Names and external content do not establish identity or value. Opening IPFS shares
                your request with a third-party gateway.
              </small>
            </section>
            <HolderTable net={net} d={d} />
            {issued.data && <Transfers net={net} id={id} origin={issued.data} />}
            {type === 'Qualifier' && <Tags net={net} id={id} />}
            <Related net={net} id={id} index={index} />
          </div>
          <aside class="ex-stack">
            <Issue net={net} d={d} load={issued} />
            {['Root', 'Subasset', 'Restricted'].includes(type) && (
              <Control net={net} id={type === 'Restricted' ? parent : id} />
            )}
            {type === 'Restricted' && <Restrictions net={net} id={id} />}
            <section class="panel side">
              <h2>Peer offers</h2>
              {offers.map((o) => (
                <button
                  class="link"
                  key={o.raw}
                  onClick={() => app.open({ type: 'sale', sale: o })}
                >
                  {amount(o.coin.value, true)} for {amount(o.price, true)} EVR{' '}
                  <ArrowRight size={14} />
                </button>
              ))}
              {!offers.length && (
                <small>
                  {canTrade
                    ? 'No offers for this asset in your session.'
                    : 'This asset is available for viewing only.'}
                </small>
              )}
              {canTrade && (
                <button
                  class="button secondary"
                  onClick={() => app.act({ type: 'sell', asset: id })}
                >
                  <Plus size={16} />
                  Create sell offer
                </button>
              )}
            </section>
          </aside>
        </div>
      ) : (
        <>
          {snapshot && snapshot.supply !== null && (
            <section class="panel side">
              <h2>Registry snapshot · block {pretty(index.data!.height)}</h2>
              <div class="ex-facts">
                <div>
                  <small>Supply at snapshot</small>
                  <b>{amount(snapshot.supply, true)}</b>
                </div>
                <div>
                  <small>Decimal places</small>
                  <b>{snapshot.units}</b>
                </div>
                <div>
                  <small>Reissuable</small>
                  <b>{snapshot.flags & 1 ? 'Yes' : 'No'}</b>
                </div>
              </div>
              <small>
                Live details and holders are unavailable. This snapshot may be out of date.
              </small>
              <button class="link" onClick={() => app.open({ type: 'network' })}>
                Network &amp; providers <ArrowRight size={15} />
              </button>
            </section>
          )}
          <Status load={load} what="asset details" />
          {snapshot && <Related net={net} id={id} index={index} />}
        </>
      )}
    </>
  )
}
function ActivityRows({ net, rows }: { net: Net; rows: Activity[] }) {
  return (
    <Paged
      rows={rows}
      empty="No indexed transactions."
      render={(v) => (
        <div class="ex-item" key={v.id}>
          <Hash net={net} id={v.id} />
          {v.height !== undefined && <Height net={net} n={v.height} />}
          {v.change !== undefined ? (
            <span class={'ex-number' + (v.change > 0n ? ' green' : '')}>
              {v.change > 0n ? '+' : ''}
              {amount(v.change, true)}
            </span>
          ) : (
            <a aria-label={'Open transaction ' + v.id} href={link(net, 'tx', v.id)}>
              <ChevronRight size={16} />
            </a>
          )}
        </div>
      )}
    />
  )
}
function AddressPage({ net, id, focus }: RecordProps & { focus?: string }) {
  const load = useLoad(id, (s) => portfolio(net, id, s))
  const tx = useLoad(id + (focus || ''), (s) => activity(net, id, focus, s))
  const [query, set] = useState('')
  const [all, show] = useState(false)
  const evr = load.data?.find((v) => v.name === 'EVR')
  const assets =
    load.data?.filter(
      (v) =>
        v.name !== 'EVR' &&
        (all || v.balance !== 0n) &&
        v.name.toUpperCase().includes(query.toUpperCase()),
    ) || []
  return (
    <>
      <h1>Address</h1>
      <section class="panel side">
        <CopyBox label="Public address" value={id} />
        {load.data ? (
          <div class="ex-facts">
            <div>
              <small>EVR balance</small>
              <b>{amount(evr?.balance ?? 0n, true)}</b>
            </div>
            <div>
              <small>Assets held</small>
              <b>{pretty(load.data.filter((v) => v.name !== 'EVR' && v.balance > 0n).length)}</b>
            </div>
            <div>
              <small>EVR received</small>
              <b>{amount(evr?.received ?? 0n, true)}</b>
            </div>
          </div>
        ) : (
          <Status load={load} what="balances" />
        )}
      </section>
      <div class="ex-columns">
        <section class="panel">
          <div class="ex-title">
            <h2>
              {focus ? 'Asset activity' : 'Transactions'}{' '}
              {tx.data && <small>{pretty(tx.data.length)}</small>}
            </h2>
            {focus && <a href={link(net, 'address', id)}>Show all</a>}
          </div>
          {focus && (
            <div class="ex-item">
              {focus === 'EVR' ? <b>EVR</b> : <Asset name={focus} net={net} />}
              <small>Net change</small>
            </div>
          )}
          {tx.data ? (
            <ActivityRows net={net} rows={tx.data} />
          ) : (
            <Status load={tx} what="transactions" />
          )}
        </section>
        <section class="panel">
          <div class="ex-title">
            <h2>Balances</h2>
            <input
              class="ex-filter"
              aria-label="Filter balances"
              placeholder="Filter balances"
              value={query}
              onInput={(e) => set(e.currentTarget.value)}
            />
          </div>
          <div class="ex-item">
            <small>Choose a balance to see activity</small>
            <button class="link" onClick={() => show(!all)}>
              {all ? 'Hide zero' : 'Include zero'}
            </button>
          </div>
          {load.data && (
            <>
              <div class="ex-item">
                <b>EVR</b>
                <a class="ex-id" href={link(net, 'address', id, 'EVR')}>
                  {amount(evr?.balance ?? 0n, true)} <ChevronRight size={14} />
                </a>
              </div>
              <Paged
                key={query + all}
                rows={assets}
                render={(a) => (
                  <div key={a.name} class="ex-item">
                    <Asset name={a.name} net={net} />
                    <a
                      class="ex-id"
                      aria-label={'Activity for ' + a.name}
                      href={link(net, 'address', id, a.name)}
                    >
                      {amount(a.balance, true)} <ChevronRight size={14} />
                    </a>
                  </div>
                )}
                empty="No matching assets."
              />{' '}
            </>
          )}
        </section>
      </div>
    </>
  )
}

function BlockPage({ net, id }: RecordProps) {
  const load = useLoad(id, (s) => block(net, id, s))
  const b = load.data
  const [q, set] = useState('')
  if (!b) return <Status what="block" load={load} />
  return (
    <>
      <div class="between">
        <h1>Block {pretty(b.height)}</h1>
        <div class="ex-controls">
          {isHash(b.previousblockhash) && (
            <a href={link(net, 'block', b.previousblockhash)}>
              <ChevronLeft size={16} />
              Previous
            </a>
          )}
          {isHash(b.nextblockhash) && (
            <a href={link(net, 'block', b.nextblockhash)}>
              Next <ChevronRight size={16} />
            </a>
          )}
        </div>
      </div>
      <div class="ex-grid">
        <div class="ex-stack">
          <section class="panel side">
            <CopyBox label="Block hash" value={b.hash} />
            <CopyBox label="Merkle root" value={b.merkleroot} />
          </section>
          <section class="panel">
            <div class="ex-title">
              <h2>
                Transactions <small>{pretty(b.tx.length)}</small>
              </h2>
              <input
                placeholder="Filter transaction IDs"
                class="ex-filter"
                aria-label="Filter transaction IDs"
                value={q}
                onInput={(e) => set(e.currentTarget.value)}
              />
            </div>
            <ActivityRows
              key={q}
              net={net}
              rows={b.tx.filter((id) => id.includes(q.toLowerCase())).map((id) => ({ id }))}
            />
          </section>
        </div>
        <section class="panel side">
          <h2>Block details</h2>
          <div>
            <Pair label="Timestamp">{date(b.time)}</Pair>
            <Pair label="Confirmations">{pretty(b.confirmations)}</Pair>
            <Pair label="Size">{pretty(b.size)} bytes</Pair>
            <Pair label="Transactions">{pretty(b.tx.length)}</Pair>
          </div>
        </section>
      </div>
    </>
  )
}
function TransactionPage({ net, id }: RecordProps) {
  const load = useLoad(id, (s) => transaction(net, id, s))
  const t = load.data
  if (!t) return <Status what="transaction" load={load} />
  return (
    <>
      <h1>Transaction</h1>
      <section class="panel side">
        <CopyBox label="Transaction ID" value={id} />
        <div class="ex-facts">
          <div>
            <small>Block</small>
            <b>
              {t.blockhash ? (
                <a href={link(net, 'block', t.blockhash)}>
                  {t.height === undefined ? shorten(t.blockhash) : pretty(t.height)}
                </a>
              ) : (
                'Unconfirmed'
              )}
            </b>
          </div>
          <div>
            <small>Confirmations</small>
            <b>{pretty(t.confirmations ?? 0)}</b>
          </div>
          <div>
            <small>Fee</small>
            <b>{t.fee !== undefined && t.fee >= 0n ? amount(t.fee, true) + ' EVR' : '—'}</b>
          </div>
        </div>
        <div class="between">
          <small>{date(t.time)}</small>
          <small>{pretty(t.hex.length / 2)} bytes</small>
        </div>
      </section>
      <div class="ex-columns">
        <section class="panel">
          <div class="ex-title">
            <h2>
              Inputs <small>{pretty(t.inputs.length)}</small>
            </h2>
          </div>
          <Paged
            rows={t.inputs}
            render={(r, i) => (
              <div class="ex-flow" key={i}>
                {r.id ? (
                  <>
                    <div class="between">
                      <a href={link(net, 'tx', r.id)}>
                        <ArrowLeft size={14} />
                        {shorten(r.id)}:{r.index}
                      </a>
                      <span class="ex-number">
                        {r.value !== undefined && r.value > 0n
                          ? amount(r.value, true) + ' EVR'
                          : 'View input'}
                      </span>
                    </div>
                    {r.address && <Address net={net} id={r.address} />}
                  </>
                ) : (
                  <b>Coinbase</b>
                )}
              </div>
            )}
          />
        </section>
        <section class="panel">
          <div class="ex-title">
            <h2>
              Outputs <small>{pretty(t.outputs.length)}</small>
            </h2>
          </div>
          <Paged
            rows={t.outputs}
            render={(r) => (
              <div class="ex-flow" key={r.index}>
                <div class="between">
                  <small>
                    #{r.index} · {r.type}
                  </small>
                  {r.spent && (
                    <a href={link(net, 'tx', r.spent)}>
                      Spent by {shorten(r.spent)} <ArrowRight size={14} />
                    </a>
                  )}
                </div>
                <div class="between">
                  {r.asset ? <Asset net={net} name={r.asset} /> : <b>EVR</b>}
                  <span class="ex-number">
                    {r.asset
                      ? r.quantity !== undefined
                        ? amount(r.quantity, true)
                        : '—'
                      : amount(r.value, true)}
                  </span>
                </div>
                {r.address && <Address net={net} id={r.address} />}
                <details>
                  <summary>Output script</summary>
                  <code>{r.script}</code>
                </details>
              </div>
            )}
          />
        </section>
      </div>
      <details class="panel ex-raw">
        <summary>Raw transaction</summary>
        <CopyBox label="Transaction hex" value={t.hex} />
      </details>
    </>
  )
}
export function Explorer({ app, hash, tip, offline, retry }: Props) {
  const net = app.net
  const { page, id, focus } = route(net, hash)
  const landing = page === 'registry'
  const [filter, set] = useState<Filter>(initial)
  const [q, query] = useState('')
  const [updated, setUpdated] = useState<Registry>()
  const [rev, reload] = useState(0)
  const load = useLoad(landing || page === 'asset' ? net : '', (s) => registry(net, s))
  const index = updated ? { ...load, data: updated } : load
  useEffect(() => {
    query('')
    const before = document.title
    const label =
      page === 'asset'
        ? id
        : page === 'registry'
          ? 'Asset explorer'
          : page === 'block'
            ? 'Block ' + (id.length > 12 ? shorten(id) : id)
            : page === 'tx'
              ? 'Transaction'
              : page === 'address'
                ? 'Address'
                : 'Explorer'
    document.title = label + ' · ' + netName(net) + ' · Manticore Asset Exchange'
    return () => {
      document.title = before
    }
  }, [hash])
  return (
    <div class="wrap explorer">
      {landing ? (
        <div class="between">
          <h1>Asset explorer</h1>
          {tip && !offline ? (
            <a class="ex-tip" href={link(net, 'block', tip.blocks)}>
              <i class="online" />
              {netName(net)} · {pretty(tip.blocks)}
            </a>
          ) : (
            <button class="link" onClick={retry}>
              {offline ? 'Retry node' : 'Connecting…'}
            </button>
          )}
        </div>
      ) : (
        <div class="between">
          <a href={home(net)}>
            <ArrowLeft size={16} />
            Asset explorer
          </a>
          <div class="ex-controls">
            <Share key={hash} />
            <button
              class="icon"
              aria-label="Refresh record"
              onClick={() => {
                reload((v) => v + 1)
                retry()
              }}
            >
              <RefreshCw />
            </button>
          </div>
        </div>
      )}
      <SearchBar
        key={hash}
        net={net}
        landing={landing}
        names={index.data?.names || new Set()}
        value={landing ? filter.query : q}
        browse={(value) => {
          set({ ...initial, query: value })
          location.hash = home(net)
        }}
        onChange={(value) => (landing ? set({ ...filter, page: 0, query: value }) : query(value))}
      />
      {landing ? (
        index.data ? (
          <Catalog
            net={net}
            index={index.data}
            filter={filter}
            set={set}
            updated={setUpdated}
            tip={tip}
            offline={offline}
            retry={retry}
          />
        ) : (
          <Status load={load} what="registry" />
        )
      ) : (
        <div class="ex-stack" key={hash + '@' + rev}>
          {page === 'asset' ? (
            <AssetPage app={app} id={id} index={index} />
          ) : page === 'address' ? (
            <AddressPage net={net} id={id} focus={focus} />
          ) : page === 'block' ? (
            <BlockPage net={net} id={id} />
          ) : page === 'tx' ? (
            <TransactionPage net={net} id={id} />
          ) : (
            <div class="ex-status">
              Invalid link or wrong network. Check the address and selected network.
            </div>
          )}
        </div>
      )}
      <small class="ex-foot">
        Registry searches run in your browser. Record lookups use your selected provider. Check
        amounts in Core before trading.
      </small>
    </div>
  )
}
