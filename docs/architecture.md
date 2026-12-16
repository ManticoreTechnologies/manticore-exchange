# Architecture and protocol

## Product boundary

An offer is a seller-authorized partial native transaction. The browser assembles it from a confirmed asset output and a payout to that same owner. A buyer supplies the EVR, adds the exact asset transfer to their own address, and signs the complete transaction. There is no Manticore balance, escrow address, matching engine or settlement key.

```mermaid
flowchart TD
    Site["Cloudflare Pages"] -->|Static code| M["Seller tab"]
    Site -->|Static code| B["Buyer tab"]
    M <-->|"Review and sign"| MC["Seller Core wallet"]
    B <-->|"Review and sign"| BC["Buyer Core wallet"]
    M -->|"Offer fragment or QR"| B
    M -->|"Optional announcement"| R["Independent relays"]
    R -->|"Untrusted offer"| B
    M -->|"Check inputs"| N["Evrmore node"]
    B -->|"Check inputs and broadcast"| N
    N -->|"Validated transaction"| C["Evrmore chain"]
```

The diagram shows the public Evrmore path. The Pages build is static and contains no service worker, wallet RPC credentials or API keys. The [provider pool](../src/providers.ts) can restart a failed Testnet read on the standalone Manticore index. It can alternatively use a user-selected loopback bridge on either network. Both paths are read-only. See [providers and privacy](providers.md) for the origins and operating limits. The site never connects directly to Core's authenticated RPC interface.

A balance query checks the genesis, network, header gap, median time and best hash, then reads mempool spends, EVR outputs and asset outputs from a single source. It discards partial responses on failure. Switching to another source requires agreement with a recent prior block. Incoming data still needs independent verification. Changing read mode aborts outstanding requests and discards the active provider. The browser keeps only a local-mode flag and its network in the history entry alongside the normal URL. The wallet address is never added to this flag.

## Authority and persistence

| Item | Source and lifetime | What another party can see |
| --- | --- | --- |
| Seed, private keys, wallet unlock | Core only | Never requested by this site |
| Challenge | Browser-generated, 192 random bits, single use, five minutes | User and their signing wallet |
| Verified address | Memory for one tab until logout, network change, reload or idle expiry | Selected providers when fetching wallet data, or the local bridge in local mode |
| Balance, history, receipts | Provider queries, memory only | Public services can correlate IP and query, and can omit entries |
| Asset directory | Dated public registry sample in source, live prefix results on demand | Search prefix sent only on a chain search |
| Explorer registry | One integrity-checked snapshot per selected network, local filters and CSV generation | Static host sees the snapshot request. Checking for new names asks the node for the full list |
| Explorer records | Address, asset, block, transaction and optional spend lookups | Public nodes see queries. Record links use URL fragments, which may remain in browser history |
| External metadata | A plain reference and an optional link for recognized IPFS hashes | Opening the link contacts an independent gateway. The site never embeds or executes token content |
| Offer link | Raw signed partial after the URL fragment marker | Clipboard, history, link recipient and any software able to read the URL |
| Public listing | Optional ephemeral Nostr event, repeated while announcing | Relays, listeners and anyone they share with |
| Spend | Signed externally, optionally submitted to a public node | Network and public ledger |
| Site load | Request for static documents and assets | Hosting provider and network infrastructure can process standard request metadata |

The initial page checks the chain tip directly. An offer URL uses `/#offer=main.<hex>` or `/#offer=test.<hex>`. Browsers exclude the fragment from HTTP requests. The app removes it from the visible URL and waits for explicit inspection. Anyone may copy an offer and no protocol-level deadline exists. Direct delivery is independent of relay availability. Use a protected channel to limit initial disclosure.

## Explorer boundaries

The explorer uses a read-only set of RPC methods. Each request has a response size limit and timeout. Navigating away aborts outstanding lookups. A record refresh fetches the data again. Pages independently report missing issuer, holder and transaction data. A missing record cannot authorize a payment or fill an offer. A sell action enters the existing Core workflow with only an asset name.

The build decompresses two checked-in public registries and pins each file's SHA-256 digest in the application. The browser loads the selected registry on demand. Rows contain only the name, supply, precision, reported height and property flags. No wallet state or holder lists are bundled. The generator checks network, genesis, anchor hash and name coverage. The node can advance during enumeration. The starting block is an anchor for the scan. It cannot prove historical state at that block.

Missing block hashes are resolved by height. For a known incorrect height, the explorer checks the replacement block for a matching creation output and transaction ID. The release notes include all corrections. Transaction views recompute the ID from the raw bytes, compare input references and output scripts, and check common address and asset encodings. Transfer tracing walks spend pointers in small batches and requires each transaction to reference its predecessor. The index supplies the pointers, confirmations and input values. Missing branches, independent reissues, pruned history or stale data can leave gaps. Core remains the independent verification path.

## Sign-in and signing

The challenge includes the site origin, network, address, nonce, purpose and expiry. Core signs the exact string. Verification double-hashes the compact-size-prefixed Core message magic and UTF-8 text, recovers the secp256k1 key from the 65-byte compact signature, derives the correct Base58Check P2PKH address, and consumes the challenge. Both compressed and uncompressed Core message signatures are supported. This is a local display and consent boundary. A modified browser can bypass its own UI. Spend authority always comes from a valid transaction signature.

The user copies an independently decodable transaction to Core. The optional [local review tool](review.md) separately compares the proposed bytes with user-supplied terms and Core outputs. No browser extension, injected provider or remote signing RPC is required. The wallet UI uses a single address. No account-wide discovery, xpub, key export or arbitrary RPC input is present.

