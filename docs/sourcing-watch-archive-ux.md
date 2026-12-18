# Read a pinned historical watch decision

**Offline interaction acceptance, not a mounted screen.** One watch can refer
back to an exact historical snapshot independently of the current
[sourcing inbox pair](sourcing-inbox.md). Resolve that exact reference or hold
it. Do not reconstruct a missing snapshot from today's report, a similar event,
a same-named file, a pasted excerpt or recently re-read evidence.

## What a result means

The operator supplies a bounded local archive registry and exact current review
snapshot. Use only the archived snapshot authorized by the watch in the same
scope, the independently recorded archive pin, and its matching evidence
anchor. A digest identifies the checked bytes; it does not authenticate their
publisher or authorize use in a real pilot. The resolver does not read local
paths or scan a directory, browse a source, restore a backup, or load an archive
on the analyst's behalf. A record label or archive ID alone is insufficient.

A `bound` result applies to **one** explicitly dated watch. Show two separate
labels, not a single green badge:

- **Due by review cutoff** or **Upcoming**. Equality is due for a compatible
  watch with authorization already known at the cutoff. Date status is a
  scheduling fact for offline review, not evidence freshness or a reminder.
- **Historical follow-up** (`historical-only`) or **Matching evidence in the
  current snapshot** (`current-snapshot`). The second label requires the
  current evidence check; it does not give the old exhibit a new date. If the
  earlier event aged out or was not reobserved in a comparable supplied view,
  say which. Neither means a sale was withdrawn or never occurred.

A held result does not authorize a due row. Show a bounded reason and next step,
without exposing an unbound watch ID, path, raw exhibit, or private URL. Do not
substitute a different watch or archive. A real pilot remains unsupported even
if the local record is internally consistent.

## Keep the clocks separate

| Label                              | Source of the value                                                                                                                           |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Evidence first available (UTC)** | The original pinned evidence record. Preserve its original value. A later save, reread or file modification does not move it.                 |
| **Archived snapshot cutoff (UTC)** | The fixed as-of time of the exact earlier snapshot.                                                                                           |
| **Archive recorded (UTC)**         | When that pinned snapshot was explicitly recorded in the local archive. It cannot stand in for evidence availability or watch authorization.  |
| **Watch authorized (UTC)**         | The analyst's explicit, scoped choice. The archive must already have been recorded and the earlier cutoff must not be later than that record. |
| **Follow-up due (UTC)**            | The explicit analyst-selected date, not a date predicted from the source, time elapsed or score.                                              |
| **Current review cutoff (UTC)**    | Fixed time for this resolver call. Do not read the wall clock. A future authorization is not known to this review.                            |

Show dates and the reason in plain text before optional details. Include an
exact evidence locator and pin only when the result has bound them and they
are allowed in the local context. Missing timestamps are **Not established**,
never invented at midnight or inferred from timestamps with a different role.

## Fail closed with a useful next step

| Reason family                                                                                                  | Suggested visible wording and action                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `archive-missing`, `archive-ambiguous`                                                                         | **Exact archive not available.** Provide the independently pinned local snapshot associated with this watch; do not pick a similarly named record.                                                   |
| `archive-revoked`                                                                                              | **Archived snapshot revoked.** Leave the watch held; review the revocation and any separately authorized replacement. A same-ID copy does not reinstate it.                                          |
| `archive-pin-mismatch`, `invalid-archive`, `archive-policy-mismatch`, `invalid-registry`, `archive-size-limit` | **Archive could not be checked.** Inspect the supplied local record, independently retained pin and approved scope. Rehashing the incoming record is not independent confirmation.                   |
| `unbound-request`, `comparison-unavailable`                                                                    | **Cannot compare these checkpoints.** Check the permitted scope, mode, window and strictly increasing cutoffs; no alternative event or archive is selected.                                          |
| `archive-coverage-limited`                                                                                     | **Insufficient supplied coverage.** Obtain the intended complete local snapshots before classifying absence. Do not say the evidence was missing or withdrawn.                                       |
| `archive-not-known-at-authorization`, `authorization-not-known`                                                | **Not established at the selected cutoff.** Check the original chronology. Resolve again with an explicitly later allowed cutoff if appropriate; never backdate the archive, availability or choice. |
| `watch-evidence-held`                                                                                          | **Evidence held for human review.** Check the exact witness, issuer and event anchor, or a review/alias conflict. Older evidence does not clear the conflict.                                        |
| `invalid-input`, `not-offline-fixture`                                                                         | **Cannot evaluate this watch here.** Check the local input format. This fixture workflow does not accept real-pilot evidence.                                                                        |

## One worked case

In a fictional test, Reed Pump's passage became available **12 Oct 2026 at
08:50 UTC**, the earlier snapshot cutoff was **09:00 UTC**, and the local
archive was pinned at **09:08 UTC**. The analyst authorized this exact watch
**13 Oct at 15:00 UTC**, due **20 Oct at 10:00 UTC**. The complete supplied
current review uses that exact due cutoff and does not reobserve the event.
Display **Due by review cutoff** and **Historical follow-up**, keeping the
older passage and date. Do not give Reed Pump a discovery slot because of it.
Record the archive after the authorization, revoke the record, or supply only a
partial later report instead: each must hold with its own safe reason, not
return the earlier result.

## Do not confuse one result with a merged due view

One compatible archive and watch do not implement a multi-archive queue. An
explicit future five-slot due view would need to deduplicate exact scoped event
identities, reconcile conflicting or revoked choices without fallback, order
eligible dates deterministically, and disclose caps, withheld counts and
historical labels. It must not count held watches as due or mix them into
fresh discovery. This resolver proves none of that aggregation or any real
workflow, source authenticity, sale intent, or investment value.

For eventual UI acceptance, verify the chronology, equality boundary and
held variants at 320 CSS pixels. Keep explicit text labels and the next action
visible without hover, color or JavaScript; give optional pin details a native
keyboard-operable disclosure with visible focus. This note does not add the
view, a merged ranking, archive imports, automated loading, scheduling,
notifications or any outbound action.
