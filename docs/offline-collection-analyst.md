# Offline collection receipts: analyst reading guide

**Scope:** proposed presentation and release wording for policy checks and replay
of owner-supplied artifacts. This document does not add a screen or enable a
source. The [evidence lab](corporate-html.md) inspects saved evidence; the
[sourcing inbox](sourcing-inbox.md) compares separately prepared packets. Neither
should be presented as a live collection feed.

## Put the decision and its reason first

The first screen should answer: **What did we try, what evidence can I inspect,
and what still needs my judgment?** In a narrow layout, stack these in reading
order rather than showing a horizontal timeline.

1. **Scope and outcome.** Name the configured source and pinned comparison
   window. Label fixture input **Fictional offline replay** or an owner file
   **Supplied capture**. Keep the collection outcome separate from the review
   outcome: **Capture reproduced · Evidence held: exact publication time
   missing** can be true at the same time. If an earlier receipt is still
   admissible under the applicable policy and scope, label it **Earlier accepted
   evidence** with its own scope and time; do not show it under the later
   attempt's status.
2. **Three separately labeled times.** For a held result, put the missing
   timestamp next to the reason, not only inside a disclosure.

   | Label                                | What it tells the analyst                                                                                                                                            | If missing or incomplete                                                                                                         |
   | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
   | Last recorded attempt (UTC)          | The attempt time from the local checkpoint. For a fictional replay, use the fixture's recorded attempt time. Re-running a replay does not create a new source check. | **No attempt recorded**. Do not substitute the run time.                                                                         |
   | Publisher's date or time             | What the supplied evidence says about publication.                                                                                                                   | Show a date as **date only**; do not convert it to midnight. Use **Not stated** if there is no date.                             |
   | Available for this observation (UTC) | When the evidence first became available for this particular observation, separately recorded and checked against the snapshot cutoff.                               | **Not established** if unavailable or unverified. A publisher date, a capture time, and an elapsed interval cannot fill the gap. |

   Show the receipt's `fetchedOn` as **Recorded capture time (UTC)** in evidence
   details, qualified as **fixture** or **supplied** as applicable. It is not the
   latest attempt time or proof of earlier analyst availability.

3. **Evidence and next step.** Keep the document title, exact locator, and
   concise hold reason before optional details. Details can show the policy
   digest, receipt pin, distinct capture and excerpt digests, and warnings,
   when present. A matching digest identifies bytes; it does not authenticate
   the document or endorse a claim. Label reconstructed evidence as such.
   **Inspect saved evidence** and **Review event separately** describe the next
   steps. This slice adds no action button, saved review sync, or packet
   admission UI.

For implementers: `replayApprovedCollection` can return **captured** or
**held**; `stageCollectedSourcingWitness` can return **candidate** or **held**.
Show them as two stages. The latest checkpoint uses `lastAttemptAt` and
`lastOutcome`; its `consecutiveFailures` count describes the checked attempt
history, not publication cadence or issuer status. A candidate witness is not
an admitted event, even when a local capture receipt matches its pin.

## Use outcomes that do not overstate the evidence

| Result                                                          | Analyst-facing wording                                                      | Effect                                                                                                                                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Known receipt replays with the same capture                     | **Same saved evidence**                                                     | No fresh source check, corroboration or new event from the replay. A separate snapshot comparison may say **Unchanged** for the same event even if its score changed.                    |
| Policy, provenance or parser check could not clear the artifact | **Held: [safe reason]** or **Attempt failed: [safe reason]**, as applicable | Keep previously accepted evidence in history. Do not publish observations from the attempted input or add them to the shortlist. A failed or held attempt is not a valid empty snapshot. |
| A comparable packet lacks a matching earlier event              | **Not observed again in this snapshot**                                     | The earlier evidence remains historical. A missing row is not a withdrawal.                                                                                                              |
| The newer packet is incomplete or its coverage is too narrow    | **Not visible in this snapshot**                                            | State the coverage limit. Do not infer whether the event was observed elsewhere.                                                                                                         |
| Evidence can be inspected but a signal has not been classified  | **Evidence ready for event review**                                         | A reviewer must separately check event identity, category, date, locator and availability before preparing a packet. Do not turn an excerpt into a sourcing signal automatically.        |

