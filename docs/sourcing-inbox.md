# Offline two-snapshot sourcing inbox

The inbox compares owner-supplied sourcing packets with the same declared
coverage, mode and event lookback, at two increasing cutoffs. Comparison and
shortlist selection do not perform network, database or outreach actions.

## Run the fictional fixture

```sh
npm run --silent sourcing:inbox < packages/engine/fixtures/sourcing-inbox-demo.json
```

The sample is entirely fictional. At the newer cutoff Redwood becomes visible,
Harbor has new corroboration, Kestrel's evidence is unchanged even if priority
moves with age, Cedar was not reobserved, and Quarry remains in human review.
An absent event is **not** evidence of withdrawal. Limited or incomplete
snapshots can make an older event not visible in the current slice, not
disappeared from the market.

The legitimate sample exits 3 because the review queue is nonempty. Clear
comparable data can exit 0. Malformed input, wrong digest or an invalid shortlist
request exits 2. Unexpected execution failure exits 1. The command accepts
bounded UTF-8 JSON on stdin, with no file-path or URL argument. An optional
`--expect-sha256=<digest>` checks exact input bytes against a separately
recorded pin; repeated `--allow-host=` flags set explicit authorized domain
metadata policy for filing-mode packets and do not open any source URL.

## Own packet shape and portability

Both `prior.packet` and `current.packet` use the
[versioned sourcing packet](sourcing-packet.md) contract. At the top level
choose `schemaVersion:1` and a stable, honest `scopeId`. Give each packet
wrapper a different `snapshotId`. Mode, declared scope and lookback must
agree. A label does not prove real upstream coverage; disclose that by
what inputs were actually supplied and how they were collected.

To export an analyst shortlist, include `decisions` such as:

```json
[
  {
    "dedupeKey": "sim-redwood/future-notice",
    "snapshotId": "<comparison.current.snapshotId from the first run>",
    "scopeId": "synthetic-industrial-watch",
    "decision": "watch"
  }
]
```

Copy the computed current snapshot ID from the first comparison output, not
the friendly packet label. The ID pins the admitted evidence and review state;
different evidence under the same label gets a different ID.

Run the same offline command with `--shortlist=json` or `--shortlist=csv`.
The exporter carries only explicit, eligible human watch picks and appropriate
before/current evidence locators, digests and timestamps. It does not turn high
scores or a review decision into a watch automatically. Review-held and
visibility-limited rows are not fresh opportunities; decisions from a prior
snapshot are not silently applied to the new one. Raw source excerpts are
not exported. A dated prior-event watch, when exported, is explicitly
historical, not current evidence.

The web inbox is a fixed fictional demonstration. Local browser choices do not
upload owner packets or rewrite the shortlist engine. This tool is a research
review aid, not an investment recommendation, authorization or outbound action.
