# Offline sourcing pilot scorecard

This is a reproducible **fictional** exercise of packet intake → prioritized
review → explicit watch selection → local draft. It uses no live filings,
transport, credentials, browser or database. It measures known cases, not
analyst productivity, real deal quality, investment returns, model accuracy or
site latency.

## Reproduce

From the repository root, use Node 24 (or a runtime with native TypeScript type
stripping and Web Crypto):

```sh
node tests/fixtures/sourcing-pilot-scorecard.ts --quality-only
node tests/fixtures/sourcing-pilot-scorecard.ts 30
```

The first command verifies labeled dispositions, exact citation identity and a
byte-stable replay after reordering the complete cohort's sources, observations,
comparison rows and decisions. Diagnostics for a partial packet may carry
original row numbers; that cohort is not claimed invariant to reordering.
Nothing is uploaded or written by the runner.

## What was scored

The holdout has three distinct labeled cohorts, 18 possible review decisions
and 39 raw observation rows across the supplied packets. Repeated observations
and facts present in both snapshots are deliberately counted as input rows,
not distinct issuers or deals.

- **Complete:** at the prior and current cutoffs, positive cases include a
  revised source, unchanged evidence, a notice crossing the prior cutoff by
  one millisecond, and evidence reappearing from prior review (not independently
  confirmed). A corroborating witness exactly on the current cutoff can be
  used; a separate witness one millisecond later cannot. The cohort also has a
  renamed alias, separately passed and secondary-review cases, stale and
  wrong-scope watches, and historical versus aged-out records.
- **Bounded/partial:** the workflow admits a clean scoped event despite an
  unrelated quarantined source. It does not draft from seven purported
  witnesses with only six retained, or infer novelty/disappearance across
  incomplete slices.
- **Filing-mode probe:** a valid shortlist in filing mode points only to a
  reserved fictional host. The scorecard's synthetic demo policy does not
  request a brief for it. This verifies that local policy outcome, not the
  deployed browser route or the general offline filing brief engine.

With the scripted independent watch/review decisions, all **18/18** dispositions
matched, **5/5** expected drafts were generated, and **0/13** suppressed cases
generated a draft. All **6/6** intended current references matched the exact
source ID, hash, locator, published and available instants, and source kind.
This is fixture coverage, not estimated real accuracy.

### Fixed review budget

Separately, ask which expected-draft labels would reach a reviewer given five
slots before the scripted human decisions. The evidence path uses the actual
current comparison queue and its triage rank. The simple baseline uses newest
available primary-labeled witnesses at the same cutoff, one entry per event;
it intentionally does not validate pins, reconcile aliases or inspect missing
prior coverage. Unfilled slots count in the precision denominator. These are
fixture recall and precision, not live operating metrics or a measurement of
human work time.

| Cohort                                   | Evidence: eligible labels reached | Recency: eligible labels reached | Evidence vs. recency: other entries |
| ---------------------------------------- | --------------------------------: | -------------------------------: | ----------------------------------: |
| Complete pair (4 expected-ready labels)  |                  2/4 with 5 slots |                 2/4 with 5 slots |                             3 vs. 3 |
| Bounded/partial (1 expected-ready label) |           1/1 with 2 filled slots |          1/1 with 4 filled slots |                             1 vs. 3 |

The full scripted review produced the five drafts above; a strict five-slot
review would not find all of them. There is **no demonstrated ranking lift**
on the complete cohort. In the bounded cohort the queue preserved the one
positive and removed two irrelevant entries, rather than finding additional
positives.

### Example local timing

30 repetitions per cohort after six warmups, Node v24.24.0, Linux x64 on the
same shared runner. These are per-cohort batch times, not per brief. They
include packet construction/validation, ranking/comparison, shortlist
serialization/hash, and the sequential draft and abstention checks plus their
oracle assertions. They exclude startup, browser rendering, network, and any
human review. Cohort order alternates; runtime GC and scheduling can affect
tails. No wall-time threshold is used.

| Cohort                                     | Observations prior/current | p50 (ms) | p95 (ms) |
| ------------------------------------------ | -------------------------: | -------: | -------: |
| Complete pair                              |                    10 / 13 |    14.01 |    58.05 |
| Bounded/partial                            |                     4 / 10 |     5.82 |    20.63 |
| Filing-mode policy hold (no draft attempt) |                      1 / 1 |     0.56 |     1.38 |

These results support a synthetic workflow pilot only. Live producer
authorization, verification against original documents, separate operating
controls and independently labeled prospective cases are still required.
