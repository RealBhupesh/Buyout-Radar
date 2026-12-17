# Compare a new evidence report with a pinned one

The comparison feature is offline and read-only. It highlights evidence drift
for human review; it cannot reapprove a number or update a baseline.

The operator command records a self-describing snapshot and can re-run the
same source checks before comparing with a separately pinned prior snapshot.

```sh
npm run --silent research:review -- record > fixture-receipt.json
shasum -a 256 fixture-receipt.json
# Paste the previously recorded digest, not a new hash of the file being reviewed.
PIN='paste-the-recorded-64-character-digest'
npm run --silent research:review -- review \
  --prior-sha256="$PIN" < fixture-receipt.json
```

Set PIN to the digest you recorded when you reviewed the earlier snapshot. Both commands default to fictional data. To
replay Shanthi Gears, use `--filing` with both commands after explicitly
obtaining the pinned report with `npm run verify:pilot -- --download`.
The reviewer never downloads a file, interprets a path or URL supplied by a
caller, or writes to a database. An absent local filing produces abstention.

A current report can match the pinned baseline and still return exit code 3:
the two checked FY2026 fields are only revenue and profit after tax. The
admission report lists all 12 missing historical-model fields and leaves the
model input empty. The reviewer never runs a scenario. For the real filing,
it also compares the two checked values with the recorded history used by the
existing Shanthi case. This does not verify that model's separate EBITDA
adjustments, other statement items, valuation inputs or deal assumptions.

### Reproduce the checked-in filing receipt

From a fresh checkout, a maintainer can independently replay the public
[Shanthi evidence receipt](examples/shanthi-evidence-receipt.json) once the
published annual report is cached by the explicit verification command:

```sh
npm run verify:pilot -- --download
npm run --silent research:review -- review --filing \
  --prior-sha256=413fdbeaa14ab8d0618c78b51d401677112e506f1f3ff50ecbed04f16a7ad62b \
  < docs/examples/shanthi-evidence-receipt.json
```

The pinned FY2026 standalone values are revenue of ₹518.72 crore and profit
after tax of ₹76.66 crore, both from the report's PDF page 24 in the
`2025-26` column. Expected: unchanged comparison, two admitted inputs, 12
missing inputs, `modelRun: false`, and exit status 3. The receipt pin protects
the exact recording from unnoticed edits; it is not a signature or independent
model sign-off.

For direct API use:

1. Save a reviewed v1 snapshot as JSON:
   `{ schemaVersion: 1, scope: { companyId, mode, basis }, report }`.
   Copy the scope from the same trusted request that produced the
   `runResearchWorkflow` report. Do not reuse a snapshot for another issuer,
   a different basis, or synthetic versus real data.
2. Record the SHA-256 of those **exact UTF-8 bytes**, separately (for example,
   `sha256sum prior-evidence.json` or `shasum -a 256 prior-evidence.json` on
   macOS). Do not compute and trust a new pin from the older file at comparison
   time. Even added whitespace changes the pin.
3. Capture the candidate from a fresh workflow run using the same scoped
   request. Pass the two JSON strings and the recorded baseline pin to
   `compareResearchEvidence({ priorJson, priorSha256, currentJson })`.
   The function opens no files and returns the issues as structured data
   with `humanReviewRequired`.

Findings distinguish a stale baseline digest, a referenced source whose hash
changed or failed the current check, a changed locator (source, link, document
page, row label or column), changes to verification status or amount, and
added/missing fiscal years. Claim identity is **metric plus fiscal year**;
matching amounts in different years are not treated as the same claim. A
reported fiscal year that disagrees with the cited column is flagged explicitly.
For official filing links, a fragment must be `#page=N` for the recorded
PDF page. A link without a fragment can still be read alongside the separate
page number. A conflicting link requires review even if both snapshots agree
and the baseline digest matches.
A checked cell is the document fingerprint, physical PDF page, row label and
fiscal column. If two distinct verified claims cite the same cell, both need
review even when the document has different aliases and the receipt pin
matches. A document can still support many different rows or fiscal columns.
Raw and normalized amounts are two representations of one claim, not two
citations. This receipt compares reported revenue and PAT, not derived model
metrics.

Reproduce the conflicting-cell check with
`npm test -- tests/research-evidence-compare.test.ts tests/research-review-cli.test.ts`.
The checked-in receipt remains unchanged; the regression test changes a copy
and recomputes its pin without modifying the financial facts.

An unchanged abstention or review result still needs human attention.

`unchanged` means the two snapshots agree on verified claim evidence within
the same declared scope. It does not mean an issuer's PDF on the Internet
hasn't changed. A new workflow replay against authorized local bytes is what
checks the PDF; the comparator only checks the snapshots' recorded evidence.
Keep both versions and decide whether to pin a new baseline after review.
