# Bring your own sourcing packet

This CLI accepts a normalized, operator-supplied JSON packet on standard input.
It does not fetch or scrape documents, write to a database, open supplied file
paths, or use provider accounts, tokens, or secrets. The [example packet](examples/sourcing-packet.json)
is entirely fictional.

```sh
npm run --silent sourcing:packet -- \
  --expect-sha256=2c3471efd3e22ddc6af94b9af76c21c175cf432f74cfd8f1c9c0f5c672a63444 \
  < docs/examples/sourcing-packet.json
```

The bundled example intentionally exits **3**: three firms rank, but one event
has conflicting evidence. A clean run exits **0**. A bad envelope, malformed
JSON, invalid flags, or wrong packet digest exits **2** with no report. An
unexpected execution failure exits **1**. Output is JSON, not an investment or
outreach action. Deleted, changed, ambiguous, or unavailable evidence stays
outside the ranking; diagnostics explain the affected source or observation.

The local reader caps the packet at 512,000 bytes, 100 sources and 1,000 observations. Deduplication and conflict review apply within the supplied packet; it is not a persistent ingestion job or watchlist sync.

## What the operator supplies

- A version, declared data mode, as-of cutoff, and lookback. These are explicit
  batch settings, not a live clock or an ingestion schedule.
- One source entry per stable source ID, with title, claimed primary/secondary
  type, publication time, exact UTF-8 excerpt and SHA-256. Fictional sources
  have a null URL. For filing packets, use the CLI's `--allow-host=` flag for
  each exact lowercase authorized issuer or source domain; URLs are retained as references
  only and are never opened by the CLI. Filing timestamps must be UTC instants.
- Observations with canonical company and event identifiers, category, the
  event time, the first time the observation was available, source ID, and an
  exact source location such as a PDF page or section. Re-collection is not a
  new event. Use different source IDs and rows for genuinely different sources.

The SHA-256 check binds the excerpt bytes submitted by the operator. It does
**not** authenticate an issuer, verify the original filing, or prove that the
excerpt supports a proposed deal or event category. Claim labels, source type,
event dates, and canonical IDs are operator assertions. Unsupported or
ambiguous cases still require human review.

## Reproduce a prior operator batch

Save a previously approved digest separately from the packet. Reapply the same
explicit host policy and pass the _existing_ digest, not a new hash of the
incoming file:

```sh
PIN='paste-a-previously-recorded-64-character-sha256'
npm run --silent sourcing:packet -- --expect-sha256="$PIN" < docs/examples/sourcing-packet.json
```

The response includes the observed exact packet SHA-256, whether a supplied pin matched, accepted/suppressed counts, and the deterministic as-of report.
The CLI never echoes the raw excerpts. The web board and existing read-only MCP
tool remain fixed synthetic demonstrations; a submitted packet is not exposed
through public routes or MCP.
