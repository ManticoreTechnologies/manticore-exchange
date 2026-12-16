import { useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { Check, Copy, X, TriangleAlert, ArrowUpRight, LoaderCircle } from 'lucide-preact'
import { encode } from 'uqr'
import type { Coin, Sale } from './evr.ts'
import type { Asset, Net } from './network.ts'

export const source =
  'https://github.com/ManticoreTechnologies/manticore-exchange/tree/asset-exchange'
export const netName = (n: Net) => (n === 'main' ? 'Mainnet' : 'Testnet')
export const shorten = (a: string) => a.slice(0, 7) + '…' + a.slice(-6)
export const pretty = (v: string | number) =>
  String(v).replace(/^\d+/, (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ','))
export const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Could not complete this action.'
export type Action =
  | { type: 'sell'; asset?: string }
  | { type: 'accept'; sale: Sale }
  | { type: 'send'; coin?: Coin; reclaim?: boolean }
  | { type: 'receive' }
export type Dialog =
  | Action
  | { type: 'login'; next?: Action }
  | { type: 'import'; initial?: string }
  | { type: 'sale'; sale: Sale }
  | { type: 'asset'; asset: Asset }
  | { type: 'network' | 'guide' | 'peers' }
  | { type: 'receipt'; id: string }
export type AppState = {
  net: Net
  account: string
  coins: Coin[] | null
  balanceError: string
  balanceSource?: import('./providers.ts').Provider
  balanceHeight?: number
  useLocal: (v: boolean) => void
  retryNetwork: () => void
  active: () => boolean
  open: (d: Dialog | null) => void
  login: (a: string, next?: Action) => void
  signout: () => void
  refresh: () => void
  switchNet: (n: Net) => void
  connect: (v: boolean) => void
  joined: boolean
  connected: number
  acks: number
  shared: string
  share: (s: Sale | null) => void
  offers: Sale[]
  save: (s: Sale) => void
  spent: (coins: Coin[]) => void
  act: (a: Action) => void
}
export function useTask() {
  const [busy, set] = useState(false),
    [error, fail] = useState('')
  const lock = useRef(false)
  async function run(job: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    set(true)
    fail('')
    try {
      await job()
    } catch (e) {
      fail(message(e))
    } finally {
      lock.current = false
      set(false)
    }
  }
  return { busy, error, fail, run }
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <div class="error" role="alert">
      <TriangleAlert size={17} />
      {error}
    </div>
  ) : null
}
export function Button({
  busy,
  children,
  onClick,
  disabled = false,
  secondary = false,
}: {
  busy?: boolean
  children: ComponentChildren
  onClick: () => void
  disabled?: boolean
  secondary?: boolean
}) {
  return (
    <button
      class={'button wide ' + (secondary ? 'secondary' : 'primary')}
      disabled={disabled || busy}
      onClick={onClick}
    >
      {busy ? <LoaderCircle size={18} class="spin" /> : null}
      {children}
    </button>
  )
}
export function CopyBox({
  value,
  description = 'Copy',
  label,
}: {
  value: string
  description?: string
  label?: string
}) {
  const [done, set] = useState(''),
    r = useRef<HTMLTextAreaElement>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      set('Copied')
    } catch {
      r.current?.select()
      set('Select and copy manually')
    }
    setTimeout(() => set(''), 1800)
  }
  return (
    <div class="copybox">
      {label && <label>{label}</label>}
      <div class="copyarea">
        <textarea
          ref={r}
          aria-label={label || description}
          readOnly
          rows={Math.min(4, Math.max(1, Math.ceil(value.length / 43)))}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button class="icon" title={description} aria-label={description} onClick={copy}>
          {done === 'Copied' ? <Check /> : <Copy />}
        </button>
      </div>
      {done && <small role="status">{done}</small>}
    </div>
  )
}
export function QR({ value }: { value: string }) {
  const { size, data } = encode(value, { border: 4, ecc: 'M' })
  return (
    <svg
      class="qr"
      aria-label="QR code"
      role="img"
      viewBox={'0 0 ' + size + ' ' + size}
      shape-rendering="crispEdges"
    >
      <rect fill="white" width={size} height={size} />
      <path
        fill="black"
        d={data
          .map((row, y) => row.map((v, x) => (v ? 'M' + x + ' ' + y + 'h1v1h-1z' : '')).join(''))
          .join('')}
      />
    </svg>
  )
}
export function External({ href, children }: { href: string; children: ComponentChildren }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children} <ArrowUpRight size={14} />
    </a>
  )
}
export function Modal({
  title,
  close,
  children,
  net,
}: {
  title: string
  close: () => void
  children: ComponentChildren
  net: Net
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current!
    d.showModal()
    document.body.classList.add('locked')
    return () => {
      d.close()
      document.body.classList.remove('locked')
    }
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-labelledby="dialog-title"
    >
      <div class="sheet">
        <header>
          <div>
            <div class="kicker">Evrmore · {netName(net)}</div>
            <h2 id="dialog-title">{title}</h2>
          </div>
          <button class="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  )
}
export function Token({ name }: { name: string }) {
  let seed = 7
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) >>> 0
  const shape = Array.from({ length: 15 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const x = i % 3,
      y = Math.floor(i / 3)
    if (seed < 1950000000 && i !== 7) return ''
    return 'M' + x + ' ' + y + 'h1v1h-1zM' + (4 - x) + ' ' + y + 'h1v1h-1z'
  }).join('')
  return (
    <span
      class={
        'token t' +
        (name === 'EVRUS'
          ? 0
          : name === 'SATORI'
            ? 1
            : name.startsWith('MANTICORE')
              ? 2
              : 3 + (seed % 6))
      }
      aria-hidden="true"
    >
      <svg viewBox="0 0 5 5">
        <path d={shape} fill="currentColor" fill-rule="nonzero" />
      </svg>
    </span>
  )
}
export function Pair({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="pair">
      <span>{label}</span>
      <strong>{children}</strong>
    </div>
  )
}
export function Note({ children }: { children: ComponentChildren }) {
  return (
    <div class="note">
      <TriangleAlert size={16} />
      <span>{children}</span>
    </div>
  )
}
