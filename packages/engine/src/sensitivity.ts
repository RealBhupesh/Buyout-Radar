import type { Adjustment, Assumptions, FinancialYear } from "./types";
import { entryEbitdaOf, runLbo, transact } from "./lbo";
import { projectCashFlows } from "./projections";
import { validateAssumptions, validateLboInputs } from "./validation";

/**
 * Funded IRR for trial assumptions, or null when unfunded or invalid. Base
 * financials and evidence are checked once, not again for every trial.
 */
function trialIrr(
  base: FinancialYear,
  adjustments: Adjustment[],
  valid: Assumptions,
): ((trial: Assumptions) => number | null) | null {
  if (validateLboInputs(base, adjustments, valid).length) return null;
  let entryEbitda: number;
  try {
    entryEbitda = entryEbitdaOf(base, adjustments);
  } catch {
    return null;
  }
  return (trial) => {
    try {
      const m = transact(base, entryEbitda, trial);
      return m.investable ? m.irr : null;
    } catch {
      return null;
    }
  };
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
  const scenarios = rows.map((row) =>
    columns.map((col) => {
      const trial = {
        ...a,
        ...(kind === "multiples"
          ? { entryMultiple: row, exitMultiple: col }
          : { leverage: row, growthRate: col }),
      };
      return validateAssumptions(trial).length ? null : trial;
    }),
  );
  // Any valid cell establishes the shared inputs; the others differ only in
  // assumptions that were just checked.
  const valid = scenarios.flat().find((trial) => trial !== null);
  const evaluate = valid ? trialIrr(base, adjustments, valid) : null;
  const cells = scenarios.map((row) =>
    row.map((trial) => (trial && evaluate ? evaluate(trial) : null)),
  );
  return { rows, columns, cells };
}
/** The returned value meets the hurdle in the full model, or null if none does. */
export function solveHurdle(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
  variable: "growthRate" | "exitMultiple",
): number | null {
  let low = variable === "growthRate" ? -0.5 : 0,
    high = variable === "growthRate" ? 0.5 : 30;
  // Every value inside the search range is a valid assumption, so checking one
  // endpoint covers all trials.
  const trial = { ...a, [variable]: high };
  const irrOf = trialIrr(base, adjustments, trial);
  if (!irrOf) return null;
  const evaluate = (v: number) => {
    trial[variable] = v;
    return irrOf(trial);
  };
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
  if (variable === "exitMultiple") {
    // The operating forecast does not depend on the exit price, so exit equity
    // is linear in the multiple and the requirement needs no search.
    const m = transact(base, entryEbitdaOf(base, adjustments), {
      ...a,
      exitMultiple: high,
    });
    const required = m.sponsorEquity * (1 + a.hurdleRate) ** a.holdYears;
    const exitEbitda = m.exitEV / high;
    let exit = Math.min(
      high,
      Math.max(low, high - (m.exitEquity - required) / exitEbitda),
    );
    // Rounding can leave the solution a hair short. Applying it would then read
    // as missing the hurdle, so step up to a value the model accepts.
    for (let step = 1e-15; exit < high; step *= 2) {
      const r = evaluate(exit);
      if (r !== null && r >= a.hurdleRate) break;
      exit = Math.min(high, exit + step);
    }
    return exit;
  }
  for (let i = 0; i < 90; i++) {
    const mid = (low + high) / 2;
    if (mid === low || mid === high) break; // No representable value between.
    const r = evaluate(mid);
    if (r === null || r < a.hurdleRate) low = mid;
    else high = mid;
  }
  return high; // A checked point that meets the hurdle.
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
