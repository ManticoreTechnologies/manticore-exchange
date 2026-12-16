# Manticore Asset Exchange 0.4.0

**Wallet balances and provider health · Community beta · December 15, 2026**

[Open Testnet](https://manticore-asset-exchange.pages.dev/#testnet) · [Explore Testnet](https://manticore-asset-exchange.pages.dev/#explorer/test) · [Set up Local Core](providers.md) · [Verify the build](verification.md)

A successful sign-in could still leave a blank balance when the public Evrmore node stopped answering. Testnet now retries failed reads using Manticore's indexed Testnet node. The wallet shows the source and block height for its last successful lookup. It distinguishes an unavailable balance from a confirmed zero.

## What changed

- Open **Network & providers** from the network name, **Read provider** or **Balance source** to see connection status, block height, latency and recent errors. Use **Retry balance** without signing in again.
- Read your own indexed Core node on either network with the optional [local bridge](providers.md). Public fallback is off in this mode. A disconnected local node stops reads.
- Explore registry data during a provider outage. Asset records can show the snapshot block, supply, precision, reissuance flag and related names. Live ownership and trading checks still require a responding node. The [0.3.0 registry anchors](release-0.3.0.md) are unchanged.
- Review the read path before sharing an address. Both public providers may see Testnet queries. Mainnet uses Evrmore's public endpoint or your own node. The hosted Manticore index serves Testnet only.

## Trading

Core still holds the keys and signs transactions. Manticore's index and the local bridge are read-only. If the review uses a read-only connection, **Broadcast from Core** provides the final command after signature verification. Inspect the transaction independently and submit it once in Core. Check the transaction ID there before retrying any uncertain submission. A signed offer can be filled by anyone who obtains it until the offered output is spent.

## Verification and limits

The release tests covered failed balance reads, chain disagreement, local isolation, origin and method restrictions, cancellation, exact quantities and the Worker relay. Two isolated wallets completed a mined atomic exchange, cancellation and transfers on Core regtest. Separate disposable Core wallets signed in on the public Testnet preview. Read-only checks matched funded Testnet outputs and the live asset record. No public swap was submitted during these release checks.

The public Mainnet endpoint returned HTTP 521 during preview testing. The browser displayed the labeled snapshot. Mainnet live reads still depend on the upstream provider or a synced Local Core. A registry snapshot cannot establish a spendable balance.

This beta has no independent security audit. Rehearse on Testnet and [verify proposed transactions in Core](review.md). The [funded public Testnet settlement procedure](testnet.md) remains separate.

[Source](../README.md) · [Checksums](SHA256SUMS) · [Previous release](release-0.3.0.md)
