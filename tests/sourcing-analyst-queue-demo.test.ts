import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing.ts";
import { planSourcingAnalystQueue } from "../pipeline/sourcing/analyst-queue.ts";
import {
  buildFictionalAnalystQueueFixtures,
  buildFictionalAnalystQueueSources,
} from "../pipeline/sourcing/analyst-queue-demo.ts";

describe("fixed fictional analyst-queue walkthrough", () => {
  it("pins only synthetic inline excerpts and reproduces the exact canonical default", () => {
    const { prior, current, currentAsOf } = buildFictionalAnalystQueueSources();
    const fixtures = buildFictionalAnalystQueueFixtures();
    for (const row of [...prior, ...current]) {
      expect(row.signal.evidence.url).toBeNull();
      expect(row.excerpt.startsWith("Fictional analyst-queue example")).toBe(
        true,
      );
      expect(row.signal.evidence.sha256).toBe(
        createHash("sha256").update(row.excerpt, "utf8").digest("hex"),
      );
    }
    const ranked = rankSourcingSignals(
      currentAsOf,
      current.map(({ signal }) => signal),
      {
        mode: "synthetic",
        lookbackDays: 30,
      },
    );
    expect(JSON.stringify(fixtures.standard.current.report)).toBe(
      JSON.stringify(ranked),
    );
    const report = planSourcingAnalystQueue(fixtures.standard);
    if (report.status !== "ok") throw new Error(report.issue);
    expect(report.asOf).toBe("2026-12-18T09:00:00.000Z");
    expect(report.mode).toBe("synthetic");
    expect(report.discovery.comparisonGate).toBeUndefined();
    expect(report.discovery.selected.map(({ companyId }) => companyId)).toEqual(
      ["alder", "birch", "cedar", "dogwood", "elm"].map(
        (name) => "fictional-workflow-" + name,
      ),
    );
    expect(report.discovery.selected.map(({ score }) => score)).toEqual(
      ranked.candidates.slice(0, 5).map(({ score }) => score),
    );
    expect(report.followUp.selected).toMatchObject([
      {
        companyId: "fictional-archive-hemlock",
        dueOn: "2026-12-18T09:00:00.000Z",
        evidenceStatus: "historical-only",
        notReobservedReason: "aged-out",
      },
    ]);
    expect(report.followUp.nextDueOn).toBe("2026-12-18T09:00:00.001Z");
    expect(report.followUp.upcomingCount).toBe(1);
  });

  it("makes displacement, fixed budget and true empty eligibility observable", () => {
    const { optional, empty } = buildFictionalAnalystQueueFixtures();
    const result = planSourcingAnalystQueue(optional);
    const emptyResult = planSourcingAnalystQueue(empty);
    if (result.status !== "ok") throw new Error(result.issue);
    if (emptyResult.status !== "ok") throw new Error(emptyResult.issue);
    expect(result.discovery).toMatchObject({
      budget: 5,
      visibleCandidates: 7,
      eligibleCompanies: 7,
      comparisonGate: { status: "matched", held: [] },
    });
    expect(
      result.discovery.selected.map(({ companyId, sectorId, originalRank }) => [
        companyId,
        sectorId,
        originalRank,
      ]),
    ).toEqual([
      ["fictional-workflow-alder", "workflow-software", 1],
      ["fictional-workflow-birch", "workflow-software", 2],
      ["fictional-industrial-fir", "industrial-equipment", 6],
      ["fictional-services-ginkgo", "field-services", 7],
    ]);
    expect(
      result.discovery.displaced.map(({ originalRank }) => originalRank),
    ).toEqual([3, 4, 5]);
    expect(result.followUp).toMatchObject({
      selected: [
        {
          companyId: "fictional-archive-hemlock",
          evidenceStatus: "historical-only",
        },
      ],
      upcomingCount: 1,
      held: [],
      overlapCompanyIds: [],
    });
    expect(emptyResult.discovery).toMatchObject({
      eligibleCompanies: 0,
      visibleCandidates: 0,
      selected: [],
      displaced: [],
      comparisonGate: { status: "matched", held: [] },
    });
    expect(emptyResult.followUp).toMatchObject({
      selected: [],
      deferred: [],
      upcomingCount: 0,
    });
    expect(buildFictionalAnalystQueueFixtures()).toEqual(
      buildFictionalAnalystQueueFixtures(),
    );
  });
});
