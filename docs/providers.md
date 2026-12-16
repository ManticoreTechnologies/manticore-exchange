# Balance checks and Local Core

Sign-in proves control of one receiving address. It does not scan a wallet. An address holding an asset can show **0 tEVR** even if the same Core wallet holds coins at other addresses. A dash means a balance has not loaded. The exchange excludes outputs it sees being spent in the mempool. Coin maturity and spendability are checked separately during transaction review.

## If a balance is missing

1. Check **Mainnet** or **Testnet** in the top bar. Confirm the signed-in address in Core, including which address holds the lot or pays the buyer's network fee.
2. Choose **Balance source** or the network name to inspect the latest check for each provider. **Check now** checks the chain connection again and retries a failed balance. You can also use **Retry balance** on the wallet. A successful connection alone cannot establish ownership or a current balance.
3. If public reads disagree with your own Core, check the height, block hash and unspent outputs in Core before signing. A provider can lag, omit data or report a different chain. Stop if the source or amount is unexpected.

| Mode | Where chain queries go | How to submit a reviewed transaction |
| --- | --- | --- |
| Public Testnet | Evrmore, with automatic retry through Manticore's Testnet index on a provider failure | Core for a read-only review. The exchange can submit once through Evrmore when public checks succeed. |
| Public Mainnet | Evrmore only | Core or an explicit submission through Evrmore after public checks succeed |
| Local Core on either network | A bridge on this device only | Core |

The browser checks the requested network, genesis, header gap, median block time and best block hash before querying a provider. When switching providers it checks a recent prior block for agreement. A failed read restarts the whole balance lookup on one provider. A spent output, a negative record lookup or a rejected signature cannot trigger a second opinion. No signed transaction goes to the Testnet fallback or local bridge. If a submission loses its response, look up the ID in Core before taking further action.

## Use a synced local node

This mode is optional. Core must be running on the same computer as your browser, with RPC bound to loopback and all three indexes enabled. Check the existing configuration for `addressindex=1`, `assetindex=1` and `txindex=1`. Enabling missing indexes on an existing chain can require a reindex. Let the node finish syncing before connecting. Leave RPC inaccessible from the network.

1. Use Node.js 24. Download [mae-core.mjs](https://manticore-asset-exchange.pages.dev/mae-core.mjs) from **Network & providers → Set up read-only Local Core**. Inspect the [source](../proxy/local.mjs) and compare the file hash with [SHA256SUMS](SHA256SUMS) from an independently trusted checkout. You can also [build the bridge](verification.md) in that checkout. The generated file uses only Node built-ins.
2. Open a terminal in the download directory. On Linux use the following commands for a standard Testnet data directory.

```sh
sha256sum mae-core.mjs
node mae-core.mjs test
```

For Mainnet, replace `test` with `main`. The bridge reads Core's authentication cookie locally and listens only on `127.0.0.1:39751`. It checks the network and indexes before accepting requests. Keep the terminal open. Stop it with Ctrl+C.

3. Open the [exchange](https://manticore-asset-exchange.pages.dev/), select the matching network, then **Use Local Core only**. Allow the browser to reach the local network if prompted. Check that **Local Core** is active before looking up an address. If the browser blocks loopback, the lookup stops. Do not disable browser protections or expose a wallet RPC port.
4. **Return to public reads** ends the signed-in session and leaves any private explorer record. Local mode applies to this network in this tab. Reloading a local history entry keeps its local preference and ends the wallet session. A link opened in a new tab can use public providers. The static site, explicitly opened external links and optional peer discovery still use the network.

## Custom data directory or RPC port

Set the base directory containing the network folders. For example, the following selects a separate Testnet node listening on port 39749. Replace both settings with your own.

```sh
MAE_DATADIR="/absolute/path/to/evrmore" MAE_RPC_PORT=39749 node mae-core.mjs test
```

| Setting | Default or purpose |
| --- | --- |
| `MAE_DATADIR` | `~/.evrmore`. Set it explicitly for a nonstandard directory, Windows or macOS. The bridge adds `testnet1` on Testnet. |
| `MAE_RPC_PORT` | 18819 on Testnet or 8819 on Mainnet. Only loopback is supported. |
| `MAE_RPC_AUTH_FILE` | Optional absolute path to a private Core cookie or authentication file in Core's single-line format. Overrides the cookie path. Never paste its contents into the browser. |
| `MAE_SITE` | Production by default. For a self-hosted development build only, an exact loopback origin such as `http://127.0.0.1:4173`. |

The bridge reads the cookie again for each request. If it cannot connect, verify the network, directory, port and running node. Check that the computer clock is correct. Use one bridge at a time and stop it before changing networks. The bridge enforces browser origin, host, path, request size, allowed methods and argument shapes. It is not protection against malware or other programs already running on your computer.

## Public data and operator boundary

Evrmore serves `https://evr-rpc-testnet.evrmorecoin.org/rpc` and `https://evr-rpc-mainnet.evrmorecoin.org/rpc`. Public Testnet reads can also use `https://mae-index.manticoreassetengine.workers.dev/rpc/test`. Public services and their hosting providers can observe network metadata and requested addresses, transaction IDs, asset names or blocks. The exchange keeps no user database. A public record lookup is not anonymous.

The standalone [Worker](../proxy/worker.mjs) uses rate limiting and a Durable Object to pair requests with replies in memory. The [operator connector](../proxy/connector.mjs) opens an authenticated outbound WebSocket from a synced Testnet node. The Worker, connector and Core adapter apply the [read policy](../proxy/policy.mjs). The operator token never ships in the website or local bridge. If the connector stops, the Worker returns an unavailable response until it reconnects. A Pages upload does not deploy the Worker, restart the connector or start a Core daemon. End users only need the optional local bridge for local mode.
