# Manticore Asset Exchange 0.2.0

**Community beta · December 14, 2026**

[Open Testnet](https://manticore-asset-exchange.pages.dev/#testnet) · [Deployed source](https://github.com/ManticoreTechnologies/manticore-exchange/tree/88b81fad3978bca2bdbbeeacb551de1e28eea494) · [Release checksums](https://github.com/ManticoreTechnologies/manticore-exchange/blob/88b81fad3978bca2bdbbeeacb551de1e28eea494/docs/SHA256SUMS)

Manticore Technologies invites the Evrmore community to try a direct exchange between two wallets. The seller offers a whole asset output for a fixed EVR price. The buyer adds the payment and receives the asset in the same transaction. Both parties review and sign in Evrmore Core. Manticore charges no exchange fee. Network fees apply.

**Please use Testnet and disposable wallets.** Mainnet is accessible and involves real money. This build has not been independently audited. The public two-wallet check has verified sign-in, balances and session cleanup. Funded public Testnet settlement and cancellation are pending. We are inviting testing and source review at this stage.

## What changed

- The app recognizes Core 2.0’s upgraded issuance and reissue records and checks current toll metadata before trade. Toll-bearing assets remain unsupported.
- The browser checks the network genesis, chain freshness, parent transactions, unspent outputs and pending spends. It verifies the seller’s payment, asset delivery, change, fee and signatures before submission.
- Closing a review during the final input checks stops that submission. If the node fails to acknowledge a submission, the app shows the transaction ID and a status check. Look up the ID in Core before considering a retry.
- Opening the Testnet link keeps the tab on Testnet through reloads. Reloading still ends the signed-in session. The app removes offer data from the visible address bar.
- The optional [local verifier](review.md) uses your own Core node and the terms you supply. It runs outside the browser with no npm dependencies and cannot sign or broadcast.
- Cloudflare serves a static build. Its content security policy pins the executable script by SHA-384. The app has no account service, analytics, browser database, custodial wallet or central order book. Public RPC operators, relays and infrastructure providers can observe network activity. Transactions are public.

## What we verified

| Environment | Result |
| --- | --- |
| Protocol and network tests | 21 checks passed, covering challenges, replay, malformed inputs, amounts, ownership, wrong networks, fees, pending spends and receipt consistency. |
| Isolated Core chains | Core 1.1 and 2.0 passed a two-wallet exchange of 300 MAPLE for 25 EVR, cancellation, stale-fill rejection and transfers. The 2.0 run exercised both sides of the asset upgrade. |
| Browser tests with isolated Core | Chromium, Firefox and WebKit passed direct offers, simulated relay discovery, review dismissal, lost broadcast reply, cancellation, receipt recovery, fractional token transfer, EVR send and sign-out. Mobile layouts were exercised at phone width. |
| Public Cloudflare deployment | All eight files matched the release manifest. Security headers were checked on the live site and [versioned deployment](https://05997062.manticore-asset-exchange.pages.dev/#testnet). |
| Public Testnet | Two independent wallet files signed different site challenges in Chrome. Both loaded the intended address through the public service and signed out cleanly. No public trade or on-chain cancellation is claimed in this report. |

The browser relies on a public RPC provider for availability and chain state. Verify payment and confirmations in your own synced Core wallet. A valid offer has **no automatic expiry**. Anyone with a copy can fill it. Closing the tab, stopping announcements or signing out cannot revoke it. Spend the original output to yourself to cancel and check which transaction confirms first.

## Help test the release

1. [Open the Testnet exchange](https://manticore-asset-exchange.pages.dev/#testnet) and check the network in both Core and the website. Keep your keys, wallet file and recovery phrase out of the browser.
2. [Reproduce the two-wallet check](testnet.md) or [verify the production bytes](verification.md). Compare the transaction you decode in Core with the lot, total payment, destination, change and fee you intended.
3. [Report a usability problem](https://github.com/ManticoreTechnologies/manticore-exchange/issues) with your browser, Core version, network and steps. For a security concern, use the [private reporting instructions](../SECURITY.md). Never post wallet backups, live offers, signatures, passwords or private keys.

The software is [MIT licensed](../LICENSE). Manticore Technologies maintains the [asset-exchange branch](https://github.com/ManticoreTechnologies/manticore-exchange/tree/asset-exchange).