Reserve **withdrawn** for an explicit supporting source and a separately
reviewed event record. Use **No eligible observations in this packet** only
for a valid empty packet; a failed comparison gets its own explanation.

## Worked example: fictional Finch Fabrication

Assume an owner-supplied fictional issuer bulletin, _Warehouse planning note_,
with the locator **Operations, paragraph 2**. The passage says the board plans
to **review options for a warehouse lease**. It says nothing about selling the
company. All times below are illustrative, not collection measurements.

| Recorded input                                                                                                                                                               | What the analyst should see                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 17 Dec 2026 09:08 UTC offline attempt. Publisher states 09:00 UTC; separately recorded analyst availability is 09:15 UTC.                                                    | At a 09:10 UTC snapshot cutoff, the item is not yet eligible. An offline read of the saved capture does not move availability earlier. A later cutoff can make the observation time-eligible, but the wording still needs manual event classification. |
| Same pinned receipt replayed on 18 Dec.                                                                                                                                      | **Same saved evidence**. Keep the original attempt, publication and availability times. Do not create an event or count this as a second witness.                                                                                                      |
| A different supplied file is checked on 18 Dec 10:02 UTC. Its receipt replays, but the publisher reports “18 Dec 2026” without a time; analyst availability is not recorded. | **Capture reproduced · Evidence held: exact publication time missing**. Show the date-only note and **Availability not established**. Keep the earlier bulletin under earlier evidence, not as if freshly checked. No new signal or shortlist item.    |

If a later **valid comparable packet** omits a previously admitted event, the
inbox may say **Not observed again**. The held file in this example cannot
establish such an omission. Finch is not a takeover candidate based on the
bulletin, and no notification, outreach, transaction, or collector activation
follows from any of these results.

## Acceptance for an analyst-facing release

- At 320 CSS pixels and 200% text zoom, identify the scope, outcome and reason
  before opening details. Allow dates, locators and long digests to wrap or be
  copied without page-level horizontal scrolling. Keep status and text available
  without relying on color, icon, hover or motion.
- Use heading levels in sequence, visible keyboard focus, and a descriptive
  name for each evidence disclosure. At a minimum, test opening and closing
  details with Tab and Enter/Space; verify the focus stays in a predictable
  place. Read the status and each time label in order with a screen reader.
  A static fixture should expose its evidence without JavaScript. Only announce
  a changed result if a later UI actually updates the view.
- In the fixture acceptance record, exercise a repeat, a hold, a valid empty
  packet, and a coverage-limited comparison. Require the exact reason and
  correct times, no accidental promotion to the shortlist, and no network
  operations. The receipt screen should not offer to enable, schedule, or
  approve a live source. Separate [retrieval gates](sourcing-approved-fetch-gates.md)
  and an explicit release decision still apply.

**Release wording, after the corresponding tests pass:** “Offline policy checks
and pinned receipts can replay supplied evidence and show why a record is held.
The analyst decides how to classify the event and whether to include it in a
packet. Live collection, scheduling, and automatic approval remain disabled.”

## Run the fixed local example

```sh
npm run --silent sourcing:replay-collection
```

This command takes no file, URL, credentials or network options. Two invented
capture bodies are generated in memory, and two prewritten fictional reviewer
choices exercise the same source, witness and inbox validators. It prints only
receipts, separate publication/capture/review/availability coordinates and the
comparison row. The exact HTML and selected excerpt are not emitted by this
demo. It uses the stricter packet validation rules intentionally; all result
data still represents a fictional offline example, not available issuer data.
