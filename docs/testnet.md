# Reproduce the public Testnet check

The [public test runner](../test/public-testnet.mjs) drives Chrome against the actual Cloudflare deployment. It checks static responses against the reviewed repository manifest before rendering, and allows the browser to query only the listed public Testnet methods on Evrmore and the read-only Manticore index. It does not replace public RPC responses with local ones. Each party has its own Core wallet file and a fresh browser context. The runner never posts a sale to public relays.

**Use only disposable Testnet wallets and valueless test coins.** Full runs sign and broadcast real Testnet transactions. Testnet requests and transfers are public. Never run this with a production wallet directory. No private key, seed phrase or RPC password belongs in these commands. Never provide the browser access to wallet RPC.

## Setup

1. Start from a separately verified checkout of the deployed revision. Follow [build verification](verification.md). The current or immutable deployment must match `docs/SHA256SUMS`.
2. Install Node 24 and Chrome. Install the optional test driver in your checkout with `npm install --no-save --package-lock=false --ignore-scripts playwright-core@1.62.0`. The driver is never bundled into the site.
3. Create a fresh private directory outside the checkout. Set the environment variables below to the binary directory, new data directory and unused loopback port. Start the [official Testnet Core](https://github.com/EvrmoreOrg/Evrmore/releases/tag/v2.0.0test) in a separate terminal with the same environment.

```sh
export EVR_BIN=/absolute/path/to/bin
export EVR_DATADIR=/absolute/path/to/empty-disposable-directory
export EVR_PORT=39749
"$EVR_BIN/evrmored" -testnet "-datadir=$EVR_DATADIR" -server=1 \
  -rpcbind=127.0.0.1 "-rpcport=$EVR_PORT" -listen=0 -discover=0 -upnp=0 \
  -txindex=1 -assetindex=1 -addressindex=1 \
  -wallet=mae-seller.dat -wallet=mae-buyer.dat
```

In the shell running the tests, set the same three variables and create one receiving address per wallet. Use these same addresses through all phases.

```sh
test_wallet() {
  local wallet_name="$1"
  shift
  "$EVR_BIN/evrmore-cli" -testnet "-datadir=$EVR_DATADIR" "-rpcport=$EVR_PORT" \
    "-rpcwallet=mae-$wallet_name.dat" "$@"
}
export MAE_SELLER="$(test_wallet seller getnewaddress)"
export MAE_BUYER="$(test_wallet buyer getnewaddress)"
test_wallet seller getblockchaininfo
test_wallet seller getblockhash 0
node test/public-testnet.mjs login
```

The expected network is `test` and the genesis hash is `00000044bc03f8460e64bc07b080f4929b1cb96fda46b8bd806e57bfb9db82f4`. The login phase signs only two short-lived challenges, checks public balance queries, receive QR, address ownership, separation and sign-out. For a previous build set `MAE_ORIGIN` to its immutable eight-character deployment URL without a trailing slash.

## Fund the rehearsal

Wait for Core to catch up and verify its tip independently. Fund the test wallets using **Testnet only**. The seller needs enough tEVR for the issuance burn and fees. The buyer needs more than 25 tEVR at the selected address. [Evrmore’s Testnet guidance](https://evrmorecoin.org/3rd_party_links/3rd_party_links/) describes obtaining test coins. Confirm that funds are mature in Core before proceeding.

Pick a new Testnet asset name each run, starting with MAE followed by 6–22 uppercase letters or digits. The example below issues 300 units with two decimal places to the seller. Use an unused name, fund the buyer once and wait for confirmed outputs. Use a dedicated address without other assets. Protect the wallet files until the run is complete.

```sh
export MAE_ASSET="MAE$(date -u +%Y%m%d%H%M%S)"
test_wallet seller issue "$MAE_ASSET" 300 "$MAE_SELLER" "$MAE_SELLER" 2 false
test_wallet seller sendtoaddress "$MAE_BUYER" 60
```

## Run one phase at a time

The automated funded phases require the public Evrmore node to be available for submission. In a read-only review the browser offers manual Core submission instead. The runner will stop before sending in that case. Do not repeat a payment without checking its transaction ID.

Each phase uses the [independent local checker](review.md) and checks its proposed command against the browser before signing. Only the resulting transaction can pass the browser’s broadcast guard. The fee limit for each spend in this test is 0.01 tEVR. The runner prints the local transaction ID **before** submission. If a phase times out, check that ID in both Core wallets and inspect the current outputs before deciding how to continue. Never rerun a payment solely because a receipt is missing.

```sh
export MAE_CONFIRM=DISPOSABLE_TESTNET_ONLY
node test/public-testnet.mjs fill
node test/public-testnet.mjs cancel
node test/public-testnet.mjs asset
node test/public-testnet.mjs evr
unset MAE_CONFIRM
```

| Phase | Expected result |
| --- | --- |
| fill | Seller makes a direct offer. Buyer takes the exact 300 units for 25 tEVR. The original output is spent and its link fails verification. |
| cancel | Buyer makes a 3 tEVR offer and reclaims the lot to the buyer address. Its old link fails verification. |
| asset | Buyer sends 125.25 units to seller. Buyer retains 174.75 units. |
| evr | Buyer sends seller 1 tEVR with change to buyer. |

Check transaction IDs and block hashes in Core, compare wallet deltas and sum fees. A confirmed block can be reorganized. Wait for additional confirmations when appropriate. When done, stop only this dedicated node with `test_wallet seller stop`. Do not publish live offer links, login signatures, wallet files, local paths or credentials in a verification report.

The [isolated suites](verification.md) cover deliberately invalid requests, a simulated relay exchange, response loss, pending spends and conflicts without exposing test orders or sending malformed transactions to public nodes.
