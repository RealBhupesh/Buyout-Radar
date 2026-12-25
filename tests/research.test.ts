import { expect, it } from "vitest";
import { DEMO_COMPANIES } from "../apps/web/lib/demo";
import {
  analyze,
  screen,
  DEFAULT_BUY_BOX,
  screeningRow,
  buyBoxChecks,
  inBuyBox,
} from "../apps/web/lib/research";
import { screeningRows } from "../apps/web/lib/repository";
import { researchCsv } from "../apps/web/lib/research-export";
import { isBuyBox, isScreens } from "../apps/web/lib/workflow";
import { screenPilotResearch } from "../apps/web/lib/analyst";
import { PILOT_COMPANIES } from "../apps/web/lib/pilot";
import {
  validateFinancials,
  companyAssumptions,
} from "../packages/engine/src/index";
it("distinguishes bad evidence from an unfunded scenario", () => {
  expect(analyze(DEMO_COMPANIES[17]).status).toBe("incomplete");
  const c = {
    ...DEMO_COMPANIES[0],
    financials: DEMO_COMPANIES[0].financials.map((f) => ({
      ...f,
      capex: f.revenue * 0.8,
    })),
  };
  expect(analyze(c).status).toBe("unfunded");
  expect(analyze(c).irr).toBeNull();
});
it("keeps empty histories visible without a crash or fabricated model", () => {
  const c = { ...DEMO_COMPANIES[0], financials: [] };
  expect(() => analyze(c)).not.toThrow();
  expect(analyze(c).model).toBeNull();
  expect(analyze(c).status).toBe("incomplete");
  expect(companyAssumptions(c)).toBeDefined();
  expect(screeningRow(c).latest).toBeUndefined();
  expect(researchCsv([screeningRow(c)])).toBe(researchCsv([analyze(c)]));
});
it("sends compact research rows with identical rankings and CSV fields", () => {
  const full = DEMO_COMPANIES.map(analyze);
  const compact = screeningRows(DEMO_COMPANIES);
  expect(compact).toBe(screeningRows(DEMO_COMPANIES));
  for (const row of compact) {
    expect(row.company).not.toHaveProperty("financials");
    expect(row.company).not.toHaveProperty("sources");
    expect(row.model ?? {}).not.toHaveProperty("projections");
  }
  expect(JSON.stringify(compact).length).toBeLessThan(
    JSON.stringify(DEMO_COMPANIES).length / 10,
  );
  for (const sort of ["irr", "conversion", "marketCap"] as const) {
    for (const onlyQualified of [true, false]) {
      const box = { ...DEFAULT_BUY_BOX, sort, onlyQualified };
      expect(researchCsv(screen(compact, box))).toBe(
        researchCsv(screen(full, box)),
      );
    }
  }
});
it("rechecks independent reads even when their IDs match a demo company", () => {
  const companies = [{ ...DEMO_COMPANIES[0], qualityIssues: [] as string[] }];
  expect(screeningRows(companies)[0].valid).toBe(true);
  companies[0].qualityIssues.push("Source withdrawn");
  expect(screeningRows(companies)[0]).toMatchObject({
    status: "incomplete",
    valid: false,
    irr: null,
    issues: ["Source withdrawn"],
  });
});
it("explains the same four criteria used by the shortlist", () => {
  const rows = screeningRows(DEMO_COMPANIES);
  for (const row of rows) {
    const checks = buyBoxChecks(row, DEFAULT_BUY_BOX);
    expect(Object.values(checks).every(Boolean)).toBe(
      inBuyBox(row, DEFAULT_BUY_BOX),
    );
  }
  expect(buyBoxChecks(rows[0], DEFAULT_BUY_BOX)).toMatchObject({
    irr: false,
    marketCap: false,
    pledge: false,
  });
  const matched = screen(rows, { ...DEFAULT_BUY_BOX, onlyQualified: true })[0];
  expect(buyBoxChecks(matched, DEFAULT_BUY_BOX)).toEqual({
    irr: true,
    marketCap: true,
    pledge: true,
    conversion: true,
  });
  expect(
    inBuyBox(
      { ...matched, cash: { averageConversion: null } },
      { ...DEFAULT_BUY_BOX, minConversion: 0 },
    ),
  ).toBe(false);
});
it("combines saved research, model readiness and trimmed search without classifying filing pilots", () => {
  const rows = screeningRows(DEMO_COMPANIES);
  const pilot = PILOT_COMPANIES[0];
  for (const readiness of ["complete", "incomplete", "unfunded"] as const) {
    const box = { ...DEFAULT_BUY_BOX, readiness };
    const matches = screen(rows, box);
    expect(matches.length).toBeGreaterThan(0);
    expect(matches.every((r) => r.status === readiness)).toBe(true);
    const first = matches[0];
    const search = " " + first.company.ticker.toLowerCase() + " ";
    expect(screen(rows, { ...box, search }, [first.company.id])).toEqual([
      first,
    ]);
    expect(screen(rows, box, [])).toEqual([]);
    expect(
      screenPilotResearch([pilot], [pilot.id], box, [], "All stages", "all"),
    ).toEqual([]);
    expect(isScreens([{ id: "saved-1", name: "By status", box }])).toBe(true);
  }
  expect(isBuyBox(DEFAULT_BUY_BOX)).toBe(true);
  expect(isBuyBox({ ...DEFAULT_BUY_BOX, readiness: "unknown" })).toBe(false);
});
it("rejects an omitted financial field", () => {
  const years = DEMO_COMPANIES[0].financials.map((f) => ({ ...f }));
  delete (years[0] as Partial<(typeof years)[0]>).capex;
  expect(validateFinancials(years).length).toBeGreaterThan(0);
});
it("sorts unavailable returns last and search respects the actual company universe", () => {
  const rows = DEMO_COMPANIES.map(analyze),
    sorted = screen(rows, DEFAULT_BUY_BOX);
  expect(sorted.at(-1)!.irr).toBeNull();
  expect(
    screen(rows, { ...DEFAULT_BUY_BOX, search: "SIM001" }).map(
      (r) => r.company.id,
    ),
  ).toEqual(["demo-01"]);
});
