import { describe, expect, it, vi } from "vitest";
import * as lbo from "../packages/engine/src/lbo";
import {
  DEFAULT_ASSUMPTIONS,
  runLbo,
  irr,
  debtCapacity,
  normalizedEbitda,
  cashMetrics,
  solveHurdle,
  sensitivity,
} from "../packages/engine/src/index";
import type { FinancialYear } from "../packages/engine/src/types";
import { base } from "./fixtures";
describe("independent finance identities", () => {
  it("matches a paper unlevered no-growth LBO", () => {
    const a = {
      ...DEFAULT_ASSUMPTIONS,
      leverage: 0,
      growthRate: 0,
      feesRate: 0,
      taxRate: 0,
      capexRate: 0,
      workingCapitalRate: 0,
    };
    const m = runLbo(base, [], a);
    expect(m.sponsorEquity).toBe(1600);
    expect(m.exitEquity).toBe(2600);
    expect(m.moic).toBe(1.625);
    expect(m.irr).toBeCloseTo(Math.pow(1.625, 0.2) - 1, 12);
  });
  it("reconciles sources and uses and value bridge", () => {
    const m = runLbo(base, [], DEFAULT_ASSUMPTIONS);
    expect(m.initialDebt + m.sponsorEquity + m.existingCash).toBeCloseTo(
      m.totalUses,
      10,
    );
    expect(
      m.bridge.growth +
        m.bridge.multiple +
        m.bridge.deleveraging +
        m.bridge.fees,
    ).toBeCloseTo(m.exitEquity - m.sponsorEquity, 8);
    for (const p of m.projections) {
      expect(p.closingDebt).toBeGreaterThanOrEqual(0);
      expect(p.openingDebt - p.mandatory - p.sweep).toBeCloseTo(
        p.closingDebt,
        10,
      );
    }
  });
  it("does not accept unverified earnings adjustments", () => {
    expect(
      normalizedEbitda(
        200,
        [
          {
            id: "a",
            year: 2026,
            label: "one-off",
            amount: 20,
            quote: "cost 20",
            page: 1,
            filingId: "f",
            status: "review",
          },
        ],
        2026,
      ),
    ).toBe(200);
  });
  it("limits debt by both leverage and coverage", () => {
    expect(debtCapacity(100, 5, 0.2, 2.5).maxDebt).toBe(200);
    expect(debtCapacity(100, 3.5, 0.11, 2.5).maxDebt).toBe(350);
  });
  it("solves conventional IRR including total loss", () => {
    expect(irr([-100, 0, 0, 0, 0, 200])).toBeCloseTo(0.148698354997, 10);
    expect(irr([-100, 0, 0])).toBe(-1);
    expect(irr([100, 200])).toBeNull();
    expect(irr([-100, 230, -132])).toBeNull();
  });
  it("distinguishes a terminal payout from interim distributions", () => {
    expect(irr([-100, 60, 55])).toBeCloseTo(0.1, 12);
    expect(irr([-100, 80, 0])).toBeCloseTo(-0.2, 12);
    expect(irr([-100, 0, 25])).toBeCloseTo(-0.5, 12);
    expect(irr([-100, 100])).toBe(0);
    expect(irr([-1, 2 ** 41])).toBeNull();
    expect(irr([-1, 1e-14])).toBe(-0.999999999);
    for (const flows of [
      [],
      [-1],
      [-Infinity, 12],
      [-1, NaN, 1],
      [-1, Infinity],
    ])
      expect(irr(flows)).toBeNull();
  });
  it("flags cash shortfalls instead of manufacturing cash", () => {
    const m = runLbo(base, [], { ...DEFAULT_ASSUMPTIONS, capexRate: 0.8 });
    expect(m.fundingGap).toBeGreaterThan(0);
    expect(m.investable).toBe(false);
  });
  it("solves backward to the hurdle", () => {
    const root = solveHurdle(base, [], DEFAULT_ASSUMPTIONS, "exitMultiple");
    expect(root).not.toBeNull();
    expect(
      runLbo(base, [], { ...DEFAULT_ASSUMPTIONS, exitMultiple: root! }).irr,
    ).toBeCloseTo(0.2, 6);
  });
  it("reuses one funded schedule and returns an attainable exit for every supported hold", () => {
    const spy = vi.spyOn(lbo, "runLbo");
    try {
      for (let holdYears = 1; holdYears <= 10; holdYears++) {
        const a = {
          ...DEFAULT_ASSUMPTIONS,
          holdYears,
          cashSweep: holdYears / 10,
        };
        spy.mockClear();
        const multiple = solveHurdle(base, [], a, "exitMultiple");
        expect(spy).toHaveBeenCalledTimes(1);
        expect(multiple).not.toBeNull();
        const result = runLbo(base, [], { ...a, exitMultiple: multiple! });
        expect(result.irr).toBeGreaterThanOrEqual(a.hurdleRate);
        expect(result.irr).toBeCloseTo(a.hurdleRate, 10);
      }
    } finally {
      spy.mockRestore();
    }
  });
  it("keeps exit requirements within the funded model domain", () => {
    const a = DEFAULT_ASSUMPTIONS;
    const solve = (changes: Partial<typeof a>) =>
      solveHurdle(base, [], { ...a, ...changes }, "exitMultiple");
    expect(solve({ holdYears: 10, leverage: 0, hurdleRate: -0.5 })).toBe(0);
    expect(solve({ hurdleRate: 2 })).toBeNull();
    expect(solve({ capexRate: 0.8 })).toBeNull();
    expect(solve({ holdYears: 0 })).toBeNull();
  });
  it("checks each sale independently when a zero exit overflows the value bridge", () => {
    const scaled = { ...base, revenue: 1e306, ebitda: 1e306 };
    const a = {
      ...DEFAULT_ASSUMPTIONS,
      leverage: 0,
      entryMultiple: 100,
      exitMultiple: 50,
      growthRate: 1,
      holdYears: 1,
      feesRate: 0,
      hurdleRate: -0.6,
    };
    expect(() => runLbo(scaled, [], { ...a, exitMultiple: 0 })).toThrow(
      /Nonfinite transaction/,
    );
    const center = runLbo(scaled, [], a);
    expect(center.investable).toBe(true);
    const grid = sensitivity(scaled, [], a, "multiples");
    expect(grid.cells[2][2]).toBe(center.irr);
    expect(grid.cells[3][2]).toBeNull(); // Entry above the supported limit.
    const exitMultiple = solveHurdle(scaled, [], a, "exitMultiple");
    expect(exitMultiple).not.toBeNull();
    const check = runLbo(scaled, [], { ...a, exitMultiple: exitMultiple! });
    expect(check.irr).toBeGreaterThanOrEqual(a.hurdleRate);
    expect(check.irr).toBeCloseTo(a.hurdleRate, 10);
  });
  it("computes FCF from the increase in working capital", () => {
    const previous = { ...base, year: 2025, receivables: 100 };
    expect(cashMetrics([previous, base]).years[1].freeCashFlow).toBe(100);
  });
  it("builds a sensitivity grid whose center is the base model", () => {
    const g = sensitivity(base, [], DEFAULT_ASSUMPTIONS, "multiples");
    expect(g.cells[2][2]).toBeCloseTo(
      runLbo(base, [], DEFAULT_ASSUMPTIONS).irr!,
      10,
    );
  });
  it("prices every multiple cell like an independent model, including invalid and unfunded cells", () => {
    for (const changes of [
      { exitMultiple: 0 },
      { exitMultiple: 100 },
      { entryMultiple: 2 },
      { capexRate: 0.8 },
      { holdYears: 10, cashSweep: 0.3 },
    ]) {
      const a = { ...DEFAULT_ASSUMPTIONS, ...changes };
      const grid = sensitivity(base, [], a, "multiples");
      grid.rows.forEach((entryMultiple, i) => {
        grid.columns.forEach((exitMultiple, j) => {
          let expected = null;
          try {
            expected = runLbo(base, [], {
              ...a,
              entryMultiple,
              exitMultiple,
            }).irr;
          } catch {
            // Invalid transactions are disabled in the sensitivity grid.
          }
          expect(grid.cells[i][j]).toBe(expected);
        });
      });
    }
  });
  it("rejects nonfinite and out of range inputs", () => {
    expect(() =>
      runLbo(base, [], { ...DEFAULT_ASSUMPTIONS, growthRate: NaN }),
    ).toThrow();
    expect(() =>
      runLbo(base, [], { ...DEFAULT_ASSUMPTIONS, holdYears: 2.5 }),
    ).toThrow();
    expect(() =>
      runLbo({ ...base, ebitda: 0 }, [], DEFAULT_ASSUMPTIONS),
    ).toThrow();
  });
});
describe("bounded financed growth-hurdle fallback", () => {
  it("finds a proven upward crossing when the upper growth endpoint is unfunded", () => {
    const a = {
      ...DEFAULT_ASSUMPTIONS,
      workingCapitalRate: 0.52,
      exitMultiple: 11.5,
    };
    const at = (growthRate: number) => runLbo(base, [], { ...a, growthRate });
    expect(at(0.5)).toMatchObject({ investable: false, irr: null });
    expect(at(0.03).irr).toBeLessThan(a.hurdleRate);
    expect(at(0.05).irr).toBeGreaterThan(a.hurdleRate);
    expect(at(0.03).fundingGap).toBe(0);
    expect(at(0.05).fundingGap).toBe(0);

    const result = solveHurdle(base, [], a, "growthRate");
    expect(result).not.toBeNull();
    expect(result!).toBeGreaterThan(0.03);
    expect(result!).toBeLessThan(0.05);
    expect(at(result!).investable).toBe(true);
    expect(at(result!).irr!).toBeGreaterThanOrEqual(a.hurdleRate);
    expect(at(result!).irr).toBeCloseTo(a.hurdleRate, 10);
  });

  it("preserves the previous funded-endpoint answer", () => {
    const a = {
      ...DEFAULT_ASSUMPTIONS,
      workingCapitalRate: 0.02,
      exitMultiple: 10,
      leverage: 2,
    };
    expect(runLbo(base, [], { ...a, growthRate: 0.5 }).investable).toBe(true);
    expect(solveHurdle(base, [], a, "growthRate")).toBeCloseTo(
      0.07331382458993507,
      12,
    );
  });

  function withGrowthProbes(
    returnsAt: (rate: number) => number | null,
    check: (solve: () => number | null, observed: number[]) => void,
  ) {
    const exemplar = runLbo(base, [], DEFAULT_ASSUMPTIONS);
    const observed: number[] = [];
    const spy = vi
      .spyOn(lbo, "runLbo")
      .mockImplementation((_base, _adjustments, a) => {
        observed.push(a.growthRate);
        const irr = returnsAt(a.growthRate);
        return { ...exemplar, investable: irr !== null, irr };
      });
    try {
      check(
        () => solveHurdle(base, [], DEFAULT_ASSUMPTIONS, "growthRate"),
        observed,
      );
    } finally {
      spy.mockRestore();
    }
  }

  it("does not accept a funded segment that starts above the target and only crosses downward", () => {
    withGrowthProbes(
      (rate) => (rate < 0.099 || rate > 0.4 ? null : 0.45 - rate),
      (solve, points) => {
        expect(solve()).toBeNull();
        expect(points.length).toBe(101);
        expect(points.some((x) => x > 0.1 && x < 0.2)).toBe(true);
        expect(points.some((x) => x > 0.25 && x < 0.4)).toBe(true);
      },
    );
  });

  it("withholds an upward bracket if a refinement point is not funded", () => {
    withGrowthProbes(
      (rate) =>
        rate < 0.099 || rate > 0.21 || Math.abs(rate - 0.105) < 0.0001
          ? null
          : 0.2 + rate - 0.104,
      (solve, points) => {
        expect(solve()).toBeNull();
        expect(points.some((x) => Math.abs(x - 0.105) < 0.0001)).toBe(true);
      },
    );
  });

  it("retains the exact domain floor when funded there and exactly at the hurdle", () => {
    withGrowthProbes(
      (rate) => (rate === -0.5 ? 0.2 : null),
      (solve, points) => {
        expect(solve()).toBe(-0.5);
        expect(points).toEqual([0.5, -0.5]);
      },
    );
  });

  it("returns the funded, at-target side within numerical tolerance and a fixed probe budget", () => {
    const returns = (rate: number) =>
      rate < 0.02 || rate > 0.2 ? null : 0.2 + rate - 0.125;
    withGrowthProbes(returns, (solve, points) => {
      const result = solve();
      expect(result).not.toBeNull();
      expect(result!).toBeCloseTo(0.125, 12);
      expect(returns(result!)!).toBeGreaterThanOrEqual(
        DEFAULT_ASSUMPTIONS.hurdleRate,
      );
      expect(points.length).toBeLessThanOrEqual(191);
    });
  });
});