## Offer construction and validation

1. Fetch EVR and asset outputs using the address index. Preserve amounts as integers with eight decimal places and reject excess precision. Each offered lot is one confirmed asset outpoint.
2. Request the current output with mempool spends included. Fetch and hash the parent bytes, match the index, compare the exact locking script and verify its owner, asset tag, quantity and zero EVR value. Check the network and chain time before signing. A parent hash alone cannot prove inclusion or current spendability.
3. Build a version 2, locktime 0 transaction. Input 0 spends that exact lot and output 0 pays the seller the agreed EVR. Core signs with `SINGLE|ANYONECANPAY` (0x83). The app restricts the maker to this one-input, one-output shape. A wrong flag, missing output, changed recipient, different network or changed price fails verification.
4. A recipient imports only the signed hex. The browser derives terms from the original output and signed payment. A relay cannot choose a display quantity or address. Full transaction verification includes DER signature checks against the actual previous scripts.
5. The buyer adds confirmed EVR inputs, buyer change if large enough and one asset transfer for the entire quantity. The maker pair stays at position zero. Buyer signatures use `ALL` (0x01). The browser checks identical unsigned structure, the unchanged maker signature, every input signature and the locally calculated transaction ID.
6. The user may broadcast through Core or explicitly submit the final bytes through the public proxy. The browser rechecks signatures, conservation, parents, metadata, spend status, active review, chain freshness and network genesis before submitting. A separate mempool query checks for spends that might be missing from cached unspent-output data. A returned ID must match the local ID. A receipt checks the transaction bytes, transaction ID, reported block height, confirmation count and active block hash with the same provider. Core and network consensus resolve conflicting spends, including cancellation and simultaneous fills.

Amounts are bigint in transaction code. The fee estimate allows 140 bytes per unsigned legacy input and a change output at 1,050 atomic units per byte, capped at 0.05 EVR. Change below 1,000 atomic units becomes fee. Funding uses up to 16 large EVR outputs at the same address. The size estimate and cap can reject valid wallet combinations. No proceeds, platform fee or change are routed to Manticore.

## Discovery

The optional feed uses WSS to relay.damus.io and nos.lol. A disposable, tab-local Schnorr key authenticates transport messages only. The app uses ephemeral kind 24318 with a network-specific `t` tag, a requested 120-second expiration, signed partial hex as content and a 45-second refresh after rechecking spendability. A failed check pauses publication. These are application conventions. They do not extend or limit the validity of the Core signature.

The receiver caps frame length, checks timestamp, network, event hash and BIP340 signature, constrains verification frequency and separately looks up and validates the sale. The tab caps its offer list at 40 entries. Peers or operators can censor, replay, archive or flood announcements. An acknowledgment indicates relay acceptance only. Stopping publication leaves any copied partial valid. No global completeness or exclusivity guarantee exists.

## Failure modes

| Situation | Expected handling |
| --- | --- |
| RPC unavailable, mismatched chain or stale tip | Keep the public sample accessible, stop affected wallet operations, retry with a synced node |
| Missing parent, incorrect script, mismatched signed fields | Reject the order or signing response |
| Address indexed but a spend is pending | Mempool-aware output checks block preparation when the node sees the spend |
| Broadcast response lost | Retain the locally computed ID and check Core before retrying |
| Competing fills or reclamation | Only one confirmed spend can win. Check the actual transaction |
| Relay outage | Share the direct link or QR independently |
| Reorg or dishonest proxy | Verify confirmations with an independent synced node |
| Compromised site or browser | Stop signing, independently inspect possible exposure in Core and spend any still-open offered outputs if appropriate |

## Evolution

| Priority | Deliverable | Evidence needed before release |
| --- | --- | --- |
| 1 | Independent review of signing and privacy, reproducible release attestations | Third-party findings resolved and exact production bytes matched |
| 2 | Independent indexed Mainnet availability and Testnet uptime | Validate node operations, privacy and chain agreement before enabling additional hosted routes |
| 3 | Creator tools for ticket, membership and unique asset verification | Public testnet issuance, transfer, revocation and redemption scenarios with double-use tests |
| 4 | Toll-aware outputs, asset-for-asset exchange and richer listings | Network activation checks, version-specific fixture vectors and two-wallet settlement tests |
| 5 | Experimental EvrLight interoperability | Documented trust boundaries, delivery failure tests and independent review before handling real funds |

Roadmap items are separate from the current release. The application uses the native asset and transaction primitives available in Core. It does not implement a Lightning gateway, royalties, token gating or off-chain redemption.

## Primary references

- [Evrmore project and roadmap](https://evrmorecoin.org/)
- [Core at the tested revision](https://github.com/EvrmoreOrg/Evrmore/tree/0a7ba5aed4f322eaa54af2a11a7658ce6e4ab41b) including chainparams.cpp, validation.cpp, script/interpreter.cpp, assets/assets.cpp, rpc/rawtransaction.cpp and rpc/misc.cpp under src
- [Public RPC proxy](https://github.com/EvrmoreOrg/evrmore-rpc-proxy/tree/24aa21138c04b6478ad19fb16efad107adfb5e8b)
- [Nostr event and relay protocol](https://github.com/nostr-protocol/nips/blob/master/01.md) and [expiration tags](https://github.com/nostr-protocol/nips/blob/master/40.md)
- [Cloudflare Pages headers](https://developers.cloudflare.com/pages/configuration/headers/)
