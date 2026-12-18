# Offline collection replay acceptance

From a clean checkout with Node.js 22.18+ (or Node.js 24, as used in CI) and the lockfile dependencies installed, run:

```sh
npm ci
npm test -- tests/sourcing-offline-collection-release.test.ts
```

Dependency installation can require access to the package registry. The acceptance test itself uses only an injected fictional response and local code. It launches fresh read-only Node processes with networking APIs guarded, no inherited provider credentials or proxy settings, and fixed input clocks. It does not use a browser, make a network request, or create any files.

The test compares receipt, reviewed witness, and inbox outcomes across different local time zones. A response receipt pins the exact HTML bytes and the approved policy. Its own digest is a separate, reproducible fingerprint. Collection alone cannot create a sourcing observation. The fixture has an independent, explicit review decision with both fingerprints and a supplied availability timestamp; the earlier and later snapshots show that event only at the eligible cutoff. Tests also exercise a missing transport, a throwing fake, and a stalled fake that must receive cancellation: none produces a receipt or evidence. An attempted failure returns a bounded checkpoint; an unconfigured transport is not recorded as an attempt.

This is an offline release check, not proof of live retrieval, source authenticity, coverage, or financial judgment. A real destination or unattended job remains disabled pending the [public-source retrieval gates](sourcing-approved-fetch-gates.md). Do not point the fixture at a real endpoint.
