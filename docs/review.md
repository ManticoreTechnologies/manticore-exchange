# Check a transaction against your own wallet

A compromised website could show a harmless summary and copy different transaction bytes. Use [review.mjs](../review.mjs) from a separately verified checkout on the machine running Core. This optional check works without npm packages. It never signs or broadcasts and it never asks for your private key.

1. Use Node 24 and a fully synced, trusted Core node. Keep wallet RPC on loopback. Put `evrmore-cli` on your PATH or set `EVR_BIN` to its directory. If needed set `EVR_DATADIR`, `EVR_WALLET` and `EVR_PORT` locally.
2. Write your own `intent.json` from the terms you agreed to. Get the exact asset output ID from your own node. An outpoint is the transaction ID followed by a colon and the numeric output index. Check the recipient by a separate trusted channel. Ignore any proposed intent file supplied by a counterparty.
3. Save the complete **1. Decode in Core** field in `unsigned.txt` as plain text. Never execute text from an untrusted page in a shell. Use only the decode command or the unsigned hex for this check.
4. Run `node review.mjs intent.json < unsigned.txt` from the checkout in a POSIX shell or Command Prompt. In PowerShell use `Get-Content -Raw unsigned.txt | node review.mjs intent.json`.
5. Compare every printed input and the amounts against Core. Only if you agree, use the signing command printed by the local tool in that same Core wallet. A maker signature can sell the entire output indefinitely. Never send a working signature to support. Send a signed purchase or transfer through Core if you prefer to keep the final transaction out of the website.

## Example of a buyer’s intent on Testnet

Replace every placeholder. The price covers the entire lot. Decimal amounts are strings. The fee limit is in EVR.

```json
{
  "network": "test",
  "action": "buy",
  "owner": "YOUR_TESTNET_ADDRESS",
  "recipient": "SELLER_TESTNET_ADDRESS",
  "asset": "MAPLE",
  "quantity": "300",
  "price": "25",
  "outpoint": "ISSUANCE_OR_TRANSFER_TXID:3",
  "maxFee": "0.01"
}
```

| Action | Required terms in addition to network and owner |
| --- | --- |
| `sell` | Asset, entire quantity, outpoint and total EVR price. Omit recipient. |
| `buy` | Asset, entire quantity, outpoint, seller as recipient and total EVR price. |
| `reclaim` | Asset, entire quantity and outpoint. Omit recipient. |
| `send` | Asset, quantity and recipient. Include outpoint for an asset. Use `EVR` for a coin send. |

Use network `test` for rehearsals. The `main` setting addresses real funds. Optional `maxFee` defaults to the app ceiling of 0.05 EVR. A seller authorizes a partial transaction with no seller fee. The buyer adds funding inputs and pays the network fee.

The script calls only local read methods. It checks network identity and freshness, wallet ownership, unspent and mature inputs, the exact lot, toll eligibility, input flags, expected output scripts, change and fee. It has a separate implementation from the browser. It relies on the selected Core node and local environment. Core and the exchange perform signature checks. This script alone cannot verify a counterparty’s identity, future settlement, wallet integrity or asset value. Keep intent and transaction files private and outside the repository.
