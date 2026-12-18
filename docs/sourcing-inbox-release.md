# Sourcing inbox: release checks

This is a research worklist, not a live sourcing feed, investment recommendation,
contact list, or transaction approval. The public inbox is deliberately fixed
synthetic evidence. Local analyst decisions do not validate a filing, create a
sale signal, or synchronize back to the screening database.

## Repeatable local gate

From the repository root, use the CI Node major (24) and a clean checkout. The
initial npm/browser installation may need access to the package and browser
registries; the installed app and acceptance tests do not need a provider
account or secret. Do not add local environment files or point the release
suite at a real site.

```sh
npm ci
npm test -- tests/sourcing-inbox-release-cli.test.ts
NEXT_TELEMETRY_DISABLED=1 DATA_MODE=demo npm run build
npx playwright install --with-deps --only-shell chromium
npx playwright test --config=playwright.sourcing-inbox.config.ts
PLAYWRIGHT_DB_OUTAGE=1 npx playwright test --config=playwright.sourcing-inbox.config.ts
```

The isolated suite starts the production build at **127.0.0.1** and refuses an
external `BASE_URL`. The second run uses only an unreachable loopback database
fixture. Require a truthful health 503 alongside a working synthetic inbox; a
working inbox is not a claim the live screening database has recovered.

Review synthetic evidence before choosing a current shortlist entry. Confirm the
empty shortlist doesn't present a blank or misleading export, and a browser
storage error is shown rather than reported as success. Conflicts remain outside exports. A manually watched event that was not
observed again can export only with an explicit historical-only label, the
earlier evidence, and no after record. Treat all browser choices as local only
and keep source location and snapshot cutoff visible alongside the result.

## What the CLI acceptance run checks

Two deliberately different synthetic packets produce one new event, a
material corroboration change, an unchanged event with a repeated witness,
one unresolved conflict, and an earlier event not observed in the later packet.
The subprocess gets no provider credentials. The comparator cannot turn a
same-source replay into new evidence, or a missing later observation into
evidence that a sale was withdrawn.

A pinned input reproduces comparison and emits a review-required **exit 3**
when a conflict remains. Even then, the JSON/CSV handoff includes only
eligible decisions bound to the current snapshot, with exact witness hashes
and no raw excerpts. Use the comparison's returned `scopeId`, exact event row
`id` as decision `dedupeKey`, and returned `current.snapshotId` as the decision
snapshot ID. The latter is a derived evidence fingerprint, not the display
label supplied in the packet. Stale choices and conflict rows stay out. A valid empty
pair gives an empty comparison, not an error. A corrupted input or wrong pin
returns **exit 2** and does not produce an export.

## Before calling the live workflow ready

- Tie the reviewed artifact to one exact commit. Review the clean build, both
  local modes, exact hosted CI evidence, and release candidate route status.
  Check the fallback while screening is down; do not put a real dataset into an
  outage test.
- Keep operator files out of public demos and source control. A local pin proves
  the exact bytes checked, not the provenance, licensing, or completeness of the
  underlying documents.
- For any real use, separately confirm the data source, usage rights, ownership
  and role-based access. Have a human review the underlying evidence, as-of dates,
  material changes and shortlist before any consequential action.
- A Preview or fixture result does not prove provider auth, live read health,
  a supported data-refresh cadence, or real performance. Never include secrets,
  raw private evidence, local analyst notes or private paths in the release
  evidence or a shared export.
- Record a blocked result if the release candidate can't show its evidence or
  can't distinguish valid-empty from unavailable/invalid inputs. Preserve the
  last honest state; never substitute synthetic records for real data.
