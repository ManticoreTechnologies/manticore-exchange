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

The last command checks the hosted manifest, the local bridge download header and the public files over HTTPS and compares their decoded bytes with the **local** release manifest. It also checks the framing and referrer policy. The static HTML pins JavaScript and CSS via SHA-384 subresource integrity. Compare an independent checkout if the hosted HTML is in doubt. Only the current version on the live URL should match the current release. Historical checkouts may be compared against an immutable Pages deployment URL by passing it as the first argument.

## Isolated settlement and browser tests

The mainnet reference daemon for isolated tests is [Evrmore Core v1.1](https://github.com/EvrmoreOrg/Evrmore/releases/tag/v1.1), revision `0a7ba5aed4f322eaa54af2a11a7658ce6e4ab41b`. Verify the archive against the upstream release hashes before using it. The Linux x86-64 archive tested had SHA-256 `4599cf034968e4d62aefd98efd23907c265cd267a192590a5ed707cf9361dae6`.

Also test [Core 2.0.0test](https://github.com/EvrmoreOrg/Evrmore/releases/tag/v2.0.0test) on Testnet and regtest only. The Linux x86-64 archive used for these checks has SHA-256 `a71ffead53f3efb0b0f4ff889061f382b3d584d34b001e095c0e84239c548585`. Its Windows x86-64 zip has SHA-256 `21b905a396aeef4a258dd9c63b20db3a74642e9281f920ba4b7bc44b7f9c3810`. Regtest defaults to 1,500 blocks so the upgraded issuance format is exercised. Repeat with `EVR_BLOCKS=432` to cover pre-activation assets.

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
| Browser | Desktop seller, isolated public-offer simulation, mobile-width buyer, direct link, signed completion, dismissal before submission, missing broadcast reply, reclaim, stale link, EVR and fractional asset sends, receipt, QR, activity and no web storage or cookies |
| Production smoke | Public documents, security policy, byte comparison and read-only chain access. No live orders or real funds are needed. |

## Provider checks

The standard test suite includes mocked provider outages, wrong chains, conflicting tips, rejected inputs, read-only policy, an HTTP loopback bridge and a simulated Core adapter. The browser suite also covers a failed balance, recovery through the index, local isolation and manual submission controls. It does not send the signed transaction in the fallback case.

For an optional Worker test with a disposable local secret and no live Core connection, run these commands in the reviewed checkout after the normal build.

```sh
npm install --no-save --package-lock=false --ignore-scripts miniflare@5.20261210.0
node test/worker.mjs
```

A live Testnet check should include opening **Network & providers**, checking the active source and comparing a known confirmed output with the same address in Core. Follow the [read-only login test](testnet.md) with disposable wallets. Independently test the loopback download on the production origin using [Local Core](providers.md). The bridge rejects preview origins by design.

## Explorer verification

The unit tests decompress both snapshots, validate every name and amount, and exercise precision, pagination, block links, history grouping, raw transaction checks and missing block hashes. With Playwright installed, run the read-only smoke test against the current build or a deployed URL. It uses public RPC data, so network outages or changes to live balances may affect the results.

```sh
python3 test/explorer.py
python3 test/explorer.py https://manticore-asset-exchange.pages.dev/
```

The build uses the committed registry files and requires no network access after npm installation. For a new snapshot, run `node registry/update.mjs` and review the generated files and any reported missing hashes. Rerun the unit tests and build, review changes, then refresh the release manifest. Updating the snapshot changes the signed-off bytes.

The following read-only commands trace anomalous records through the ownership token, check candidate transactions and print evidence without writing addresses to disk. Ambiguous inputs or unavailable history stop a trace. Compare the results with [the release table](release-0.3.0.md) and your own Core index.

```sh
node registry/trace.mjs main IMS RBHZ SATORI SAT0RINET EVRCASH/YELLOW
node registry/trace.mjs test NEUBTRINO_DEFI
```

## Publishing

The production target is the Cloudflare Pages Direct Upload project `manticore-asset-exchange`. Deployment is deliberately separate from pushes. Only publish the build output. Keep credentials in the maintainer's authenticated Wrangler session. The Pages deployment serves static assets only. The separately deployed Testnet Worker uses a Durable Object for transient relay traffic and an outbound connector on the index host. A static rollback does not roll back that service. Review the [provider guide](providers.md) before changing either component.

```sh
wrangler pages deploy dist --project-name=manticore-asset-exchange --branch=asset-exchange --commit-hash="$(git rev-parse HEAD)"
node verify-release.mjs
```

Review the live page for an unexpected script, missing policy, failed sign-in, relay downtime or an incorrect network. If verification fails, freeze publication, use the previous known-good production deployment or rebuild its reviewed commit, and verify again. Never use a production rollback to infer a wallet state. Only Core can confirm which spends settled.
