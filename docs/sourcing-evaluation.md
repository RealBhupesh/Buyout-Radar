# Offline sourcing scorecard

This exercise compares a dated evidence queue to an obvious watchlist workflow.
It uses **22 entirely fictional observations** with four hand-labeled,
primary-evidenced opportunities visible at the December 17, 2026 UTC cutoff.
No issuer, counterparty, filing, or investment signal in this fixture is real.
Fixture hashes are generated test identifiers, not source verification.

## What to run

```sh
npm test -- tests/sourcing-evaluation.test.ts
node --input-type=module <<'JS'
import { runSyntheticScorecard, localLatency } from "./tests/fixtures/sourcing-scorecard.ts";
console.log(JSON.stringify({
  quality: runSyntheticScorecard(),
  localWarmLatency: localLatency()
}, null, 2));
JS
```

Run the timing command on Node 24 (or a Node version with native TypeScript
type stripping enabled). The quality scorecard is deterministic; timings vary
by machine, concurrency and runtime.

## What counts

- **Recency baseline:** among as-of available, primary-labeled records, sort by
  latest availability and then publication date. Keep one record per issuer.
  The baseline does not see future publications or future receipts. It applies
  no stale-event, chronology, conflict, or provenance checks beyond its dates
  for access and publication.
- **Evidence queue:** same corpus and cutoff with a 30-day event lookback.
  Evaluate only primary-evidenced rank entries as review-ready. Secondary-only
  ranks are explicitly not counted as confirmed.
- **Shortlist:** a right entry must match the labeled issuer **and event**;
  duplicates get no extra credit. Precision@5 uses all five available budget
  slots, including unused slots. Recall uses the four labeled positives that
  are actually knowable at the cutoff. A fifth relevant case becomes visible
  on December 18, is deliberately absent from December 17 recall, and is
  asserted as discoverable only after the permitted date.
- **Simulated triage:** one run per day from December 12 through December 17 UTC
  with two review slots per day. Each issuer can consume a slot only once.
  Delay is modeled UTC days from the first permitted receipt to that issuer
  and event's first selected day, reported only for found cases. Unseen cases
  are counted separately, not treated as zero delay. Any selection before a
  labeled opportunity could be known is counted separately as premature and
  never credited. This is not measured human
  analyst time.

## Example run on the synthetic corpus

| Metric                                          | Recency baseline | Evidence queue |
| ----------------------------------------------- | ---------------: | -------------: |
| Relevant in first five slots                    |                1 |              4 |
| Wrong entries in first five                     |                4 |              0 |
| Unused slots                                    |                0 |              1 |
| Precision@5                                     |              20% |            80% |
| Recall of eligible labels                       |              25% |           100% |
| Relevant found by end of simulated daily review |              3/4 |            4/4 |
| Wrong daily review slots consumed               |                6 |              0 |
| Median delay among found                        |           0 days |         0 days |
| Worst delay among found                         |            1 day |         0 days |

One warm Node run on a 440-row replicated fixture, 25 timed iterations after
five warmups, reported about 1.9 ms median / 4.7 ms p95 for recency and 8.9 ms
median / 23.7 ms p95 for evidence ranking. This is the local in-process check
only, not a claim of faster scoring, server throughput, live data access, or
production latency.

The controls include republication of stale notices, exact and re-published
duplicate receipts, identical witness reuse under a different event key (a
review item, not a fuzzy merge), conflicting event dates/kinds, malformed dates and hashes,
a real-looking URL on a synthetic witness, unsupported chronology, primary
versus secondary distinction, future publication/availability, explicit issuer
scope, citation-driven rank reasons and permutation invariance. This fixed
exercise illustrates behavior and catches regressions. Neither the percentages
nor the timing imply real-market recall, recommendation quality, seller intent,
or model accuracy.
