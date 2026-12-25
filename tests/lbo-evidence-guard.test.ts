import { describe, expect, it } from "vitest";
import {
  DEFAULT_ASSUMPTIONS,
  runLbo,
  validateLboInputs,
  type Adjustment,
  type Assumptions,
  type FinancialYear,
} from "../packages/engine/src/index";
import { base } from "./fixtures";

const assumptions = { ...DEFAULT_ASSUMPTIONS };
const accepted: Adjustment = {
  id: "synthetic-one-off",
  year: base.year,
  label: "Synthetic fixture; not a verified filing",
  amount: 12.5,
  quote: "Synthetic evidence text, INR 12.5 crore.",
  page: 3,
  filingId: "synthetic-fixture",
  status: "accepted",
};

describe("deterministic LBO input and output boundary", () => {
  it("reports missing runtime fields instead of serializing NaN or fake nulls", () => {
    const { capexRate: _capex, ...partialAssumptions } = assumptions;
    const { year: _year, ...partialBase } = base;
    const missingCapex = partialAssumptions as Assumptions;
    const missingYear = partialBase as FinancialYear;
    expect(validateLboInputs(missingYear, [], missingCapex)).toEqual(
      expect.arrayContaining([
        "capexRate must be finite",
        "Base year must be finite",
      ]),
    );
    expect(() => runLbo(base, [], missingCapex)).toThrow(/capexRate/);
    expect(() => runLbo(missingYear, [], assumptions)).toThrow(/Base year/);
  });

  it("rejects invalid current-year amounts, citations, and repeated event IDs", () => {
    for (const element of [
      { ...accepted, amount: NaN },
      { ...accepted, amount: "12.5" as unknown as number },
      { ...accepted, page: 1.25 },
      { ...accepted, page: 0 },
      { ...accepted, filingId: " " },
      { ...accepted, quote: "" },
      { ...accepted, id: "" },
      { ...accepted, year: 2026.5 },
    ])
      expect(() => runLbo(base, [element], assumptions)).toThrow(
        /Accepted adjustment/,
      );
    expect(() =>
      runLbo(
        base,
        [accepted, { ...accepted, id: " synthetic-one-off " }],
        assumptions,
      ),
    ).toThrow(/Duplicate accepted adjustment id/);
  });

  it("applies one supported adjustment to the matching period only", () => {
    const model = runLbo(
      base,
      [
        { ...accepted, year: base.year - 1, amount: 9999 },
        { ...accepted, status: "review", amount: 9999 },
        accepted,
        { ...accepted, status: "rejected", amount: 9999 },
      ],
      assumptions,
    );
    expect(model.entryEbitda).toBe(212.5);
    expect(model.entryEV).toBe(1700);
    expect(
      model.sponsorEquity + model.initialDebt + model.existingCash,
    ).toBeCloseTo(model.totalUses);
    expect(model.projections.map(({ year }) => year)).toEqual([
      2027, 2028, 2029, 2030, 2031,
    ]);
    for (const year of model.projections)
      expect(year.openingDebt - year.mandatory - year.sweep).toBeCloseTo(
        year.closingDebt,
      );
  });

  it("rejects nonfinite intermediate/aggregate outputs despite finite inputs", () => {
    expect(() =>
      runLbo({ ...base, revenue: 1e308 }, [], {
        ...assumptions,
        growthRate: 1,
      }),
    ).toThrow(/Nonfinite forecast/);
    expect(() =>
      runLbo(
        { ...base, ebitda: 1e308 },
        [{ ...accepted, amount: 1e308 }],
        assumptions,
      ),
    ).toThrow(/finite normalized EBITDA/);
    expect(() =>
      runLbo({ ...base, revenue: 1e306, ebitda: 1e306 }, [], {
        ...assumptions,
        entryMultiple: 100,
        exitMultiple: 100,
        growthRate: 1,
        leverage: 0,
      }),
    ).toThrow(/Nonfinite transaction/);
  });

  it("does not convert an actual funding gap into modeled returns", () => {
    const model = runLbo(base, [accepted], { ...assumptions, capexRate: 0.8 });
    expect(model.fundingGap).toBeGreaterThan(0);
    expect(model.investable).toBe(false);
    expect(model.irr).toBeNull();
    expect(model.moic).toBeNull();
  });

  it("distinguishes absent debt ratios from overflowing ones", () => {
    const unlevered = runLbo(base, [], { ...assumptions, leverage: 0 });
    for (const year of unlevered.projections) {
      expect(year.coverage).toBeNull();
      expect(year.dscr).toBeNull();
    }
    // Positive interest rounds to a tiny finite amount, but coverage overflows.
    expect(() =>
      runLbo(base, [], { ...assumptions, interestRate: 1e-310 }),
    ).toThrow(/Nonfinite forecast/);
  });
});
