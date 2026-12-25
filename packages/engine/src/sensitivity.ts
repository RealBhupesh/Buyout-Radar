import type { Adjustment, Assumptions, FinancialYear } from "./types";
import { runLbo } from "./lbo";
import { projectCashFlows } from "./projections";
import { irr } from "./irr";
import { MAX_VALUATION_MULTIPLE } from "./validation";

function fundedIrr(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
) {
  try {
    const model = runLbo(base, adjustments, a);
    return model.investable ? model.irr : null;
  } catch {
    return null;
  }
}

// Changing only the sale price leaves financing, taxes and operating cash flows
// unchanged. Validate and fund the schedule once for the entire range of exits.
function exitReturns(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
): (multiple: number) => number | null {
  try {
    const model = runLbo(base, adjustments, { ...a, exitMultiple: 0 });
    if (!model.investable) return () => null;
    const last = model.projections.at(-1)!;
    const flows = Array<number>(a.holdYears + 1).fill(0);
    flows[0] = -model.sponsorEquity;
    return (multiple) => {
      if (multiple < 0 || multiple > MAX_VALUATION_MULTIPLE) return null;
      flows[a.holdYears] = Math.max(
        0,
        last.ebitda * multiple - last.closingDebt + last.cash,
      );
      return irr(flows);
    };
  } catch {
    // At extreme scales a zero sale price can overflow the multiple-change
    // bridge even when the requested price is finite. Check those exits in full.
    return (exitMultiple) =>
      fundedIrr(base, adjustments, { ...a, exitMultiple });
  }
}

export function sensitivity(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
  kind: "multiples" | "operating",
) {
  const offsets = [-2, -1, 0, 1, 2];
  const rows = offsets.map((n) =>
    kind === "multiples" ? a.entryMultiple + n : a.leverage + n * 0.5,
  );
  const columns = offsets.map((n) =>
    kind === "multiples" ? a.exitMultiple + n : a.growthRate + n * 0.02,
  );
  const cells = rows.map((row) => {
    if (kind === "multiples") {
      return columns.map(
        exitReturns(base, adjustments, { ...a, entryMultiple: row }),
      );
    }
    return columns.map((growthRate) =>
      fundedIrr(base, adjustments, { ...a, leverage: row, growthRate }),
    );
  });
  return { rows, columns, cells };
}
export function solveHurdle(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
  variable: "growthRate" | "exitMultiple",
): number | null {
  let low = variable === "growthRate" ? -0.5 : 0,
    high = variable === "growthRate" ? 0.5 : 30;
  const evaluate =
    variable === "exitMultiple"
      ? exitReturns(base, adjustments, a)
      : (growthRate: number) =>
          fundedIrr(base, adjustments, { ...a, growthRate });
  const upper = evaluate(high);
  if (upper === null && variable === "growthRate") {
    // Growth can make the upper case unfunded via working capital or cash
    // shortfalls while a funded upward crossing remains inside the range.
    // Sample only this fallback case; this is not a global root search.
    const steps = 100;
    let below: number | null = null;
    for (let i = 0; i < steps; i++) {
      const point = low + ((high - low) * i) / steps;
      const rate = evaluate(point);
      if (rate === null) {
        below = null;
      } else if (rate < a.hurdleRate) {
        below = point;
      } else {
        if (i === 0) return low; // The supported domain starts here.
        if (below === null) continue; // No funded, below-target neighbor.
        let left: number = below,
          right = point;
        for (let iteration = 0; iteration < 90; iteration++) {
          const middle: number = (left + right) / 2;
          if (middle === left || middle === right) break;
          const atMiddle = evaluate(middle);
          if (atMiddle === null) return null; // Do not cross a known funding gap.
          if (atMiddle < a.hurdleRate) left = middle;
          else right = middle;
        }
        return right; // A checked funded point that meets the hurdle.
      }
    }
    return null;
  }
  if (upper === null || upper < a.hurdleRate) return null;
  const lower = evaluate(low);
  if (lower !== null && lower >= a.hurdleRate) return low;
  for (let i = 0; i < 90; i++) {
    const mid = (low + high) / 2;
    if (mid === low || mid === high) break;
    const r = evaluate(mid);
    if (r === null || r < a.hurdleRate) low = mid;
    else high = mid;
  }
  return high;
}
export function stressTest(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
  /** Parallel EBITDA shock as a fraction of each base-case year. */
  shock = 0.2,
) {
  if (!Number.isFinite(shock) || shock < 0 || shock >= 1)
    throw new Error("Shock must be at least 0 and below 1");
  const model = runLbo(base, adjustments, a);
  // Same opening acquisition debt and reinvestment; only EBITDA is shocked, so
  // taxes, repayments and cash are recalculated by the shared schedule.
  const years = projectCashFlows(
    base,
    model.entryEbitda,
    model.initialDebt,
    a,
    a.holdYears,
    1 - shock,
  ).map((p) => ({
    year: p.year,
    ebitda: p.ebitda,
    coverage: p.coverage,
    debt: p.closingDebt,
    fundingGap: p.fundingGap,
  }));
  return {
    years,
    firstBreach:
      years.find((y) => y.coverage !== null && y.coverage < a.coverageFloor)
        ?.year ?? null,
    fundingGap: years.reduce((s, y) => s + y.fundingGap, 0),
  };
}
