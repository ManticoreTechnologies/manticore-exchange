# Build and release verification

## Reproduce the hosted files

Start with a reviewed revision of the asset-exchange branch. For an independent check, obtain the expected commit hash through a separate trusted channel. The release was built with Node 24.24.0 and npm 11.21.3 on Linux. No secrets or private files are needed.

```sh
npm ci --ignore-scripts
npm test
npm run build
diff -u docs/SHA256SUMS dist/SHA256SUMS
(cd dist && sha256sum -c ../docs/SHA256SUMS)
node verify-release.mjs
```

The last command fetches the public files over HTTPS and compares their decoded bytes with the **local** release manifest. It also checks the framing and referrer policy. The static HTML pins JavaScript and CSS via SHA-384 subresource integrity. Compare an independent checkout if the hosted HTML is in doubt. Only the current version on the live URL should match the current release. Historical checkouts may be compared against an immutable Pages deployment URL by passing it as the first argument.

## Isolated settlement and browser tests

The reference daemon is [Evrmore Core v1.1](https://github.com/EvrmoreOrg/Evrmore/releases/tag/v1.1), revision `0a7ba5aed4f322eaa54af2a11a7658ce6e4ab41b`. Verify the archive against the upstream release hashes before using it. The Linux x86-64 archive tested had SHA-256 `4599cf034968e4d62aefd98efd23907c265cd267a192590a5ed707cf9361dae6`.

Set EVR_BIN to the directory containing evrmored and evrmore-cli. Use an isolated development environment. The scripts select regtest, fresh temporary directories, independent wallet files, disabled peer discovery and no inbound P2P listener. No live wallet or chain is required.

```sh
export EVR_BIN=/absolute/path/to/evrmore/bin
npm run regtest
python3 -m venv /tmp/mae-test
/tmp/mae-test/bin/python -m pip install playwright==1.62.0
/tmp/mae-test/bin/python -m playwright install chromium firefox webkit
for ENGINE in chromium firefox webkit
do
  ENGINE="$ENGINE" /tmp/mae-test/bin/python test/browser.py
done
```

The scripts expect the operating system libraries required by Playwright. Set CHROMIUM to use an existing Chromium executable. The UI harness intercepts the public Testnet URL, adapts the local node's chain identifier to the test UI and supplies isolated WebSocket relay responses. It passes transaction bytes unmodified through Core, including signing, acceptance, block generation and balance checks. A browser emulating mobile width does not substitute for a physical device test.

| Suite | What it checks |
| --- | --- |
| Protocol | Address checks, compact signature variants, challenge lifetime and scope, exact amounts, parent binding, asset types, change, fees, malformed encodings, links and transport signatures |
| Core regtest | Maker signature flags, altered price and change, mined 300 MAPLE for 25 EVR, exact balances, reclaim, stale purchase rejection, EVR and partial asset sends |
| Browser | Desktop seller, isolated public-offer simulation, mobile-width buyer, direct link, signed completion, receipt, QR, activity and no web storage or cookies |
| Production smoke | Public documents, security policy, byte comparison and read-only chain access. No live orders or real funds are needed. |

## Publishing

The production target is the Cloudflare Pages Direct Upload project `manticore-asset-exchange`. Deployment is deliberately separate from pushes. Only publish the build output. Keep credentials in the maintainer's authenticated Wrangler session. This deployment uses no functions, database, KV, R2, durable objects, analytics script or redirect to another wallet.

```sh
wrangler pages deploy dist --project-name=manticore-asset-exchange --branch=asset-exchange --commit-hash="$(git rev-parse HEAD)"
node verify-release.mjs
```

Review the live page for an unexpected script, missing policy, failed sign-in, relay downtime or an incorrect network. If verification fails, freeze publication, use the previous known-good production deployment or rebuild its reviewed commit, and verify again. Never use a production rollback to infer a wallet state. Only Core can confirm which spends settled.
