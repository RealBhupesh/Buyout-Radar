import { describe, expect, it } from "vitest";
import { tourFacts } from "../apps/web/lib/tour";
import { DEMO_COMPANIES } from "../apps/web/lib/demo";
import type { Coverage } from "../apps/web/lib/coverage";
import type { RealEval } from "../pipeline/eval/real/evaluate";

const coverage: Coverage = {
  builtAt: "2026-11-14",
  method: "m",
  attempted: 10,
  published: 3,
  held: [{ id: "h", name: "Held Co", issues: ["x"] }],
  failed: [],
};
const unmeasured = {
  reports: 0,
  labels: 0,
  accepted: { precision: null, recall: null, f1: null },
  realWorldAccuracy: null,
} as unknown as RealEval;

describe("tourFacts", () => {
  const companies = DEMO_COMPANIES.slice(0, 3).map((c) => ({
    ...c,
    sources: c.sources.map((s) => ({ ...s, kind: "filing" as const })),
  }));

  it("counts published companies and filing-backed figures", () => {
    const f = tourFacts(companies, coverage, unmeasured);
    expect(f.data).toEqual({
      companies: 3,
      held: 1,
      // Reported inputs only: derived EBITDA and the exchange price are not counted.
      figures: companies.reduce(
        (s, c) =>
          s +
          c.sources.filter(
            (r) => r.field !== "ebitda" && r.field !== "marketCap",
          ).length,
        0,
      ),
    });
  });

  it("reports the funnel from the universe to the shortlist", () => {
    const f = tourFacts(companies, coverage, unmeasured);
    expect(f.funnel.screened).toBe(3);
    expect(f.funnel.shortlisted).toBeGreaterThanOrEqual(0);
    expect(f.funnel.shortlisted).toBeLessThanOrEqual(3);
  });

  it("says not yet measured when accuracy is withheld", () => {
    expect(tourFacts(companies, coverage, unmeasured).accuracy).toBe(
      "Not yet measured: the hand-labelled answer key is not complete.",
    );
  });

  it("states precision and recall once measured", () => {
    const measured = {
      ...unmeasured,
      reports: 8,
      labels: 40,
      accepted: { precision: 0.82, recall: 0.71, f1: 0.76 },
      realWorldAccuracy: 0.76,
    } as RealEval;
    expect(tourFacts(companies, coverage, measured).accuracy).toBe(
      "Precision 82%, recall 71% on 8 held-out annual reports (40 hand-labelled items).",
    );
  });
});
