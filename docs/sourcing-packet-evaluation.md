# Synthetic holdout for owner-supplied packet intake

This is an offline parser-and-queue test, not investment research. The packet
contains 17 invented source records and 17 invented observations, including
three manually labeled primary-evidenced events visible at the fixed
**2026-12-17 12:00:00.000 UTC** cutoff. No actual excerpts, company information,
API credentials, or downloaded files are in the fixture.

## Reproduce

```sh
npm test -- tests/sourcing-packet-evaluation.test.ts
node --input-type=module <<'JS'
import {
  evaluateSyntheticPacket,
  measureLocalPacketIntake,
} from "./tests/fixtures/sourcing-packet-scorecard.ts";
console.log(JSON.stringify({
  quality: evaluateSyntheticPacket(),
  warmLocal: measureLocalPacketIntake(),
}, null, 2));
JS
```

Run the native scorecard command with Node 24 or equivalent native TypeScript
support. It makes no network or filesystem calls for sourcing. Timing is an
opt-in local benchmark rather than an assertion about live latency or a CI gate.

## Comparison

The recency baseline joins the first visible primary source record by ID,
checks publication and availability against the same cutoff, ranks by most
recent receipt, and takes one event per issuer. It does not check an excerpt
digest, duplicate source identity, observation order, event lookback, or
conflicting witnesses. The intake-backed queue uses the same source packet
and cutoff, and includes only ranked primary-evidenced rows in this metric.
Each positive must match the independently authored issuer **and event** key.

| Fixed synthetic holdout                      | Recency baseline | Intake-backed queue |
| -------------------------------------------- | ---------------: | ------------------: |
| Correct in first five slots                  |                1 |                   3 |
| Wrong in first five slots                    |                4 |                   0 |
| Unused slots                                 |                0 |                   2 |
| Precision@5 (unused slots receive no credit) |              20% |                 60% |
| Recall of cutoff-visible positives           |              1/3 |                 3/3 |

A separate legitimate fixture arrives one millisecond after the cutoff. It is
not in the cutoff recall denominator and becomes eligible at the later
instant. Valid observations accepted by intake are **not necessarily ranked**:
the engine separately excludes future/stale witnesses, reviews conflicts and
marks secondary-only results.

On one Node run with five warmups and 25 timed calls over 85 fictional sources
and 85 observations, the baseline took about 0.21 ms median / 1.78 ms p95;
packet intake and ranking took about 5.40 ms median / 7.93 ms p95. This
includes exact hashing and identity/chronology policy, not fetching, PDF
parsing, model inference or a human workflow. Runtime varies by environment.

## Failure controls and evidence limits

The holdout tests changed UTF-8 bytes with the old digest, competing source
records, repeated canonical source IDs, missing links, malformed/empty
locators, impossible chronology, stale events, conflicting event descriptions,
source mode and exact host allowlisting, and normalized deterministic replay.
Verified inputs retain citations but do not return the supplied excerpt field.
The reserved `example.invalid` host used in the tests is never contacted.

A matching digest validates only the exact supplied **excerpt bytes**. It is
not a signature or a hash of an original filing. Source kind, publication
time, event details, availability, and locator are operator-curated metadata;
the checker does not establish their truth from the text. Splitting a source
and computing a new digest does not turn it into an independently
authenticated filing. The test scores do not estimate live-market coverage,
accuracy, seller intent, expected returns, or production runtime.
