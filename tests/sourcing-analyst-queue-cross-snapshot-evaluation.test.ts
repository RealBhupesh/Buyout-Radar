import { expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing.ts";
import { planSourcingAnalystQueue } from "../pipeline/sourcing/analyst-queue.ts";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";

it("does not reintroduce a comparator-held renamed archive into optional discovery", () => {
  const archive: SourcingSignal = {
    companyId: "invented-cross-snapshot-issuer",
    eventId: "archived-perimeter",
    kind: "divestiture",
    eventOn: "2027-10-02T12:00:00.000Z",
    publishedOn: "2027-10-03T12:00:00.000Z",
    availableOn: "2027-10-04T12:00:00.000Z",
    evidence: {
      kind: "primary",
      sourceId: "fictional-cross-snapshot-document",
      sha256: "a".repeat(64),
      title: "Invented archive",
      locator: "Section 7",
      url: null,
    },
  };
  const apparentNew: SourcingSignal = {
    ...archive,
    eventId: "reassigned-identifier",
    eventOn: "2027-11-07T12:00:00.000Z",
    publishedOn: "2027-11-07T15:00:00.000Z",
    availableOn: "2027-11-07T16:00:00.000Z",
    evidence: { ...archive.evidence, locator: "SECTION 7" },
  };
  const unrelated: SourcingSignal = {
    companyId: "invented-independent-issuer",
    eventId: "current-independent-notice",
    kind: "management-transition",
    eventOn: "2027-11-04T12:00:00.000Z",
    publishedOn: "2027-11-05T12:00:00.000Z",
    availableOn: "2027-11-05T16:00:00.000Z",
    evidence: {
      kind: "primary",
      sourceId: "fictional-independent-document",
      sha256: "b".repeat(64),
      title: "Invented independent notice",
      locator: "Paragraph 7",
      url: null,
    },
  };
  const snapshot = (
    snapshotId: string,
    asOf: string,
    observations: SourcingSignal[],
  ) => ({
    snapshotId,
    scopeId: "fictional-cross-snapshot-evaluation",
    intakeStatus: "ok" as const,
    report: rankSourcingSignals(asOf, observations, { lookbackDays: 14 }),
  });
  const prior = snapshot("archived-scope", "2027-10-04T12:00:00.000Z", [
    archive,
  ]);
  const current = snapshot("changed-scope", "2027-11-08T12:00:00.000Z", [
    apparentNew,
    unrelated,
  ]);
  const comparison = compareSourcingSnapshots(prior, current);
  const renamedKey = apparentNew.companyId + "/" + apparentNew.eventId;
  expect(comparison.status).toBe("ok");
  expect(comparison.rows.find((row) => row.id === renamedKey)).toMatchObject({
    status: "review",
    reason: "cross-snapshot-evidence-alias",
  });
  expect(current.report.candidates[0].trigger.dedupeKey).toBe(renamedKey);
  const originalReport = JSON.stringify(current.report);

  const plan = planSourcingAnalystQueue({
    current,
    comparison,
    diversification: {
      maxPerSector: 2,
      assignments: [
        { companyId: archive.companyId, sectorId: "fictional-hardware" },
        { companyId: unrelated.companyId, sectorId: "fictional-components" },
      ],
    },
  });
  expect(plan.status).toBe("ok");
  if (plan.status !== "ok") throw new Error(plan.issue);
  expect(
    plan.discovery.selected.map((candidate) => candidate.dedupeKey),
  ).toEqual([unrelated.companyId + "/" + unrelated.eventId]);
  expect(plan.discovery).toMatchObject({
    comparisonGate: {
      status: "matched",
      held: [
        {
          companyId: apparentNew.companyId,
          dedupeKey: renamedKey,
          originalRank: 1,
          reason: "review",
        },
      ],
    },
  });
  expect(plan.discovery.selected[0]).toMatchObject({
    originalRank: 2,
    score: current.report.candidates[1].score,
    firstAvailableOn: unrelated.availableOn,
  });
  expect(JSON.stringify(current.report)).toBe(originalReport);

  const standalone = planSourcingAnalystQueue({ current });
  const comparedDefault = planSourcingAnalystQueue({ current, comparison });
  expect(JSON.stringify(comparedDefault)).toBe(JSON.stringify(standalone));
  for (const missingOrWrong of [
    undefined,
    {
      ...comparison,
      current: { ...comparison.current!, snapshotId: "wrong-receipt" },
    },
  ]) {
    const unqualified = planSourcingAnalystQueue({
      current,
      comparison: missingOrWrong,
      diversification: { maxPerSector: 2, assignments: [] },
    });
    expect(unqualified).toMatchObject({
      status: "ok",
      discovery: {
        selected: [],
        comparisonGate: { status: "unavailable", held: [] },
      },
    });
  }
});
