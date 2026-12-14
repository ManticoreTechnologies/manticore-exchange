# Contributing

Manticore Technologies maintains the `asset-exchange` branch. Target this branch when opening a pull request. Use public issues for non-sensitive bugs and proposals. See [SECURITY.md](SECURITY.md) for private reports.

Keep the client static and independently buildable. Never submit personal wallet files, live signatures, working offers, API keys or browser profiles. Do not couple spend authorization to an application account. Document every new outbound origin, the fields sent and the user's decision to connect.

For a transaction change, include an invalid example, the expected refusal and a positive case against the matching Core version. For a new asset class, cover both receipt and transfer and show what happens on a node without support. For UI changes, check narrow layouts, keyboard navigation, sign-out, disconnected operation and third-party timeouts.

Run the [verification procedure](docs/verification.md) and update the release checksum manifest when production output changes. Manticore reviews source, test evidence and the exact build before a manual publication. CODEOWNERS records review ownership. It does not enforce GitHub branch protections.
