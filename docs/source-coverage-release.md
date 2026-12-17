# Offline source coverage release check

Use the fixed, fictional coverage fixture from a clean checkout:

```sh
npm ci
npm test -- tests/sourcing-coverage-release-cli.test.ts
status=0
npm run --silent sourcing:coverage > coverage-example.json || status=$?
test "$status" -eq 3
```

The example's exit code 3 means some expected observations need review; it is not a network or server failure. The release test checks the CLI twice with different local time zones and no ambient credentials or network. It does not require Chromium or a web build. Installing packages can require network access; running these checks does not.

At **09:00 UTC on December 18, 2026**, the complete fixture names seven sources, six of which are within fictional approval policy. One meets its 24-hour freshness target, one arrived late relative to its recorded publication time, one is stale even though the same evidence was reread, one is held, two are not eligible, and one expected observation is missing by the cutoff. An after-cutoff record increases a count but contributes no evidence or later timestamps. In the partial view, the absent source is not counted as missing.

Absence here means no matching record in the supplied view; it does not prove nonpublication, withdrawal, or that an event did not happen. These are illustrative source identifiers and evidence pins, not URLs, live feeds, coverage of a market, publisher authentication, or verification of a deal. The CLI does not ingest arbitrary stdin, accept a destination, or retrieve a source.
