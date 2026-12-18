# Offline deal-brief release acceptance

From a clean checkout, install the locked dependencies, build the web app and install the Playwright Chromium Headless Shell:

```sh
npm ci
npm run build
npx playwright install --with-deps --only-shell chromium
npx playwright test --config=playwright.deal-brief-release.config.ts
```

Installing dependencies or the browser can require a network. The acceptance scenario uses only a loopback web server and a bundled fictional inbox. It requires a truthful database health 503 while the inbox remains usable. It watches one current event and one historical-only event, inspects the actual downloaded shortlist, and builds a Markdown draft for the current event. The draft shows the source identifier, locator, fingerprint, and separately recorded publication and availability times, without filling in unsupported deal details.

The test fingerprints the exact bytes of the downloaded shortlist (including formatting) and binds them independently to the current snapshot and the selected event. It compares the browser's Markdown bytes to a fresh offline CLI render in another time zone. A stale snapshot, byte-changed shortlist or historical-only watch cannot yield any Markdown artifact. Relabeling the fixture as a filing and supplying a matching hash still cannot produce an artifact without attested lineage. The CLI reads stdin; it cannot choose another file or source URL.

For an intentional manual replay, use the known SHA-256 of the exact shortlist file and the exact scope, current snapshot ID, and company/event key printed in that file. Set the four shell variables below to those values before running:

```sh
npm run --silent sourcing:deal-brief -- \
  --scope="$SCOPE_ID" --snapshot="$CURRENT_SNAPSHOT_ID" \
  --event="$EVENT_ID" --expect-sha256="$SHORTLIST_SHA256" \
  --format=md < shortlist.json
```

The hashes pin supplied bytes and can reveal drift. They do not authenticate an issuer, turn a watch decision into an approved deal, or establish production availability. The downloaded brief is a draft for an analyst to review, not an email, outreach action, or recommendation.
