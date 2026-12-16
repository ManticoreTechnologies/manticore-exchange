# Manticore Asset Exchange

[Explore assets](https://manticore-asset-exchange.pages.dev/#explorer/main) · [Practice on Testnet](https://manticore-asset-exchange.pages.dev/#testnet) · [Open the exchange](https://manticore-asset-exchange.pages.dev/) · [Architecture](docs/architecture.md) · [Security](SECURITY.md) · [Verify a build](docs/verification.md)

A lightweight browser companion to [Evrmore Core](https://evrmorecoin.org/). Explore named assets, inspect one wallet address and trade an exact asset lot for EVR. A buyer and seller settle in one native transaction. Manticore operates the static interface and maintains this source under the [MIT license](LICENSE).

**[0.4.0 community beta](docs/release-0.4.0.md).** Use Testnet to rehearse. This release has not had an independent security audit. Check your proposed transaction against [your own Core node](docs/review.md). A signed offer is executable by anyone who obtains it. Never paste a recovery phrase, private key, wallet password, wallet file or RPC credentials into this application.

## Checking a balance

Choose the network in the top bar. **My wallet** shows confirmed outputs at the signed-in address. Select **Balance source** to see the data provider and check its connection. On Testnet, failed public reads can retry through Manticore's indexed node. Either network can use the [optional read-only Local Core bridge](docs/providers.md). A dash means the lookup is pending or unavailable. A zero is a result for that address only.

## Explore without a wallet

Open the [mainnet](https://manticore-asset-exchange.pages.dev/#explorer/main) or [Testnet](https://manticore-asset-exchange.pages.dev/#explorer/test) explorer. Press `/` to search by name, address, transaction ID, block height or block hash. Use `block:123` to distinguish a height from a numbered asset and `tx:` to force a transaction lookup.

Start with [MANTICORE](https://manticore-asset-exchange.pages.dev/#explorer/main/asset/MANTICORE). Follow the issue transaction, inspect the current holder, open a related asset or choose **Trace transfers**. You can filter and export registry or holder rows as CSV. The [explorer guide](docs/release-0.3.0.md) explains where the data comes from and how to check incomplete histories.

## First trade

1. Sync Core. Choose Testnet in the site and the corresponding network in Core. Use a receiving address with confirmed funds. The buyer needs EVR for the purchase and network fee.
2. Select **Sign in**. Copy the entire challenge to **File → Sign message** in Core and return the signature. Reloading ends the session. An address proves control of one key, without revealing the rest of the wallet.
3. Select **Create offer**, choose an asset output and set its total price. To split a lot, send part to yourself and wait for confirmation. Compare the decoded inputs, destinations, amount and fee with your own wallet before signing.
4. Keep a copy of the offer link. Give it directly to a buyer or opt into an announcement to public peers. The link is transferable. Closing the tab or disconnecting does not cancel the sale.
5. A buyer opens the offer, verifies its details, signs the finished transaction in Core and chooses whether to broadcast. Verify confirmations independently in Core. A timeout after broadcast leaves the result uncertain.
6. To cancel, sign in with the original address and reopen the link. Choose **Cancel by reclaiming this output**, verify and sign the transfer back to the same address. A competing fill can clear first. Check which spend confirmed.

The wallet view includes balances, receive QR, EVR and asset sends, transaction history and receipts. Native named assets can represent tickets, memberships, collectibles and other rights. A name alone offers no assurance about an issuer, redemption or value.

## What runs where

| Component | Responsibility |
| --- | --- |
| Browser tab | Verify signed messages and transactions, construct payments, search, show offers and hold temporary state |
| Evrmore Core | Hold wallet keys, sign and independently inspect transactions |
| Evrmore public nodes | Answer chain queries and optionally broadcast signed transactions |
| Manticore Testnet index | Relay selected public chain reads to an indexed Testnet node over an outbound connector |
| Optional local bridge | Read a synced node on the same device through a fixed loopback port |
| Optional Nostr relays | Forward signed sale announcements to online peers |
| Cloudflare Pages | Serve static files, fonts and integrity manifests |
| Manticore Technologies | Maintain and review source, publish releases and document risks |

No application accounts, backend order book, analytics, cookies, browser databases, saved signatures or wallet service. Cloudflare can process network metadata. Public providers can observe address queries. Only the public Evrmore endpoint receives in-app broadcasts. Read-only reviews use manual submission in Core. Public relays can retain announcements. Transactions are public on chain. See [data flows and trust boundaries](docs/architecture.md).

## Scope

- Current evergreen browsers with HTTPS, Web Crypto randomness, BigInt and native dialogs. Signatures can be copied between devices. Full signing requires access to Core.
- Standard P2PKH addresses, ordinary root assets, subassets and compatible unique names. No restricted, qualifier, owner or toll-bearing offers. Unsupported classes need a compatible wallet.
- Fixed-price asset-for-EVR sales, one output per lot, no exchange fee, no automatic expiry. One public announcement per tab. Peer discovery is best effort.
- The marketplace has a small sample and a live prefix lookup limited to 40 results. Explorer searches the full release snapshot locally. Choose **Check for new assets** for names issued since the snapshot. Listing an asset in Explorer says nothing about offer availability.
- No portfolio valuation, private buyer restrictions, account recovery, fiat service, escrow, automated exchange, smart contract or off-chain balance.

## Run locally

Use Node 24 with npm and Python 3 for the preview server.

```sh
git clone --single-branch --branch asset-exchange https://github.com/ManticoreTechnologies/manticore-exchange.git
cd manticore-exchange
npm ci --ignore-scripts
npm test
npm run build
npm run preview
```

Open [localhost](http://127.0.0.1:4173/). The preview server is local only and does not process Cloudflare headers. Use the network selector before entering an address. No private environment variables are required. See the [verification guide](docs/verification.md) for full-node and browser scenarios or [reproduce the public Testnet check](docs/testnet.md) with two disposable wallets.

## Maintenance

The release branch is `asset-exchange`. Earlier branches are historical work and do not supply the deployed app. Manticore Technologies maintains this branch. See [contributing](CONTRIBUTING.md) for technical review expectations. The software is MIT licensed. Third-party notices ship at [NOTICE.txt](https://manticore-asset-exchange.pages.dev/NOTICE.txt). The Manticore name and logo identify the official interface. The software license does not grant trademark rights.
