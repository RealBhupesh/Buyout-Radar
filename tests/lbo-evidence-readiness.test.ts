import { describe, expect, it } from "vitest";
import {
  DEFAULT_ASSUMPTIONS,
  assessLboEvidence,
  replayEvidenceLbo,
  runEvidenceLbo,
  runLbo,
  type LboEvidenceFact,
  type LboEvidenceScope,
} from "../packages/engine/src/index";
import { runResearchWorkflow } from "../pipeline/research/workflow";
import { base } from "./fixtures";

const scope: LboEvidenceScope = {
  mode: "synthetic",
  companyId: "fixture-foundry",
  basis: "Standalone",
  fiscalYearEnd: "2026-03-31",
};

const facts: LboEvidenceFact[] = (
  Object.keys(base) as (keyof typeof base)[]
).flatMap((metric) =>
  metric === "year"
    ? []
    : [
        {
          ...scope,
          metric,
          status: "verified",
          amount:
            metric === "revenue"
              ? { raw: base[metric] * 100, unit: "INR lakh" }
              : {
                  raw: base[metric],
                  unit: metric === "shares" ? "shares" : "INR crore",
                },
          citation: {
            sourceId: "fixture",
            kind: "synthetic",
            sha256: "a".repeat(64),
            pdfPage: 4,
            header: "2025-26",
            row: metric,
            url: null,
          },
        },
      ],
);

describe("historical inputs are admitted only through exact eligible cells", () => {
  it("keeps the actual workflow's two reviewed cells but does not turn them into LBO eligibility", async () => {
    const report = await runResearchWorkflow({
      mode: scope.mode,
      companyId: scope.companyId,
      basis: scope.basis,
      years: [2025, 2026],
      metrics: ["revenue", "pat"],
    });
    const result = runEvidenceLbo(
      scope,
      report.claims.map((fact) => ({
        ...scope,
        ...fact,
        fiscalYearEnd: fact.year + "-03-31",
      })),
      DEFAULT_ASSUMPTIONS,
    );
    expect(result.evidence.status).toBe("abstained");
    expect(result.evidence.included.map(({ metric }) => metric)).toEqual([
      "revenue",
      "pat",
    ]);
    expect(
      result.evidence.included.map(({ normalized }) => normalized.value),
    ).toEqual([123.4567, -2.505]);
    expect(result.evidence.missing).toHaveLength(facts.length - 2);
    expect(result.model).toBeNull();
    expect(result.replay).toBeNull();
  });

  it("explains wrong basis, period, unit, source mode, and nonverified evidence", () => {
    const [revenue, ebitda, depreciation, interest, taxPaid, pat] = facts;
    const report = assessLboEvidence(scope, [
      { ...revenue, basis: "Consolidated" },
      { ...ebitda, citation: { ...ebitda.citation!, header: "2024-25" } },
      { ...depreciation, amount: { raw: 25, unit: "shares" } },
      {
        ...interest,
        citation: { ...interest.citation!, kind: "official-filing" },
      },
      { ...taxPaid, status: "review" },
      { ...pat, status: "abstained" },
    ]);
    expect(report.included).toEqual([]);
    expect(report.base).toBeNull();
    expect(report.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ metric: "revenue", reason: "out-of-scope" }),
        expect.objectContaining({
          metric: "ebitda",
          reason: "invalid-citation",
        }),
        expect.objectContaining({
          metric: "depreciation",
          reason: "unsupported-unit",
        }),
        expect.objectContaining({
          metric: "interest",
          reason: "invalid-citation",
        }),
        expect.objectContaining({ metric: "taxPaid", reason: "not-verified" }),
        expect.objectContaining({ metric: "pat", reason: "not-verified" }),
      ]),
    );
    expect(report.boundary).toMatch(/not independent verification/);
  });

  it("excludes duplicates and one source cell relabeled as two distinct metrics", () => {
    const [revenue, ebitda, ...rest] = facts;
    const competing = [
      revenue,
      { ...revenue, amount: { raw: 999, unit: "INR crore" as const } },
      {
        ...ebitda,
        citation: { ...revenue.citation!, sourceId: "alias", row: " REVENUE " },
      },
      ...rest,
    ];
    const report = assessLboEvidence(scope, competing);
    expect(report.base).toBeNull();
    expect(report.missing).toEqual(["revenue", "ebitda"]);
    expect(report.excluded.map(({ reason }) => reason)).toEqual([
      "reused-source-cell",
      "duplicate-metric",
      "duplicate-metric",
    ]);
    expect(assessLboEvidence(scope, [...competing].reverse())).toEqual(report);
  });

  it("does not mix different document fingerprints under one source ID", () => {
    const [revenue, ...rest] = facts;
    const mixed = [
      {
        ...revenue,
        citation: { ...revenue.citation!, sha256: "b".repeat(64) },
      },
      ...rest,
    ];
    const result = assessLboEvidence(scope, mixed);
    expect(result.base).toBeNull();
    expect(result.included).toEqual([]);
    expect(result.excluded).toHaveLength(facts.length);
    expect(
      result.excluded.every(
        (fact) => fact.reason === "source-version-mismatch",
      ),
    ).toBe(true);
  });

  it("checks supplied base values and fiscal period without overwriting with expected values", () => {
    expect(assessLboEvidence(scope, facts, base).base).toEqual(base);
    const mismatch = assessLboEvidence(scope, facts, {
      ...base,
      revenue: 999.99,
    });
    expect(mismatch.base).toBeNull();
    expect(mismatch.missing).toContain("revenue");
    expect(mismatch.excluded[0].reason).toBe("expected-value-mismatch");
    expect(
      assessLboEvidence(scope, facts, { ...base, year: 2025 }).base,
    ).toBeNull();
  });

  it("plays a fully evidenced, explicitly illustrative synthetic scenario deterministically", () => {
    const result = runEvidenceLbo(scope, facts, DEFAULT_ASSUMPTIONS);
    expect(result.evidence.status).toBe("input-complete");
    expect(result.replay?.scope.mode).toBe("synthetic");
    expect(result.model).toEqual(runLbo(base, [], DEFAULT_ASSUMPTIONS));
    expect(
      runEvidenceLbo(scope, [...facts].reverse(), DEFAULT_ASSUMPTIONS),
    ).toEqual(result);
    expect(
      replayEvidenceLbo(JSON.parse(JSON.stringify(result.replay))),
    ).toEqual(result);
    const replay = result.replay!;
    replay.facts[0].citation!.header = "2024-25";
    expect(replayEvidenceLbo(replay).model).toBeNull();
  });

  it("keeps observed numeric zero, does not invent absent values or terms", () => {
    const updated = facts.map((fact) =>
      fact.metric === "interest"
        ? { ...fact, amount: { raw: 0, unit: "INR crore" as const } }
        : fact,
    );
    expect(assessLboEvidence(scope, updated).base?.interest).toBe(0);
    expect(
      assessLboEvidence(
        scope,
        updated.filter((f) => f.metric !== "interest"),
      ).base,
    ).toBeNull();
    const result = runEvidenceLbo(scope, updated, {
      ...DEFAULT_ASSUMPTIONS,
      growthRate: NaN,
    });
    expect(result.evidence.status).toBe("input-complete");
    expect(result.model).toBeNull();
    expect(result.modelIssues).toContain("growthRate must be finite");
  });
});
