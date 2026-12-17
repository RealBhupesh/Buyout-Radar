# Frozen offline ranking holdout

**Result:** the current ranker was better than both simple recency comparators
on this fixture, but it still missed 11 of 17 known relevant event keys within
the five-per-scenario review budget. It found nothing in the sector cluster
case, and concentrated the entire queue in one sector. This is a synthetic
stress test, not evidence of live-market quality or a reason to tune against
these labels.

## Reproduce and verify the freeze

```sh
sha256sum tests/fixtures/sourcing-ranking-holdout.ts
node tests/fixtures/sourcing-ranking-benchmark.ts
```

Use Node 24 or another runtime supporting native TypeScript type stripping. The
corpus and labels were committed **before the first scores were run** in local
commit `cc229be8d64f9e4484de1ad42961705834a0ed89`. Frozen fixture SHA-256:
`7ad59b33829d8e4ca0fb00e91ddfc1fea59a4026cb4b43b0460461af18da3856`.
The runner refuses to score a different fixture. The results below used repo
base `0d793d4f66d66393df6c85b524f12bff7c088384` and exact ranker source SHA-256
`513341eddf646978ff5734f458cd30d8e15efb66bfa9b8cb628aeff0a9f7edf4`.
There were no weight edits, label revisions after scoring, live sources,
price/return assumptions, or timing benchmarks.

This is a pre-scoring holdout authored outside the ranking work, not a
multi-annotator blind study. The four cases were written separately to exercise
different failure modes. Their event labels follow explicitly described
invented narratives. The three ordering methods see only observation metadata,
never those narratives, sector labels or verdicts. Labels are joined only after
the queues are built.

## Controlled comparison

There are 53 input observations, including repeated records, and 17 manually
labeled positive event keys, all as-of visible and inside scope. The cutoff is
2027-03-15 12:00:00 UTC and the evidence engine's lookback is 90 UTC days.
Each method has **five issuer slots per scenario**; an issuer can enter only
once, and the chosen **event** must match the label for a hit. An issuer match
with the wrong event is counted separately, not as a correct review.
Unfilled slots would count in the precision denominator. Headline metrics:
precision is exact hits divided by available slots; recall is exact hits
divided by eligible labels.

- **Current rank:** production eligibility, conflict/alias and duplicate
  checks, then the existing heuristic. No changes.
- **Same-gate recency (ordering-only comparator):** exactly the same eligible
  event set, ordered by most recent _first_ witnessed availability per event,
  not by the heuristic. Timestamp ties use publication, event time, then
  lexical issuer/event IDs. Holding eligibility fixed separates ranking from
  admission, and avoids treating a later copy as an independent event.
- **Raw as-of recency (admission + ordering diagnostic):** keeps dated records
  visible by the same cutoff, but does not enforce the lookback or resolve
  provenance and aliases. It sorts latest witness availability first under the
  same tie order and issuer budget. A repeated record can make an old event
  look recent. This is deliberately simpler, not an alternative deployment
  recommendation.

The runner also compares queues from reversed observation order and asserts
exact identity. All 17 relevant event labels survived the current eligibility
gates; their omission from a top-five list is a **ranking/budget** miss, not
gate loss.

## First result on the frozen fixture

| Scenario (relevant labels)                       | Current rank exact hits | Same-gate recency exact hits | Raw as-of recency exact hits |
| ------------------------------------------------ | ----------------------: | ---------------------------: | ---------------------------: |
| Aged mandates vs. fresh headlines (4)            |                       1 |                            0 |                            0 |
| Replays, aliases and competing issuer events (4) |                       2 |                            0 |                            1 |
| Conflicting and secondary-only reports (5)       |                       3 |                            0 |                            1 |
| Sector cluster (4)                               |                       0 |                            0 |                            0 |
| Total in 20 slots (17)                           |                       6 |                            0 |                            2 |
| Precision / recall                               |           30.0% / 35.3% |                  0.0% / 0.0% |                10.0% / 11.8% |

All queues filled their budgets. The remaining review slots were 14, 20 and 18,
respectively. All 14 current-rank misses were plausible routine updates;
same-gate recency additionally included three secondary-only leads requiring a
primary source. Raw recency exposed five non-routine cases requiring special
handling (one stale, one alias, one explicit conflict and two secondary-only),
alongside 13 routine misses. None of these are measured human review times.

**Where the current queue still falls short:**

- It selected the 12-day relevant lead in the age case; the 31-, 62- and
  81-day relevant cases were admitted but placed outside the five slots.
- In the alias case, raw recency did find one eligible 49-day mandate via a
  replay that the current ranking did not surface. Its apparent freshness
  came from the replay, not a new acquisition milestone.
- The sector case tied on exact hits (0/4), but the current engine put all five
  slots in vertical software. Both recency methods allocated four to software
  and one to health services, and each reached one relevant issuer through
  the wrong event. Neither recovered a relevant exact event. Sector labels
  are evaluation metadata, not a feature this ranker sees.

Keep this frozen set as a regression reference. For any future weighting or
diversification experiment, pre-register the objective and evaluate on a
separate, unseen set. These results say nothing about deal availability,
price, investment outcomes or real-market accuracy.
