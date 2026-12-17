import { describe, expect, it } from "vitest";
import {
  DEFAULT_ASSUMPTIONS,
  runLbo,
  solveHurdle,
  type Assumptions,
  type FinancialYear,
} from "../packages/engine/src/index";

// Independent paper cases: invented currency amounts, no issuer or market data.
// The target rates and endpoint classifications are fixed from the arithmetic,
// not inferred by running a competing search over the implementation.
const base: FinancialYear = {
  year: 2025,
  revenue: 1_000,
  ebitda: 200,
  depreciation: 0,
  interest: 0,
  taxPaid: 0,
  pat: 200,
  receivables: 0,
  inventory: 0,
  payables: 0,
  capex: 0,
  cash: 0,
  debt: 0,
  equity: 1_000,
  shares: 1,
};
const simple: Assumptions = {
  ...DEFAULT_ASSUMPTIONS,
  holdYears: 1,
  growthRate: 0,
  leverage: 0,
  feesRate: 0,
  taxRate: 0,
  capexRate: 0.1,
  depreciationRate: 0,
  workingCapitalRate: 0.5,
  amortizationRate: 0,
  cashSweep: 0,
  hurdleRate: 0.175,
};
const bothEndsUnfunded: Assumptions = {
  ...simple,
  holdYears: 2,
  entryMultiple: 1,
  exitMultiple: 12,
  leverage: 0.28,
  interestRate: 0.125,
  amortizationRate: 1,
  capexRate: 0.08,
  marginExpansion: -0.35,
  workingCapitalRate: 0.1,
  hurdleRate: Math.sqrt(347.125 / 288) - 1,
};
const higherStartingMargin = { ...base, ebitda: 400, pat: 400 };
function at(f: FinancialYear, a: Assumptions, growthRate: number) {
  return runLbo(f, [], { ...a, growthRate });
}
function upwardCrossing(
  f: FinancialYear,
  a: Assumptions,
  expectedRate: number,
) {
  const below = at(f, a, expectedRate - 0.0001);
  const above = at(f, a, expectedRate + 0.0001);
  expect(below.investable).toBe(true);
  expect(below.irr).not.toBeNull();
  expect(below.irr!).toBeLessThan(a.hurdleRate);
  expect(above.investable).toBe(true);
  expect(above.irr).not.toBeNull();
  expect(above.irr!).toBeGreaterThan(a.hurdleRate);

  const found = solveHurdle(f, [], a, "growthRate");
  expect(found).not.toBeNull();
  expect(found).toBeCloseTo(expectedRate, 6);
  const selected = at(f, a, found!);
  expect(selected.investable).toBe(true);
  expect(selected.irr).not.toBeNull();
  expect(selected.irr!).toBeGreaterThanOrEqual(a.hurdleRate);
}

