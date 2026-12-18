# Filing research workflow

This is a bounded, deterministic research agent. It plans a structured question,
finds an approved source, checks each requested value and emits a decision trace.
It does not use a language model, accept a URL, crawl, fetch, write to Supabase, or
approve a transaction. No credentials are needed.

## Try it locally

`runResearchWorkflow(input, options?)` is exported by
`pipeline/research/workflow.ts`. Input:

```json
{
  "mode": "synthetic",
  "companyId": "fixture-foundry",
  "basis": "Standalone",
  "years": [2025, 2026],
  "metrics": ["revenue", "pat"]
}
```

The built-in fictional table contains four requested cells. Set `years` to
`[2024,2025]` to see partial coverage. Use `fixture-disagreement` to see how a
plausible amount found on the **same page, in the wrong year column**, is withheld
and routed for review. The trace records the bounded claim count, source lookup,
source inspection and outcome. Every verified result includes original units,
normalized INR crore, source kind, fingerprint, page, exact row label and fiscal
column. Synthetic citations never link to a real company or issuer.

## Prove a real filing without network access

Set `mode=filing` and `companyId=pilot-shanthi-gears`. The operator can supply
the already obtained original annual report bytes through the optional
`loadFiling(sourceId)` host callback. Only the repository's fixed
`shanthi-2026` source ID is ever requested. The checker hashes the bytes before
parsing, reads only approved PDF page 24, then compares the exact metric row and
fiscal-year cell (FY2022–FY2026) against the corresponding curated standalone
manifest fact and units. Missing bytes mean abstention, not a fallback to
manifest-only figures; hash changes, unsupported table layouts or disagreements
require review. The PDF URL in a verified citation is informational only.

This restores evidence-to-claim lineage for one documented real table. It is not
an audit of underlying accounts, a generic PDF reader, a real-time market source,
or investment advice. Other issuers, consolidated accounts, unsupported metrics
and years outside the manifest are not queried. The tests are intentionally
synthetic/offline, including file-mismatch and ambiguous-table regressions.
