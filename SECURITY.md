# Security and privacy

Manticore Technologies maintains the public beta on the asset-exchange branch. Report a concern privately to [dev@manticore.technology](mailto:dev@manticore.technology) with the affected commit, browser version, observed behavior and reproduction steps using disposable local test wallets. Never send private keys, passwords, recovery phrases, wallet backups, live signatures or working offer links.

## Before signing

Use a separate address for trading. Check the origin, network and address in your own wallet. Sign only the visible, short-lived sign-in message. Inspect each decoded transaction independently in Core. Use the [local read-only verifier](docs/review.md) to compare the transaction with your own terms. Check every funding outpoint, the exact lot, destination, change and fee. A raw signing prompt is a spending decision. Stop if any input is unfamiliar. Never paste a command that you do not understand.

A signed offer is like a publicly fillable limit order with a single lot and no deadline. A relay expiration is only a visibility hint. Cancellation requires a competing, confirmed spend of the offered output. Keep a copy of the link until you verify the outcome. Never rely on page closure, relay deletion or sign-out as cancellation.

## Controls and residual risks

| Risk | Mitigation and remaining exposure |
| --- | --- |
| Challenge replay | A fresh nonce, exact origin, network, address, expiry and used flag are checked locally. This proof confers no transaction authority. |
| Malicious quote or false quantity | Terms are derived from the signed transaction and the referenced parent. Verify the asset issuer independently. A valid name can still mislead. |
| RPC dishonesty | Parent hashes, amounts, scripts and spend signatures are checked locally. A single public proxy can lie about chain state, availability, metadata, history and confirmations. The browser is not a full consensus verifier. |
| Recipient substitution | Only the signed-in owner can receive the maker payout or buyer lot in supported sales. Signed responses must match the proposed inputs, outputs, fee, sequence and locktime. Inspect the proposal with a trusted wallet before authorizing it. |
| Provider failure | Testnet can restart a read on the Manticore index. Local Core mode disables public read fallback. Read-only providers cannot submit signed transactions. See [provider boundaries](docs/providers.md). |
| Local bridge | Loopback only, exact browser origin, limited request sizes, fixed read methods and parameters. Verify the bridge in an independent checkout. A compromised device can still access local resources. |
| Unwanted disclosure | No tracking libraries or application persistence. Provider logs, public transactions, RPC correlation, history, clipboard sync, browser extensions and relay archives remain possible. |
| Relay spam | Bounded messages, event signature verification, time window, per-tab limits and independent sale validation. Feed updates can be missed. |
| Compromised host or dependencies | Pinned packages, no third-party scripts, SRI, restrictive CSP, static hosting and reproducible checksums. A compromised site can replace its own HTML and hashes. Compare an independently reviewed checkout, or self-host. |
| Conflicting spends | Check mempool-visible unspent status and wait for confirmations. Neither successful validation nor broadcast acknowledgment guarantees final settlement. |

## Release posture

The release has no independent audit, formal verification or assurance for real-value trading. The isolated two-wallet regression and browser suites cover the intended standard transaction formats. Unusual scripts, new consensus features and wallet-specific signing behavior require additional review. Rehearse with disposable funds on Testnet.

If the hosted code is suspect, stop signing, compare the build with a trusted revision, inspect pending spends and open offers in Core and alert the maintainers. A site rollback cannot revoke a valid signature or reverse a confirmed transfer.
