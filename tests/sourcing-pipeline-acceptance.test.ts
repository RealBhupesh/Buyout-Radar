import { afterEach, expect, it, vi } from "vitest";
import {
  buildOfflineDealBrief,
  sha256DealBriefInput,
} from "../pipeline/sourcing/deal-brief.ts";
import { prepareSourcingInbox } from "../pipeline/sourcing/inbox.ts";
import {
  replayApprovedCollection,
  stageCollectedSourcingWitness,
} from "../pipeline/sourcing/offline-collection.ts";
import { exportSourcingShortlist } from "../pipeline/sourcing/shortlist-export.ts";
import {
  APPROVED_ISSUER,
  CANDIDATE_SELECTION,
  FIRST_AVAILABLE_ON,
  FIRST_CAPTURED_ON,
  FIRST_EVENT_ID,
  FIRST_EVENT_ON,
  FIRST_HTML,
  FIRST_PACKET_SOURCE,
  FIRST_PASSAGE,
  FIRST_REVIEWED_ON,
  REGISTRY,
  SCOPE_ID,
  SOURCE_ID,
  SOURCE_ORACLE,
  URL,
  delivered,
  sha256,
} from "./fixtures/sourcing-offline-collection-holdout.ts";

const request = { sourceId: SOURCE_ID, now: FIRST_CAPTURED_ON };
const dedupeKey = `${APPROVED_ISSUER}/${FIRST_EVENT_ID}`;
const localMarker = "fixture-operator-only-note";
const alternateUrl = URL + "?download=fixture-preview";
const artifact = FIRST_HTML.replace(
  "</article></main>",
  `</article></main><footer><a href="${alternateUrl}">${localMarker}</a></footer>`,
);

afterEach(() => vi.unstubAllGlobals());

it("keeps the approved saved-capture workflow fictional through a scoped, current, local brief", async () => {
  const network = vi.fn(() => {
    throw new Error("Fictional acceptance must stay offline.");
  });
  vi.stubGlobal("fetch", network);

  const held = await replayApprovedCollection(request, {
    registry: REGISTRY,
    transport: ({ now }) => delivered(alternateUrl, now, artifact),
  });
  expect(held).toMatchObject({ status: "held", reason: "source-url-mismatch" });
  expect(held).not.toHaveProperty("capture");
  expect(JSON.stringify(held)).not.toContain(alternateUrl);

  const captured = await replayApprovedCollection(request, {
    registry: REGISTRY,
    transport: ({ sourceUrl, now }) => delivered(sourceUrl, now, artifact),
  });
  if (captured.status !== "captured") throw new Error(captured.reason);
  expect(captured.receipt.htmlSha256).toBe(sha256(artifact));
  expect(captured.receiptSha256).not.toBe(captured.receipt.htmlSha256);

  const candidate = stageCollectedSourcingWitness(
    captured,
    {
      decision: "include",
      expectedReceiptSha256: captured.receiptSha256,
      expectedCaptureSha256: captured.receipt.htmlSha256,
      companyId: APPROVED_ISSUER,
      packetSourceId: FIRST_PACKET_SOURCE,
      selection: CANDIDATE_SELECTION,
      eventId: FIRST_EVENT_ID,
      eventKind: "strategic-review",
      eventOn: FIRST_EVENT_ON,
      availableOn: FIRST_AVAILABLE_ON,
      reviewedOn: FIRST_REVIEWED_ON,
    },
    { registry: REGISTRY },
  );
  if (candidate.status !== "candidate") throw new Error(candidate.reason);
  expect(candidate).toMatchObject({
    mode: "offline-replay",
    source: { sha256: SOURCE_ORACLE.first.witnessSha256 },
    observation: { locator: "article paragraph 1" },
  });

  // Re-admit the invented example explicitly as synthetic after the capture
  // validator's stricter publisher/host checks; never pass replay as filing data.
  const packet = {
    schemaVersion: 1,
    mode: "synthetic",
    lookbackDays: 30,
    sources: [{ ...candidate.source, url: null }],
    observations: [candidate.observation],
  };
  function compare(asOf: string) {
    const accepted = prepareSourcingInbox({
      schemaVersion: 1,
      scopeId: SCOPE_ID,
      prior: {
        snapshotId: "capture-prior",
        packet: { ...packet, asOf: "2027-02-12T07:59:59.998Z" },
      },
      current: { snapshotId: "capture-current", packet: { ...packet, asOf } },
    });
    if (!accepted.comparison || accepted.comparison.status !== "ok")
      throw new Error(
        "fictional captures did not produce comparable snapshots",
      );
    return {
      comparison: accepted.comparison,
      snapshotId: accepted.current.snapshotId,
    };
  }
  const watch = (snapshotId: string) => ({
    scopeId: SCOPE_ID,
    snapshotId,
    dedupeKey,
    decision: "watch",
  });
  function shortlist(view: ReturnType<typeof compare>, pin = view.snapshotId) {
    const output = exportSourcingShortlist(view.comparison, [watch(pin)], {
      format: "json",
    });
    if (output.status !== "ok") throw new Error(output.issue);
    return output;
  }
  async function build(text: string, snapshotId: string) {
    return buildOfflineDealBrief({
      shortlistJson: text,
      expectedShortlistSha256: await sha256DealBriefInput(text),
      scopeId: SCOPE_ID,
      currentSnapshotId: snapshotId,
      dedupeKey,
    });
  }

  const before = compare("2027-02-12T07:59:59.999Z");
  const notAvailable = shortlist(before);
  expect(notAvailable.rows).toBe(0);
  expect(await build(notAvailable.text, before.snapshotId)).toEqual({
    status: "invalid",
    reason: "selection-not-found",
  });

  const current = compare(FIRST_AVAILABLE_ON);
  const selected = shortlist(current);
  expect(selected.rows).toBe(1);
  const brief = await build(selected.text, current.snapshotId);
  if (brief.status !== "ready") throw new Error(brief.reason);
  expect(brief.brief).toMatchObject({
    mode: "synthetic",
    scopeId: SCOPE_ID,
    dedupeKey,
    current: { snapshotId: current.snapshotId, asOf: FIRST_AVAILABLE_ON },
    references: [
      {
        sourceId: FIRST_PACKET_SOURCE,
        sha256: SOURCE_ORACLE.first.witnessSha256,
        locator: "article paragraph 1",
        availableOn: FIRST_AVAILABLE_ON,
      },
    ],
  });
  expect(brief.markdown).toContain("Fictional examples");
  expect(brief.markdown).toContain("not independently authenticated");
  for (const result of [selected.text, JSON.stringify(brief)]) {
    for (const excluded of ["<!doctype", localMarker, URL, FIRST_PASSAGE])
      expect(result).not.toContain(excluded);
  }

  const refreshed = compare("2027-02-12T08:00:00.001Z");
  expect(refreshed.snapshotId).not.toBe(current.snapshotId);
  expect(shortlist(refreshed, current.snapshotId).rows).toBe(0);
  expect(await build(selected.text, refreshed.snapshotId)).toEqual({
    status: "invalid",
    reason: "shortlist-snapshot-mismatch",
  });
  expect(network).not.toHaveBeenCalled();
});
