# Frozen second holdout: discovery and dated follow-up

This is a fictional, pre-feature holdout, not the earlier ranking fixture.
The inputs and separate labels were frozen in `8e2a8bbf47ab7f9abaf22b604eb48c5244ab8b55`
before scoring. There are 51 observations, 23 declared intents and three
different as-of dates and lookbacks. The dated and discovery budgets are
**five slots each**, measured independently. No weights, labels, or budget
were tuned after seeing results.

```sh
node tests/fixtures/sourcing-followup-discovery-scorecard.ts
```

The runner asserts exact input, detached oracle and selector file digests.
This report uses selector `1a5f73270b1ad8089155f201fb5f16ec73a314ef`.
A separate reviewed selector can be evaluated by passing its trusted digest
as `--selector-sha256=<digest>`; both frozen fixture digest checks still apply.
Do not attribute this pinned result to any different implementation. Observations and watch
records enter the selector before the **separate** labels are joined. No source
bodies, model calls, network, user actions, or investment advice are involved.

## Discovery: fixed review budget

Optional diversification used a maximum of two per named sector or the
single unknown bucket. Default rank and score were not changed. A priority
hit is an exact pre-labeled issuer/event, not any appearance of its issuer.

| Fictional scope           | Frozen priorities | Default hits / 5 slots | Optional cap-2 hits / 5 slots |
| ------------------------- | ----------------: | ---------------------: | ----------------------------: |
| Heat and freight          |                 5 |                      3 |                             3 |
| Portfolio concentration   |                 6 |                      0 |                             2 |
| Anchored handoff          |                 5 |                      4 |                             4 |
| Total (15 slots per view) |                16 |                      7 |                             9 |

Only the clustered case improved: workflow analytics went from four selections
to two, distinct named industries increased from two to three, and two
priority events at 31 and 55 days entered. The other two cases did not change.
All 15 selections in each view retained their supplied primary-source label,
original rank, score, event date and first availability. Default picks were
1–16 days old; capped picks were 1–55 days old. The unknown industry remained
unknown where it appeared. These are properties of invented inputs, not
independent authentication. No prohibited fresh promotions were observed in
the three frozen scenarios.

## Dated follow-up: literal checkpoint coverage

The pre-feature fixtures have one literal archived receipt per watched event.
For each scenario, the single-pair test uses the most recent exact-known,
in-scope, still-open archived checkpoint with a valid due date, based on
recorded facts before the oracle is joined. That exact receipt's observed
instant supplies the comparison's prior cutoff. No watch is repinned to a
different snapshot; due dates and archive identity are unchanged. An explicitly
completed item is filtered upstream because it is no longer an open intent.

| View                                                | Dated priorities | Admitted | Interpretation                                                                    |
| --------------------------------------------------- | ---------------: | -------: | --------------------------------------------------------------------------------- |
| One exact prior/current comparison per scope        |                9 |        3 | One aged-out historical follow-up per scenario; 12 of 15 slots unused             |
| Individual archived comparisons, checked separately |                9 |        9 | Compatibility diagnostic only; not a single worklist or a budgeted release result |

Of the six omitted due items, four used a different snapshot pin and two were
outside the selected historical slice. The held dispositions are useful
fail-closed behavior, but the single-pair design does not cover a genuinely
multi-checkpoint diary. The current batch contained no due/fresh issuer overlap.
All 14 do-not-follow-up-now cases stayed out; a valid one-millisecond-future
appointment appeared as upcoming in its individual archive probe, not due.
Historical work stayed historical and was never promoted into discovery.

## Separate blocking edge

A new, disjoint synthetic repro exposed a known cross-snapshot alias that
wasn't in the frozen corpus: the old source was retained in the prior
snapshot, but only a renamed same-anchor event was supplied in current input.
The trusted comparator correctly marked both identities `review`; the pinned
optional Discovery selector still selected the renamed event. The current-only
rank cannot detect an absent prior row. The independent regression is
`tests/sourcing-analyst-queue-cross-snapshot-evaluation.test.ts` and is **red
against the original selector**. Exact fix `3d0753aeccd800b91e0272ea356db45c626117fc`
(selector SHA-256 `2fd1c8a5d615e30d21776200233393cb26630db9c51f4ba16aa2b208cc5e5dd9`)
passed the independent regression. The held event is disclosed, a safe
unrelated candidate keeps original rank 2, and a missing or mismatched
comparison yields an unavailable optional view with no selected events.
The corrected selector reproduced all scored cohort details above on the
unchanged input and oracle. This remains fixture evidence, not a deployment
recommendation.
