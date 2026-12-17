# Sourcing follow-up and discovery: interaction acceptance

**Proposed, fixture-only.** Keep the [default sourcing signals](sourcing-signals.md)
and [snapshot inbox](sourcing-inbox.md) unchanged. Follow-up answers **what did I
choose to revisit by this date?** Discovery answers **what else from this same
eligible snapshot might I inspect?** Neither asks whether a company is for sale.
Do not mount a new view until both frozen fictional corpora and the offline
coverage and lineage gates have been checked.

## Dated watchlist follow-up

- Require an explicit analyst watch choice, canonical event identity, exact
  scope and checkpoint/snapshot binding, and a separately supplied `dueOn`. No
  date is inferred from the event date, age, triage rank or a new read of the same
  exhibit. In the fixture, dates are UTC and tested against the stated review
  cutoff, not the wall clock. Do not carry a choice to another scope, event alias
  or changed checkpoint without a separately recorded choice.
- Default to **Due by cutoff**. An item is due at `dueOn <= cutoff`, upcoming when
  later, and **No follow-up date** when no date was supplied. Use **Check
  follow-up date** for a malformed or ambiguous date; it does not count as
  due. Show a distinct **Needs evidence review** explanation if a validated earlier watch
  can be shown but its current evidence is held. Do not count that row as an
  eligible current signal or treat an unsupported watch binding as due.
- Sort the dated work by due time, then stable event identity for ties. Show at
  most **five** results in a lane; if more than five qualify, disclose the
  displayed and qualifying counts. Skip unqualified slots rather than filling
  to five. Order reflects analyst scheduling, not deal priority.
- Each row puts **Follow-up due**, **Why here** and a distinct **Evidence at
  cutoff** label before source details. Show the exact selected evidence locator
  and pin, publication time and first availability when known. Historical
  evidence keeps its date and an explicit **Historical follow-up** label. A due
  date or newer copy of the same exhibit does not make evidence fresh.
- Say **Not observed again in this comparison** only when a comparable supplied
  view supports it. Use **Not visible in this sample** for partial or bounded
  inputs. Neither means withdrawn or nonexistent. A present-day hold cannot
  clear itself by falling back to an older accepted exhibit. If the only useful
  action is to review missing or conflicting evidence, say that.

## Optional diversified discovery

- Leave the existing rank, score and order intact. Only show a separate
  **Diversified discovery · fictional sample** view if the selector qualifies in
  both frozen evaluations and the same snapshot and source policy can be pinned.
  Without a qualified output, say **Discovery not available for this sample**;
  do not replace it with a new ranking or silently substitute default rows.
- Start with the same eligible, pinned candidate universe and unchanged default
  scores. An explicitly named freshness filter can only narrow it. Unaudited,
  held, future, or out-of-scope observations cannot fill a slot; re-reading an
  older witness or using another alias does not create a new issuer or signal.
- Show at most **five** suggestions, with **Default rank** where provided and
  **Why shown** for each selected item. Explain the actual rule, for example
  “different recorded industry among eligible candidates”, “keeps one item from
  this issuer”, or “uses primary-source evidence in this sample”. Use the supplied
  sector and confidence only. **Industry not supplied** is not evidence of a
  new sector or a category to use to inflate diversity.
- Explain when a candidate shown by the default first five is displaced: show
  both lists' identities under **What differed from the default five**, record
  the selector's reason, and leave all default scores unmodified. If fewer
  than five qualify, say how many qualified under the displayed policy.
  Diversification changes which fictional items are shown, not evidence quality,
  investment merit, or the original shortlist.

## Worked interaction examples

Use frozen QA identities for release assertions. The names below illustrate
copy only and must not become evaluator labels. The example review cutoff is
**18 Dec 2026 at 09:00 UTC**; this page does not consult the current date.

| Supplied case                                                                                                                              | Visible result                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Older watched Atlas press notice, bound to the exact prior exhibit; due 18 Dec at 08:59 UTC. No later matching event in a comparable view. | **Due by cutoff**, **Historical follow-up**, earlier source/date and **Not observed again in this comparison**; no implication of withdrawal. Keep out of discovery unless separate current eligible evidence qualifies there. |
| Watched Briar item due exactly at 09:00 UTC, but current evidence is held.                                                                 | At the equality boundary; explain **Needs evidence review** and give the hold reason. Don't clear or promote it using earlier evidence.                                                                                        |
| Watched Cedar item due 09:01 UTC.                                                                                                          | **Upcoming**, with the exact date/time. It does not enter the default due list.                                                                                                                                                |
| Unwatched Dock item has the highest current, eligible default score.                                                                       | It may appear in eligible discovery; no due date or follow-up merely because it ranks first.                                                                                                                                   |
| Same Atlas pin re-read today, or absence of a comparable newer sample.                                                                     | Evidence date doesn't move; a limited view shows **Not visible in this sample**, not **withdrawn** or **new**.                                                                                                                 |
| Another source uses an alias for a listed issuer; a candidate lacks an industry; a held candidate would otherwise fill slot five.          | No alias duplication, no guessed industry, and no ranking or promotion for the held item. Leave a slot open when fewer than five qualify.                                                                                      |

## Release acceptance

1. Use the two separately frozen fictional corpora, including their three
   as-of/lookback settings. Verify both lanes, near each cutoff and with
   unresolved/missing input. Capture exact visible identity/order, five-slot
   caps, exclusions, cutoff, stable source references, and whether defaults were
   displaced. Confirm the existing signals/inbox output stays unchanged. Do not
   tune the selector against the frozen labels.
2. At 320 CSS pixels and 200% text zoom, keep the cutoff, status, due time,
   evidence-age label and explanation visible without sideways page scrolling
   or reliance on color. Use native links to each independently named section
   and keyboard-operable, labeled filters. State the active filter, explain
   empty results, and preserve focus on the control after a change. Provide a
   visible focus indicator. Check evidence disclosures with Tab and Enter/Space;
   dates and digests must wrap. Keep the initial labels and evidence reachable
   without JavaScript; if optional filtering needs JavaScript, say so plainly.
3. The fictional fixture and visible text require no remote requests, uploads,
   shared backend, reminders, email, agent approval or scheduling. Clicking a
   label or setting a filter cannot produce or approve evidence, advance an
   event, or contact anyone. Report no market-coverage or deal-quality metric
   from the test.
