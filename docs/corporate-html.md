# Parse a saved public corporate disclosure

This is a local, read-only workflow. It accepts saved HTML, not a URL to fetch. The allowed host is an operator-supplied policy check on the citation, not authorization to make a request or a claim that the bytes came from that host.

```sh
npm run --silent sourcing:parse-html -- --allow-host=nsearchives.nseindia.com < capture.json
```

The stdin JSON shape is `{ "sourceUrl": "https://…", "kind": "financial-table", "html": "…", "fetchedOn": null }`. Use `press-release` for narrative passages. An actual saved UTC capture time is optional; leave it absent or null when it is unknown. The original publication date and timestamp, the supplied capture time, and availability to a historical analyst are distinct. The parser does not create a processing or availability timestamp. It does not run any active page content.

Use `--expect-sha256=<digest>` to pin the exact UTF-8 JSON envelope from a separate trusted record. The result distinguishes that pin (`inputSha256`), the exact saved HTML (`source.sha256`), and each canonical cell/passage excerpt (`excerptSha256`). Whitespace and JSON serialization matter to the envelope digest. A capture hash is an integrity check, not an issuer signature.

Exit 0 means supported content was parsed. Exit 3 means **review needed**, including ambiguous period, basis, repeated differing cells, dates or unsupported values. Exit 2 signals invalid input or CLI options. Do not feed retained observations from a review report into a model or event queue unattended. A parsed number is not a buyout signal, and a statement can describe something that did not happen.

## Reproduce a documented disagreement

Open `/signals/evidence-lab` from Sourcing signals. The evidence lab uses a tiny **reconstruction**, not original HTML or the whole filing. Compare separately published representations within the same exact issuer, standalone basis, quarter ended 30 September 2026, and metric. The [NSE iXBRL results](https://nsearchives.nseindia.com/corporate/ixbrl/INTEGRATED_FILING_INDAS_204107_26102026140357_iXBRL_WEB.html) and [issuer results PDF (page 2)](https://www.shanthigears.com/wp-content/uploads/2026/10/Outcome.pdf#page=2) both show revenue from operations of INR 12,799 lakh and profit before tax of INR 2,021 lakh (127.99 and 20.21 crore). The [issuer press summary on page 6](https://www.shanthigears.com/wp-content/uploads/2026/10/Outcome.pdf#page=6) presents 127.98 and 20.20 crore. The tool shows both formal table observations and the separate summary passage. It does not guess that the summary uses the same metric definition, releases no reconciled result, and does not assume the cause. The six-month and prior-year cells are different period coordinates, not conflicting quarter observations.

A source date of 26 October 2026 is not a measured publication time. None of these reconstructed capture digests is a hash of the original publisher HTML/PDF, and neither document view is assumed an independent auditor.

## Handoff to the sourcing inbox

`prepareCorporatePacketWitness` re-parses the saved capture to find an explicitly selected fact or passage, checking a separately pinned capture hash. Editable result JSON cannot stand in for the capture. It returns a checked packet **source witness** only when the capture parsed cleanly and the source has its own explicit publication instant. Canonical excerpt bytes and the exact capture fingerprint remain separate. A date-only source is held rather than defaulted to midnight. This step creates no observation, event or availability timestamp: an analyst must supply those separately before the offline packet can be admitted to a sourcing inbox.

## What the parser does not do

No live fetch, web credentials, external parser API, proxy, redirects, JavaScript rendering, unattended discovery or collection schedule. No URL paths or destinations supplied as CLI file arguments. The separate sourcing intake pipeline requires a human-chosen event identity, dates and source evidence; extraction alone does not make a sourcing packet or establish an event.
