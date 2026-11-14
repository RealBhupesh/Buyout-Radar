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
type Cells = [string, boolean, number | null, number | null, number | null, number | null, number | null, string];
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
  ([id, dataComplete, marketCap, fitScore, netDebtToEbitda, hurdleDiscount, promoterPct]) => ({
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
    expect(result.rows).toEqual(table.map(([id, , , , , , , exit]) => ({ id, exit })));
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
