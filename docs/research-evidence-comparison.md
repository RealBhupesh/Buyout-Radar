# Compare a new evidence report with a pinned one

The comparison feature is offline and read-only. It highlights evidence drift
for human review; it cannot reapprove a number or update a baseline.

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
An unchanged abstention or review result still needs human attention.

`unchanged` means the two snapshots agree on verified claim evidence within
the same declared scope. It does not mean an issuer's PDF on the Internet
hasn't changed. A new workflow replay against authorized local bytes is what
checks the PDF; the comparator only checks the snapshots' recorded evidence.
Keep both versions and decide whether to pin a new baseline after review.
