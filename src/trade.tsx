import { ProviderSettings } from './Providers.tsx'
import { providers } from './providers.ts'
import { link } from './explorer.ts'
import { useEffect, useState } from 'preact/hooks'
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-preact'
import {
  amount,
  assetData,
  authenticate,
  challenge,
  check,
  createSale,
  fromCore,
  parseAmount,
  p2pkh,
  ref,
  serialize,
  spend,
  tradable,
  verifySale,
  verifySigned,
  type Coin,
  type Plan,
  type Sale,
} from './evr.ts'
import { broadcast, checkCoins, inspect, metadata, status, UncertainBroadcast } from './network.ts'
import { readLink, shareLink } from './peers.ts'
import {
  Button,
  CopyBox,
  ErrorText,
  External,
  Note,
  Pair,
  QR,
  Token,
  netName,
  shorten,
  source,
  useTask,
  type Action,
  type AppState,
  type Dialog,
} from './ui.tsx'

type Props = { app: AppState }
export function SignIn({ app, next }: Props & { next?: Action }) {
  const [address, setAddress] = useState(''),
    [proof, setProof] = useState<ReturnType<typeof challenge>>(),
    [sig, setSig] = useState('')
  const { run, error, fail } = useTask()
  const [clock, tick] = useState(Date.now())
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const seconds = proof ? Math.max(0, Math.ceil((proof.expires - clock) / 1000)) : 0
  function start() {
    void run(async () => {
      check(!!window.isSecureContext, 'Use a secure HTTPS origin.')
      setSig('')
      tick(Date.now())
      setProof(challenge(address.trim(), app.net, location.origin))
    })
  }
  return (
    <>
      {!proof ? (
        <>
          <p>
            Use a receiving address from <strong>Evrmore Core</strong>. This tab will show the
            balance of that address only.
          </p>
          <label>
            Wallet address
            <input
              autoComplete="off"
              spellcheck={false}
              placeholder={app.net === 'main' ? 'E…' : 'm… or n…'}
              value={address}
              onInput={(e) => setAddress(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') start()
              }}
            />
          </label>
          <p class="fine">
            Verification happens in this tab.{' '}
            {providers[app.net].local
              ? 'Balance checks use only your local bridge.'
              : app.net === 'test'
                ? 'Evrmore and Manticore may receive your address for balance checks.'
                : 'Evrmore receives your address for balance checks.'}{' '}
            The session ends on reload or after 15 minutes idle.
          </p>
          <ErrorText error={error} />
          <Button onClick={start} disabled={!address.trim()}>
            Create challenge <ArrowRight size={17} />
          </Button>
          <External href="https://evrmorecoin.org/">Get the official wallet</External>
        </>
      ) : (
        <>
          <p>
            In Core, open <strong>File → Sign message</strong>. Choose {shorten(proof.address)},
            paste this entire message, then sign.
          </p>
          <CopyBox label="Sign-in message" value={proof.message} description="Copy challenge" />
          <div class="between">
            <small>
              {seconds
                ? 'Expires in ' +
                  Math.floor(seconds / 60) +
                  ':' +
                  String(seconds % 60).padStart(2, '0')
                : 'Challenge expired'}
            </small>
            <button
              class="link"
              onClick={() => {
                setProof(undefined)
                setSig('')
                fail('')
              }}
            >
              Start over
            </button>
          </div>
          <label>
            Signature
            <textarea
              autoComplete="off"
              spellcheck={false}
              rows={3}
              maxLength={140}
              value={sig}
              onInput={(e) => setSig(e.currentTarget.value)}
              placeholder="Paste the Base64 signature from Core"
            />
          </label>
          <ErrorText error={error} />
          <Button
            disabled={!seconds || !sig}
            onClick={() =>
              run(async () => app.login(authenticate(proof, sig, location.origin, app.net), next))
            }
          >
            <ShieldCheck size={17} /> Verify and sign in
          </Button>
        </>
      )}
      <p class="fine">
        Never enter a seed phrase, private key, wallet file or password here. Signing this message
        cannot spend funds.
      </p>
    </>
  )
}
export function ImportOffer({ app, initial }: Props & { initial?: string }) {
  const [value, set] = useState(initial || '')
  const { run, busy, error } = useTask()
  return (
    <>
      <p>
        Paste a link or a partially signed sale from another wallet. The browser checks the
        signature and looks up the original transaction with Evrmore.
      </p>
      <label>
        Offer link or transaction hex
        <textarea
          spellcheck={false}
          rows={4}
          value={value}
          maxLength={1600}
          onInput={(e) => set(e.currentTarget.value)}
          placeholder="Paste a Manticore offer"
        />
      </label>
      <ErrorText error={error} />
      <Button
        busy={busy}
        disabled={!value}
        onClick={() =>
          run(async () => {
            const sale = await inspect(app.net, readLink(value, app.net))
            app.save(sale)
            app.open({ type: 'sale', sale })
          })
        }
      >
        Verify offer
      </Button>
    </>
  )
}
function Terms({ sale }: { sale: Sale }) {
  return (
    <div class="summary">
      <div class="assetline">
        <Token name={sale.coin.asset} />
        <strong>{sale.coin.asset}</strong>
      </div>
      <Pair label="Entire lot">{amount(sale.coin.value, true)} units</Pair>
      <Pair label="Total price">{amount(sale.price, true)} EVR</Pair>
      <Pair label="Seller">{sale.coin.address}</Pair>
      <Pair label="Output">{ref(sale.coin)}</Pair>
    </div>
  )
}
export function Offer({ app, sale }: Props & { sale: Sale }) {
  const mine = sale.coin.address === app.account
  const [show, set] = useState(false)
  const { run, busy, error } = useTask()
  const link = shareLink(location.origin, app.net, sale.raw)
  return (
    <>
      <Terms sale={sale} />
      <div class="positive">
        <ShieldCheck size={17} /> Maker signature verified
      </div>
      <Note>
        Anyone with this offer can fill it while the output is unspent. It has no automatic expiry.
        A copied offer can still be filled after you stop sharing.
      </Note>
      {mine ? (
        <>
          <CopyBox label="Direct offer link" description="Copy offer link" value={link} />
          <p class="fine">
            Save this link to reopen the offer after you leave. This tab is the only place Manticore
            keeps a copy.
          </p>
          <button class="link" onClick={() => set(!show)}>
            {show ? 'Hide QR code' : 'Show QR code'}
          </button>
          {show && <QR value={link} />}
          {app.shared === sale.raw ? (
            <>
              <Button secondary onClick={() => app.share(null)}>
                Stop announcing
              </Button>
              <small>
                {app.acks
                  ? 'Relay accepted the last announcement.'
                  : 'Waiting for a relay to accept this offer.'}
              </small>
            </>
          ) : (
            <>
              <p class="fine">
                Announcing exposes your address, price and asset to public Nostr relays. Operators
                may retain messages. Only one offer per tab can be announced at a time.
              </p>
              <Button
                busy={busy}
                onClick={() =>
                  run(async () => {
                    await checkCoins(app.net, [sale.coin])
                    app.share(sale)
                  })
                }
              >
                Announce publicly
              </Button>
            </>
          )}
          <ErrorText error={error} />
          <Button
            secondary
            onClick={() => app.act({ type: 'send', reclaim: true, coin: sale.coin })}
          >
            Cancel by reclaiming this output
          </Button>
        </>
      ) : (
        <>
          <p>
            The swap sends this exact lot to your signed-in address and pays the seller in one
            transaction. Verify the asset independently before proceeding.
          </p>
          <Button onClick={() => app.act({ type: 'accept', sale })}>
            {app.account ? 'Review purchase' : 'Sign in to buy'} <ArrowRight size={16} />
          </Button>
        </>
      )}
    </>
  )
}
type Trade = Exclude<Action, { type: 'receive' }>
export function Compose({ app, action }: Props & { action: Trade }) {
  const { account, net, coins } = app
  const maker = action.type === 'sell',
    buy = action.type === 'accept',
    send = action.type === 'send',
    reclaim = send && !!action.reclaim
  const assets = (coins || []).filter(
    (c) => tradable(c.asset) && (!maker || !action.asset || action.asset === c.asset),
  )
  const [selected, select] = useState(send && action.coin ? ref(action.coin) : '')
  const coin = assets.find((c) => ref(c) === selected)
  const [to, dest] = useState(reclaim ? account : '')
  const [qty, setQty] = useState(reclaim && action.coin ? amount(action.coin.value) : '')
  const [plan, setPlan] = useState<Plan>(),
    [signed, setSigned] = useState(''),
    [ready, approve] = useState('')
  const [reviewed, review] = useState(false)
  const [manualOnly, setManualOnly] = useState(false)
  const useCore = manualOnly || providers[net].local || providers[net].active !== 'public'
  const [uncertain, setUncertain] = useState(false)
  const { busy, error, run, fail } = useTask()
  const prepare = () =>
    run(async () => {
      check(coins, 'Load this address first.')
      let p: Plan
      if (maker) {
        check(coin, 'Choose the asset output you want to sell.')
        p = createSale(coin, parseAmount(qty), net)
      } else if (buy) {
        check(
          action.sale.coin.address !== account,
          'This offer is yours. Open it under Peer offers to reclaim the output.',
        )
        p = spend(coins, account, net, { sale: action.sale })
      } else {
        check(!selected || coin, 'Selected output is unavailable. Refresh your balance.')
        p2pkh(to.trim(), net)
        const value = parseAmount(qty, coin ? (await metadata(net, coin.asset)).units : 8)
        p = spend(coins, account, net, { to: to.trim(), asset: coin, value })
      }
      const checkedBy = await checkCoins(net, p.coins)
      setManualOnly(checkedBy !== 'public' || app.balanceSource !== 'public')
      setPlan(p)
    })
  if (!coins && !plan)
    return (
      <>
        <p>{app.balanceError || 'Checking your address…'}</p>
        {app.balanceError && (
          <>
            <Button onClick={app.refresh}>Retry</Button>
            <Button secondary onClick={() => app.open({ type: 'network' })}>
              Network &amp; providers
            </Button>
          </>
        )}
      </>
    )
  if (!plan)
    return (
      <>
        {buy ? (
          <Terms sale={action.sale} />
        ) : (
          <>
            {maker && (
              <p>
                List one complete asset output. To sell less, first send that amount to yourself and
                wait for confirmation.
              </p>
            )}
            {reclaim ? (
              <Note>
                Reclaiming transfers the entire lot back to your own address. A buyer can still win
                the race until your reclaim confirms.
              </Note>
            ) : null}
            {!reclaim && (
              <label>
                {maker ? 'Asset and lot size' : 'Send from'}
                <select
                  disabled={busy}
                  value={selected}
                  onChange={(e) => {
                    select(e.currentTarget.value)
                    setQty('')
                    fail('')
                  }}
                >
                  <option value="" disabled={maker}>
                    {maker
                      ? 'Select an asset output'
                      : 'EVR · ' +
                        amount(
                          (coins || [])
                            .filter((c) => c.asset === 'EVR')
                            .reduce((s, c) => s + c.value, 0n),
                          true,
                        ) +
                        ' available'}
                  </option>
                  {assets.map((c) => (
                    <option key={ref(c)} value={ref(c)}>
                      {c.asset} · {amount(c.value, true)} · {c.txid.slice(0, 7)}:{c.index}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {maker && !assets.length ? (
              <p class="fine">
                There are no eligible outputs for this selection at your signed-in address. Only
                confirmed standard transfers, issuances and unique assets are supported.
              </p>
            ) : null}
            {send && !reclaim && (
              <label>
                Recipient address
                <input
                  disabled={busy}
                  autoComplete="off"
                  spellcheck={false}
                  value={to}
                  onInput={(e) => dest(e.currentTarget.value)}
                  placeholder="Evrmore address"
                />
              </label>
            )}
            {reclaim ? (
              <Pair label="Reclaim">
                {qty} {coin?.asset}
              </Pair>
            ) : (
              <label>
                {maker ? 'Total price for the lot in EVR' : 'Amount in ' + (coin?.asset || 'EVR')}
                <input
                  disabled={busy}
                  inputMode="decimal"
                  value={qty}
                  onInput={(e) => setQty(e.currentTarget.value)}
                  maxLength={22}
                  placeholder="0.00"
                />
              </label>
            )}
          </>
        )}
        {maker && (
          <Note>
            Signing creates a binding, public-fillable sale. The buyer pays the network fee. You can
            cancel only by spending this output first.
          </Note>
        )}
        {!maker && (
          <p class="fine">
            Have EVR at this same address for the network fee. Change goes back to this address.
          </p>
        )}
        <ErrorText error={error} />
        <Button
          busy={busy}
          onClick={prepare}
          disabled={(maker && !coin) || (!buy && !qty) || (send && !to)}
        >
          {busy ? 'Checking inputs…' : 'Review transaction'} <ArrowRight size={16} />
        </Button>
      </>
    )
  const raw = serialize(plan.tx)
  function describe(out: Plan['tx']['outputs'][number]) {
    const owner = out.script.startsWith(p2pkh(account, net))
      ? account
      : buy
        ? action.sale.coin.address
        : to.trim()
    const lot = out.value ? { value: out.value, name: 'EVR' } : assetData(out.script)
    return amount(lot.value) + ' ' + lot.name + ' → ' + owner
  }
  const signing = 'signrawtransaction ' + raw + (maker ? ' null null "SINGLE|ANYONECANPAY"' : '')
  const id = ready ? verifySigned(plan, ready, net) : ''
  return (
    <>
      <div class="summary">
        {buy && (
          <Pair label="Receive">
            {amount(action.sale.coin.value, true)} {action.sale.coin.asset}
          </Pair>
        )}
        {maker && (
          <Pair label="Sell">
            {amount(plan.coins[0].value, true)} {plan.coins[0].asset}
          </Pair>
        )}
        <Pair label={maker ? 'Receive' : buy ? 'Pay seller' : 'Send'}>
          {buy
            ? amount(action.sale.price, true) + ' EVR'
            : qty + ' ' + (maker ? 'EVR' : coin?.asset || 'EVR')}
        </Pair>
        <Pair label={maker ? 'Payout address' : 'Recipient'}>
          {buy ? action.sale.coin.address : maker ? account : to.trim()}
        </Pair>
        {!maker && <Pair label="Network fee">{amount(plan.fee)} EVR</Pair>}
        <Pair label="Exchange fee">0 EVR</Pair>
      </div>
      {!ready ? (
        <>
          {net === 'main' && (
            <Note>
              Mainnet uses real funds. This beta has not been independently audited. Practice on
              Testnet first.
            </Note>
          )}
          <p>
            In the Core debug console, decode first. Check every input, amount and destination
            against your wallet, including change to {shorten(account)}. Stop if anything differs.{' '}
            <a
              class="link"
              href={source + '/docs/review.md'}
              target="_blank"
              rel="noopener noreferrer"
            >
              Verify with your own node
            </a>
          </p>
          <details>
            <summary>Check inputs and outputs</summary>
            {plan.coins.map((c, i) => (
              <Pair label={'Input ' + i} key={ref(c)}>
                {amount(c.value)} {c.asset} · {ref(c)}
              </Pair>
            ))}
            {plan.tx.outputs.map((o, i) => (
              <Pair key={i} label={'Output ' + i}>
                {describe(o)}
              </Pair>
            ))}
          </details>
          <CopyBox
            label="1. Decode in Core"
            value={'decoderawtransaction ' + raw}
            description="Copy decode command"
          />
          <label class="choice">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => review(e.currentTarget.checked)}
            />
            I verified these terms and outputs in Core.
          </label>
          {reviewed && (
            <>
              {maker && (
                <Note>
                  This signature lets any buyer take this entire output for the specified payment.
                  Do not publish it unless you agree.
                </Note>
              )}
              <CopyBox label="2. Sign in Core" value={signing} description="Copy signing command" />
              <label>
                3. Signed transaction
                <textarea
                  autoComplete="off"
                  spellcheck={false}
                  rows={3}
                  value={signed}
                  onInput={(e) => setSigned(e.currentTarget.value)}
                  maxLength={25000}
                  placeholder="Paste Core’s signing result or signed hex"
                />
              </label>
              <ErrorText error={error} />
              <Button
                busy={busy}
                disabled={!signed}
                onClick={() =>
                  run(async () => {
                    const hex = fromCore(signed)
                    verifySigned(plan, hex, net, maker)
                    if (maker) {
                      const sale = verifySale(plan.coins[0], hex, net)
                      await checkCoins(net, plan.coins)
                      app.save(sale)
                      app.open({ type: 'sale', sale })
                    } else approve(hex)
                  })
                }
              >
                {maker ? 'Verify and create offer' : 'Verify signed transaction'}
              </Button>
            </>
          )}
          <button
            class="link"
            disabled={busy}
            onClick={() => {
              setPlan(undefined)
              review(false)
              setSigned('')
              fail('')
            }}
          >
            Edit transaction
          </button>
        </>
      ) : (
        <>
          <div class="positive">
            <CheckCircle2 size={18} /> All signatures and outputs verified locally
          </div>
          <CopyBox value={id} label="Transaction ID" />
          <Note>
            {useCore
              ? 'This review uses a read-only connection. Submit the verified transaction once in Core.'
              : 'Broadcasting sends this transaction to the public Evrmore node.'}{' '}
            If the result is uncertain, check this ID in Core before retrying.
          </Note>
          <ErrorText error={error} />
          {uncertain ? (
            <Button onClick={() => app.open({ type: 'receipt', id })}>
              Check transaction status
            </Button>
          ) : (
            <>
              {!useCore && (
                <Button
                  busy={busy}
                  onClick={() =>
                    run(async () => {
                      try {
                        await broadcast(net, ready, plan, account, app.active)
                      } catch (e) {
                        if (e instanceof UncertainBroadcast) {
                          setUncertain(true)
                          app.spent(plan.coins)
                        }
                        throw e
                      }
                      app.spent(plan.coins)
                      app.open({ type: 'receipt', id })
                    })
                  }
                >
                  Broadcast on {netName(net)}
                </Button>
              )}
              {!busy && (
                <details open={useCore}>
                  <summary>Broadcast from Core</summary>
                  <CopyBox value={'sendrawtransaction ' + ready} label="Use only once" />
                  <button class="link" onClick={() => app.open({ type: 'receipt', id })}>
                    Check transaction
                  </button>
                </details>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
export function Receipt({ app, id }: Props & { id: string }) {
  const [n, set] = useState<number>()
  const { run, error, busy } = useTask()
  const reload = () =>
    run(async () => {
      set(undefined)
      set(await status(app.net, id))
      app.refresh()
    })
  useEffect(() => {
    void reload()
  }, [])
  return (
    <>
      <CopyBox label="Transaction ID" value={id} />
      <a href={link(app.net, 'tx', id)}>View in explorer</a>
      <Pair label="Confirmations">{n ?? 'Unknown'}</Pair>
      <p>
        {n
          ? 'The selected provider reports this transaction in a block. Confirm the ID and amounts in your own Core wallet.'
          : 'Wait for confirmation in Core before treating payment as final.'}
      </p>
      <ErrorText error={error} />
      <Button busy={busy} onClick={reload}>
        Check again
      </Button>
    </>
  )
}
export function Content({ app, d }: Props & { d: Dialog }) {
  switch (d.type) {
    case 'login':
      return <SignIn app={app} next={d.next} />
    case 'import':
      return <ImportOffer app={app} initial={d.initial} />
    case 'sale':
      return <Offer app={app} sale={d.sale} />
    case 'accept':
    case 'sell':
    case 'send':
      return <Compose app={app} action={d} />
    case 'receipt':
      return <Receipt app={app} id={d.id} />
    case 'receive':
      return (
        <>
          <p>
            Send {netName(app.net)} EVR or native assets to this address. Check the address in your
            own Core wallet before sharing.
          </p>
          <QR value={app.account} />
          <CopyBox value={app.account} label="Receive address" />
        </>
      )
    case 'network':
      return (
        <>
          <p>
            Changing networks clears this tab’s wallet session and local offers. Shared offers
            remain fillable on their original network.
          </p>
          {(['main', 'test'] as const).map((n) => (
            <Button key={n} secondary={n !== app.net} onClick={() => app.switchNet(n)}>
              {netName(n)} {app.net === n ? ' · Current' : ''}
            </Button>
          ))}
          <ProviderSettings app={app} />
        </>
      )
    case 'peers':
      return (
        <>
          <p>
            Connect directly to <strong>relay.damus.io</strong> and <strong>nos.lol</strong> to
            listen for signed offers. Each announcement is checked with Evrmore before it appears.
          </p>
          <p>
            These independent relays can see your IP address and subscriptions. They may log
            messages even when asked to discard them. Listening does not publish your wallet
            address.
          </p>
          <Button
            onClick={() => {
              app.connect(true)
              app.open(null)
            }}
          >
            Connect to relays
          </Button>
          <Button secondary onClick={() => app.open({ type: 'import' })}>
            Use a direct link
          </Button>
        </>
      )
    case 'guide':
      return (
        <>
          <p>
            Manticore connects two wallets. Your keys and every spending decision stay in Evrmore
            Core.
          </p>
          <details open>
            <summary>1. Sign in with Core</summary>
            <p>
              Use a synced Core wallet. Copy a receiving address and sign the short-lived message in
              File → Sign message. This proves control to your own tab. No account is created. Keep
              a little EVR at the same address for fees.
            </p>
          </details>
          <details>
            <summary>2. Sell a lot</summary>
            <p>
              Select a whole asset output and a total EVR price. Verify the raw transaction in Core
              before signing. Send the offer link directly or announce it to peers. Save a copy to
              reopen it later. Anyone who sees it can fill it.
            </p>
          </details>
          <details>
            <summary>3. Buy or cancel</summary>
            <p>
              Inspect the asset and seller. The buyer adds EVR inputs and receives the asset in one
              transaction. The seller cancels by spending the offered output to themselves first.
              Disconnecting or hiding a listing cannot invalidate a signature.
            </p>
          </details>
          <details>
            <summary>Privacy and verification</summary>
            <p>
              Cloudflare serves static files and can process connection metadata. No analytics,
              cookies, user database or server-side orders. Public reads may send your address to
              Evrmore and, on Testnet, Manticore. Local Core mode keeps RPC reads on this device.
              Only Evrmore’s public endpoint accepts in-app broadcasts. Peer discovery is optional.
              Clipboard, history and public ledger entries can persist.
            </p>
            <p>
              Catalog rows are public chain records. Asset names do not establish issuer identity or
              value. Confirm ownership and final settlement using your own node.
            </p>
          </details>
          <Note>
            Public beta. No independent security audit. Use Testnet first. Never paste a recovery
            phrase, password or key.
          </Note>
          <External href={source}>Review the source and threat model</External>
          <External href="https://evrmorecoin.org/">Evrmore wallet and documentation</External>
        </>
      )
    default:
      return null
  }
}