describe("funded growth hurdle: independent paper oracle", () => {
  it("solves an internal upward crossing when +50% burns cash", () => {
    // Cash = 100 - 400g; sponsor = 1600; funded IRR = .0625 + .75g.
    // So .175 IRR needs g=.15, while +.5 has a 100-unit funding gap.
    expect(at(base, simple, 0.5).fundingGap).toBeCloseTo(100);
    upwardCrossing(base, simple, 0.15);
  });

  it("finds an internal bracket even when both domain endpoints are unfunded", () => {
    // Year-one cash after service = 19+45g. In year two the debt is gone
    // and free cash is (1+g)(-30-130g). At g=-.25, exit 337.5 + cash
    // 9.625 = 347.125 against 288 sponsor equity; both nearby sides funded.
    expect(
      at(higherStartingMargin, bothEndsUnfunded, -0.5).fundingGap,
    ).toBeCloseTo(3.5);
    expect(
      at(higherStartingMargin, bothEndsUnfunded, 0.5).fundingGap,
    ).toBeCloseTo(101);
    upwardCrossing(higherStartingMargin, bothEndsUnfunded, -0.25);
  });

  it("does not report an unfunded onset as an IRR threshold crossing", () => {
    // In this two-year case both ends remain unfunded, and throughout the
    // funded island the floor on exit equity 600*(1-19/45)^2 exceeds
    // sponsor*0.5^2. A false crossing at island onset must not be reported.
    const a = { ...bothEndsUnfunded, hurdleRate: -0.5 };
    expect(at(higherStartingMargin, a, -0.5).investable).toBe(false);
    expect(at(higherStartingMargin, a, -0.42).irr!).toBeGreaterThan(-0.5);
    expect(at(higherStartingMargin, a, 0.5).investable).toBe(false);
    expect(solveHurdle(higherStartingMargin, [], a, "growthRate")).toBeNull();
  });

  it("returns null when the best funded outcome misses the hurdle", () => {
    // The funded interval ends at about g=.25, giving at most .25 IRR.
    const a = { ...simple, hurdleRate: 0.3 };
    expect(at(base, a, 0.24).irr!).toBeCloseTo(0.2425);
    expect(solveHurdle(base, [], a, "growthRate")).toBeNull();
  });

  it("preserves the true funded domain floor when it already meets the hurdle", () => {
    const a = { ...simple, hurdleRate: -0.35 };
    expect(at(base, a, -0.5).irr!).toBeCloseTo(-0.3125);
    expect(at(base, a, 0.5).investable).toBe(false);
    expect(solveHurdle(base, [], a, "growthRate")).toBe(-0.5);
  });

  it("does not confuse the later descending crossing with the upward one", () => {
    // Funded MOIC = 1.1-.05g-.15g². At sqrt(1.1)-1 IRR, roots are
    // -1/3 and 0; only -1/3 crosses upward. +.5 has a funding gap.
    const a = {
      ...simple,
      holdYears: 2,
      entryMultiple: 2,
      exitMultiple: 1.2,
      workingCapitalRate: 0.4,
      hurdleRate: Math.sqrt(1.1) - 1,
    };
    expect(at(base, a, 0.5).investable).toBe(false);
    expect(at(base, a, -0.01).irr!).toBeGreaterThan(a.hurdleRate);
    expect(at(base, a, 0.01).irr!).toBeLessThan(a.hurdleRate);
    upwardCrossing(base, a, -1 / 3);
  });

  it("does not treat a nonfinite upper forecast as a barrier to finite evidence", () => {
    const f = {
      ...base,
      revenue: 1e308,
      ebitda: 2e307,
      pat: 2e307,
      equity: 1e308,
    };
    const a = {
      ...simple,
      holdYears: 2,
      entryMultiple: 2,
      exitMultiple: 2,
      // Compounded exit plus cash gives funded MOIC 1.5+.25g in this
      // range. +.5 instead implies second-year revenue of 2.25e308.
      hurdleRate: Math.sqrt(1.525) - 1,
    };
    expect(() => at(f, a, 0.5)).toThrow(/nonfinite/i);
    upwardCrossing(f, a, 0.1);
    expect(
      solveHurdle(base, [], { ...simple, holdYears: Infinity }, "growthRate"),
    ).toBeNull();
  });

  it("retains ordinary funded-upper growth and exit multiple behavior", () => {
    // Cash = 150(1+g), so this model's IRR is 1.09375(1+g)-1.
    const a = { ...simple, capexRate: 0.05, workingCapitalRate: 0 };
    expect(at(base, a, 0.5).investable).toBe(true);
    expect(solveHurdle(base, [], a, "growthRate")).toBeCloseTo(13 / 175, 9);
    // In the original one-year case at g=0, the 100-unit cash plus
    // 200*exitMultiple must reach 1600 * 1.175, so exitMultiple is 8.9.
    expect(solveHurdle(base, [], simple, "exitMultiple")).toBeCloseTo(8.9, 9);
  });
});
