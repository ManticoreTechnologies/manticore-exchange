# Manticore Asset Exchange 0.3.0

**Evrmore asset explorer · Community beta · December 14, 2026**

[Explore mainnet](https://manticore-asset-exchange.pages.dev/#explorer/main) · [Explore Testnet](https://manticore-asset-exchange.pages.dev/#explorer/test) · [Verify the build](verification.md) · [Checksums](SHA256SUMS)

Browse Evrmore assets without connecting a wallet. Start with [MANTICORE](https://manticore-asset-exchange.pages.dev/#explorer/main/asset/MANTICORE), open its creation transaction and follow the asset to a holder. Each record has a link you can share. The marketplace, wallet outputs and transaction receipts also link into the explorer.

## What you can inspect

- Search names locally and sort by name, supply or block. Filter root assets, subassets, unique assets, qualifiers, restricted assets and message channels. Narrow results by reissuance, metadata or transfer tolls.
- Inspect an asset's precision, issued supply, metadata references, related names, ownership token, eligible peer offers and public holders. Where available, inspect qualifier tags, transfer rules, freeze status, tolls, burned quantities and reminting.
- Select a holder for that address's net changes by transaction. Open its full balance list or switch to another asset. An address can represent many people and a person can control multiple addresses.
- Open a block, move to adjacent blocks, or inspect transaction inputs, outputs, scripts, confirmations and raw bytes. **Trace transfers** follows up to five linked transactions per click. The totals include change. This view follows the original outputs and can miss independent reissues or spends the node omits.
- Export filtered rows as CSV. Holder lists load 1,000 addresses at a time. When only some are loaded, ranking, search and export cover those addresses. Shares use the live reported supply. Balances can change across page requests.

## Data coverage

| Network | Snapshot anchor | Names | Live lookup |
| --- | ---: | ---: | --- |
| Mainnet | 2,152,909 | 28,874 | [SATORI](https://manticore-asset-exchange.pages.dev/#explorer/main/asset/SATORI) |
| Testnet | 1,750,406 | 59,127 | [EVRLIGHT_DEMO#EvrLight](https://manticore-asset-exchange.pages.dev/#explorer/test/asset/EVRLIGHT_DEMO%23EvrLight) |

The registry contains all names returned during the release scan. **Check for new assets** compares the network's current name list with this snapshot. Newly discovered rows have blank supply and property fields until the next snapshot. Open an asset to request its current record. A second scan at heights 2,153,250 and 1,750,747 returned the same rows on both networks.

Six records had an empty block hash and a height that did not identify their creation. We followed ownership-token history and checked matching creation outputs in the blocks below. The browser checks the candidate transaction ID again when opening each record. The source preserves the reported heights for comparison.

| Network | Asset | Reported height | Creation block | Transaction |
| --- | --- | ---: | ---: | --- |
| Mainnet | IMS | 32,660 | 1,308,973 | [83fb7bf8…](https://manticore-asset-exchange.pages.dev/#explorer/main/tx/83fb7bf8760034b5ecd317eb8bee2af75bac89957b3ef1251cce9706c833bf3c) |
| Mainnet | RBHZ | 32,660 | 14,191 | [4d0ab314…](https://manticore-asset-exchange.pages.dev/#explorer/main/tx/4d0ab314b0811b1f1a8a7eb1c194db99b15f9b5f939345ce41a345f68c0decbb) |
| Mainnet | SATORI | 21,933 | 33,177 | [df745a3e…](https://manticore-asset-exchange.pages.dev/#explorer/main/tx/df745a3ee1050a9557c3b449df87bdd8942980dff365f7f5a93bc10cb1080188) |
| Mainnet | SAT0RINET | 22,013 | 891,453 | [bd1d7649…](https://manticore-asset-exchange.pages.dev/#explorer/main/tx/bd1d7649092e390def537ddd18dc3970bc973acb61f5a5dfcde5b6f086a1e9bb) |
| Mainnet | EVRCASH/YELLOW | 22,013 | 930,130 | [ddcd99b2…](https://manticore-asset-exchange.pages.dev/#explorer/main/tx/ddcd99b2cdb550012b1dac3a9445019980547971d7457d655207c9239d661abd) |
| Testnet | NEUBTRINO_DEFI | 21,921 | 1,077,002 | [e8adcc1f…](https://manticore-asset-exchange.pages.dev/#explorer/test/tx/e8adcc1faf694880c070d926981a635a3abe7f214f7d7c237ae35eac7d8c8966) |

## Privacy and safety

The browser downloads the selected network's registry on demand. Search text stays in the tab while filtering. The public RPC service can see record lookups and network metadata. Cloudflare can see static file requests. Record links use URL fragments, which may remain in browser history. External IPFS content loads only when you follow a link to a third-party gateway. Asset names, metadata and holders do not establish issuer identity or value.

The explorer requires no signing, private key or account. This beta has no independent security audit. Trading still uses the [existing Core verification process](review.md) and excludes unsupported assets. Funded public Testnet settlement remains a separate [verification task](testnet.md). Please use Testnet for trade rehearsals.

[Previous release](release-0.2.0.md) · Maintained by Manticore Technologies under the [MIT license](../LICENSE).
