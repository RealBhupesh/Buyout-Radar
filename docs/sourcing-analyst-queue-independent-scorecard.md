# Independent third analyst-queue holdout

This fictional corpus was authored separately, then frozen in
`a9826c038ad3e12817373193c9df04a0dbc7e216` before scoring. The report uses final
selector `37b5445a03112dff814fcaa2e92179ae50c4cddb`. The runner checks
four fixed digests: the fixture file, its canonical input JSON, its detached
label JSON, and the exact selector source. No weights, sectors, watch dates,
evidence pins, or labels were changed after seeing outcomes.

```sh
node tests/fixtures/sourcing-analyst-queue-independent-scorecard.ts
```

Use Node 24 or a runtime with native TypeScript stripping. Three scopes use
their literal prior/current cutoff, snapshot IDs, observations, lookback and
declared coverage. Affirmative, still-open, dated watches use their actual
fixture receipt and witness hash; malformed or wrong-scope watch inputs remain
invalid or held. Assignments omit unknown sectors. Discovery and due follow-up
each have five slots per scope. The optional per-sector cap is one as fixed by
the author. The two lanes are measured separately, not as a ten-item combined
ranking. The runner verifies exact replay under observation/watch reordering.

## Frozen results

| Fictional scope                        | Default discovery / 5 | Optional discovery / 5 | Dated follow-up / 5 |
| -------------------------------------- | --------------------: | ---------------------: | ------------------: |
| Coastal ledgers, complete comparison   |                     4 |                      5 |                   5 |
| Utility handovers, complete comparison |                     5 |                      5 |                   5 |
| Winter shift, partial current scope    |                     4 |                      4 |                   5 |
| Exact priority hits                    |               13 / 15 |                14 / 15 |             15 / 15 |

Each value counts the exact labeled issuer/event key, not merely a relevant
issuer. All slots filled in this corpus.

- **Coastal:** the legacy default rank includes a comparator-held same-anchor
  rename at rank 5. Optional Discovery suppresses it and selects the relevant
  rank-6 refinancing record. This gain is from the comparison gate, **not
  sector-cap displacement**. The unchanged default is not a comparator-qualified
  fresh view.
- **Utility:** both discovery views find all five priorities and retain
  uncertainty on one secondary-only reference and a true unknown sector.
- **Winter:** both discovery views miss the legitimate rank-6 priority under
  the five-slot budget. It was not gated. Two old or absent rows remain held
  in the partial current slice; neither is asserted withdrawn or put on due.
- **Preservation:** the original score, rank, event day, availability and
  declared confidence match exactly for each selected row. Both discovery
  views retain two secondary-only selections and two unknown-sector selections
  across these cases; the optional selected ages are 0.75–9 days. No visible
  sector-cap displacement was observed here.

All 15 expected due items were selected from the **single exact comparison pair supplied per scope**. Three were clearly historical, not fresh
discovery: two aged out and one was not reobserved. Two separately scheduled
future dates remained upcoming instead of due. No prohibited due, unexpected
historical, or prohibited optional discovery selections occurred. Missing,
invalid, foreign, and held records are not promoted; a diagnostic has no
event key when no matching scoped comparison row establishes one. Comparing alias-fixed `3d0753a` with final
`37b5445` on the third corpus, standalone results are byte-identical and
the only full-plan difference is one unbound held key redacted to null.
Held reasons and every selected row are unchanged.

For contrast, the separately frozen second holdout still scores 7/16 default
and 9/16 optional discovery priorities at its own cap of two. That corpus has
heterogeneous saved checkpoint pins: one matched pair finds 3/9 dated
priorities, whereas all 9 qualify individually with their own archive. These are
different test designs, not conflicting coverage measurements. On this final
selector the second corpus's selected lanes and aggregate scores matched the
alias-fixed version. Two unbound held identifiers became null while their
reasons stayed present. Neither holdout establishes real-world accuracy,
deployment readiness or analyst time savings.
