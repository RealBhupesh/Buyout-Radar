import { describe, expect, it } from "vitest";
import {
  screenFunnel,
  type FunnelCriteria,
  type FunnelRow,
} from "../packages/engine/src/index";

const criteria: FunnelCriteria = {
  minMarketCap: 500,
  maxMarketCap: 5000,
  minFitScore: 60,
  maxNetDebtToEbitda: 2,
  maxDiscountToMarket: 0.1,
  minPromoterPct: 40,
};
type Cells = [
  string,
  boolean,
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  string,
];
const table: Cells[] = [
  ["r1", false, 1000, 70, 0.5, 0.08, 62, "data"],
  ["r2", true, 9000, 70, 0.5, 0.08, 62, "size"],
  ["r3", true, 1000, 45, 0.5, 0.08, 62, "quality"],
  ["r4", true, 1000, null, 0.5, 0.08, 62, "quality"],
  ["r5", true, 1000, 70, 3.5, 0.08, 62, "debt"],
  ["r6", true, 1000, 70, null, null, 62, "debt"],
  ["r7", true, 3308.75, 70, 0.5, -0.626, 70.47, "price"],
  ["r8", true, 1000, 70, 0.5, -0.05, 22, "control"],
  ["r9", true, 1000, 70, 0.5, 0.08, 62, "shortlist"],
];
const rows: FunnelRow[] = table.map(
  ([
    id,
    dataComplete,
    marketCap,
    fitScore,
    netDebtToEbitda,
    hurdleDiscount,
    promoterPct,
  ]) => ({
    id,
    dataComplete,
    marketCap,
    fitScore,
    netDebtToEbitda,
    hurdleDiscount,
    promoterPct,
  }),
);

describe("screenFunnel", () => {
  it("places each company at its first failing stage", () => {
    const result = screenFunnel(rows, criteria);
    expect(result.rows).toEqual(
      table.map(([id, , , , , , , exit]) => ({ id, exit })),
    );
    expect(result.counts).toEqual({
      data: 1,
      size: 1,
      quality: 2,
      debt: 2,
      price: 1,
      control: 1,
      shortlist: 1,
    });
  });

  it("returns an empty funnel for no rows", () => {
    const result = screenFunnel([], criteria);
    expect(result.rows).toEqual([]);
    expect(Object.values(result.counts).every((n) => n === 0)).toBe(true);
    expect(Object.keys(result.counts)).toHaveLength(7);
  });
});

import { maxEntryPrice } from "../packages/engine/src/index";
import { analyze } from "../apps/web/lib/research";
import { DEMO_COMPANIES } from "../apps/web/lib/demo";
import { funnelRow } from "../apps/web/lib/funnel";

describe("funnelRow", () => {
  it("prices the hurdle against market value", () => {
    const r = analyze(DEMO_COMPANIES[0]);
    const hurdle = maxEntryPrice(
      r.latest,
      r.company.adjustments,
      r.assumptions,
    )!;
    const row = funnelRow(r);
    expect(row.dataComplete).toBe(true);
    expect(row.hurdleDiscount).toBeCloseTo(
      hurdle.equityValue / r.company.marketCap - 1,
      10,
    );
    expect(row.fitScore).toBe(r.fitScore);
    expect(row.promoterPct).toBe(r.company.promoterPct);
    expect(row.netDebtToEbitda).toBeCloseTo(
      (r.latest.debt - r.latest.cash) / r.latest.ebitda,
      10,
    );
  });

  it("marks a company with open issues as incomplete", () => {
    const company = {
      ...DEMO_COMPANIES[1],
      qualityIssues: ["FY2026: missing revenue provenance"],
    };
    const row = funnelRow(analyze(company));
    expect(row).toMatchObject({
      dataComplete: false,
      fitScore: null,
      netDebtToEbitda: null,
      hurdleDiscount: null,
    });
  });

  it("withholds the discount when there is no market value", () => {
    const row = funnelRow(analyze({ ...DEMO_COMPANIES[2], marketCap: 0 }));
    expect(row.hurdleDiscount).toBeNull();
  });
});

import { DEFAULT_FUNNEL, isFunnelSettings } from "../apps/web/lib/funnel";
describe("isFunnelSettings", () => {
  it("accepts the defaults", () =>
    expect(isFunnelSettings(DEFAULT_FUNNEL)).toBe(true));
  it("rejects extra keys", () =>
    expect(isFunnelSettings({ ...DEFAULT_FUNNEL, extra: 1 })).toBe(false));
  it("rejects out-of-range thresholds", () => {
    expect(isFunnelSettings({ ...DEFAULT_FUNNEL, minFitScore: 101 })).toBe(
      false,
    );
    expect(isFunnelSettings({ ...DEFAULT_FUNNEL, minPromoterPct: 150 })).toBe(
      false,
    );
    expect(
      isFunnelSettings({ ...DEFAULT_FUNNEL, maxDiscountToMarket: 2 }),
    ).toBe(false);
    expect(
      isFunnelSettings({ ...DEFAULT_FUNNEL, maxNetDebtToEbitda: 50 }),
    ).toBe(false);
  });
});

import { stageRule, funnelCriteria } from "../apps/web/lib/funnel";
import { DEFAULT_BUY_BOX } from "../apps/web/lib/research";
describe("stageRule", () => {
  it("names the hurdle rate it was given", () => {
    const c = funnelCriteria(DEFAULT_BUY_BOX, DEFAULT_FUNNEL);
    expect(stageRule("price", c, 0.25)).toContain("a 25% IRR");
    expect(stageRule("price", c)).toContain("a 20% IRR");
  });
});

import { researchRow } from "../apps/web/lib/research";
describe("researchRow funnel inputs", () => {
  it("carries the funnel row computed on the server", () => {
    for (const c of DEMO_COMPANIES.slice(0, 5))
      expect(researchRow(c).funnel).toEqual(funnelRow(analyze(c)));
  });
});
