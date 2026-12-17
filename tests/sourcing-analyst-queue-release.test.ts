import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { planSourcingAnalystQueue } from "../pipeline/sourcing/analyst-queue.ts";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";
import { intakeSourcingPacket } from "../pipeline/sourcing/intake.ts";

const packetBytes = readFileSync(
  new URL("../docs/examples/sourcing-packet.json", import.meta.url),
);
const packetSha256 =
  "2c3471efd3e22ddc6af94b9af76c21c175cf432f74cfd8f1c9c0f5c672a63444";

function packetReport(packet: unknown) {
  const admitted = intakeSourcingPacket(packet);
  if (!admitted.report) throw new Error("Fixture packet was not admitted.");
  return admitted.report;
}

it("preserves the existing packet's ranked evidence and holds dated work outside an empty partial view", () => {
  expect(createHash("sha256").update(packetBytes).digest("hex")).toBe(
    packetSha256,
  );
  const packet = JSON.parse(packetBytes.toString("utf8"));
  const scopeId = "release-partial-check";
  const prior = {
    scopeId,
    snapshotId: "fixture-prior",
    intakeStatus: "ok" as const,
    report: packetReport(packet),
  };
  const originalReport = JSON.stringify(prior.report);
  const defaultQueue = planSourcingAnalystQueue({ current: prior });
  if (defaultQueue.status !== "ok") throw new Error(defaultQueue.issue);
  expect(defaultQueue.discovery).toMatchObject({
    diversified: false,
    maxPerSector: null,
    displaced: [],
  });
  expect(
    defaultQueue.discovery.selected.map(({ companyId, score }) => [
      companyId,
      score,
    ]),
  ).toEqual([
    ["sim-kestrel", 97],
    ["sim-harbor", 74],
    ["sim-cedar", 72],
  ]);
  expect(
    defaultQueue.discovery.selected.map(
      ({ dedupeKey, eventOn, firstAvailableOn, confidence }) => ({
        dedupeKey,
        eventOn,
        firstAvailableOn,
        confidence,
      }),
    ),
  ).toEqual(
    prior.report.candidates.map(({ trigger }) => ({
      dedupeKey: trigger.dedupeKey,
      eventOn: trigger.eventOn,
      firstAvailableOn: trigger.firstAvailableOn,
      confidence: trigger.confidence,
    })),
  );

  const asOf = "2026-12-18T09:00:00.000Z";
  const current = {
    scopeId,
    snapshotId: "fixture-partial",
    intakeStatus: "partial" as const,
    report: packetReport({ ...packet, asOf, observations: [] }),
  };
  const comparison = compareSourcingSnapshots(prior, current);
  if (!prior.report.asOf) throw new Error("Fixture cutoff missing.");
  const trigger = prior.report.candidates[0].trigger;
  const { sourceId, sha256, locator } = trigger.evidence[0];
  const frozenWatch = {
    scopeId,
    snapshotId: prior.snapshotId,
    dedupeKey: trigger.dedupeKey,
    decision: "watch" as const,
    authorizedOn: prior.report.asOf,
    dueOn: asOf,
    anchor: { sourceId, sha256, locator },
  };
  const queue = planSourcingAnalystQueue({
    current,
    comparison,
    watches: [frozenWatch],
    diversification: { maxPerSector: 1, assignments: [] },
  });
  if (queue.status !== "ok") throw new Error(queue.issue);
  expect(
    comparison.rows.find(({ id }) => id === trigger.dedupeKey)?.status,
  ).toBe("not-visible-in-slice");
  expect(queue.discovery).toMatchObject({
    diversified: true,
    eligibleCompanies: 0,
    visibleCandidates: 0,
    selected: [],
    displaced: [],
  });
  expect(queue.followUp).toMatchObject({
    selected: [],
    deferred: [],
    upcomingCount: 0,
    nextDueOn: null,
    held: [{ dedupeKey: trigger.dedupeKey, reason: "current-evidence-held" }],
  });
  expect(JSON.stringify(prior.report)).toBe(originalReport);
  expect(queue.boundary).toMatch(
    /not evidence of urgency, a new event, or withdrawal/i,
  );
});
