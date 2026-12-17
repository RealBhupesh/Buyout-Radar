# Prepare an offline research brief

Start from a deliberately watched opportunity in the [sourcing inbox](sourcing-inbox.md). A brief uses one exact event, one scope and one snapshot. It preserves the public-source coordinates already in the shortlist, not the raw exhibit, confidential analyst notes, a trading signal, or an investment decision.

## Browser

On `/signals/inbox`, inspect the selected event and source references. Choose **Watch**, then explicitly prepare a brief for that event. The demo uses the checked-in fictional snapshots and browser-local decisions. If the current evidence is missing, the record is historical-only or the scope has changed, stop for review rather than create something that looks refreshed. Review the preview before downloading; the download makes no external request.

## Local command

From the same scoped run, export `shortlist.json`. Record the scope, current snapshot digest, event key and shortlist SHA-256 when exporting and reviewing it, then keep the pin separately. Recomputing a digest over a modified copy cannot establish that it is the originally reviewed export.

```sh
npm run --silent sourcing:deal-brief -- \
  --scope="$scope_id" \
  --snapshot="$current_snapshot_id" \
  --event="$company_and_event" \
  --expect-sha256="$reviewed_shortlist_sha256" \
  --format=md < shortlist.json > draft-deal-brief.md
```

`company_and_event` is the exact `companyId/eventId` from the watched row. Use default `--format=json` for a machine-readable result. The bounded command takes its data on stdin only; it never reads caller-selected paths or URLs itself.

The CLI issues a draft only from a **fictional (synthetic)** shortlist. An exact file pin protects replay integrity but does not attest how evidence was obtained. A filing-labeled shortlist is held with `lineage-not-attested` until the original replay-versus-real source lineage can be preserved and checked across the workflow. The command cannot authenticate publishers.

Exit 0, byte-pinned fictional input supports a draft for the requested event. Exit 3, a valid historical-only or insufficient record needs review; Markdown mode emits no artifact on stdout. Exit 2, the input or trust pins do not match. Independently check publisher claims before relying on any evidence.

A draft is a handoff for human research. Ranking is a point-in-time sorting aid, not probability or valuation. "Not re-observed" is not a withdrawal. Unknown transaction structure, sale process, approvals and valuation remain questions, not filled-in assumptions.
