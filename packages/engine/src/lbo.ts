import type {
  Adjustment,
  Assumptions,
  FinancialYear,
  LboResult,
  Projection,
} from "./types";
import { forecast } from "./projections";
import { normalizedEbitda } from "./earnings";
import { debtCapacity } from "./debt";
import { terminalIrr } from "./irr";
import { validateLboInputs } from "./validation";

/** Normalized entry EBITDA for inputs that already passed validation. */
export function entryEbitdaOf(base: FinancialYear, adjustments: Adjustment[]) {
  const entryEbitda = normalizedEbitda(base.ebitda, adjustments, base.year);
  if (!Number.isFinite(entryEbitda) || entryEbitda <= 0)
    throw new Error("Positive finite normalized EBITDA required");
  return entryEbitda;
}

/**
 * The transaction arithmetic, without input validation. Solvers validate once
 * and call this for each trial; everything else should use `runLbo`.
 */
export function transact(
  base: FinancialYear,
  entryEbitda: number,
  a: Assumptions,
  projections?: Projection[],
): Omit<LboResult, "projections"> {
  const entryEV = entryEbitda * a.entryMultiple,
    fees = entryEV * a.feesRate;
  const initialDebt = debtCapacity(
    entryEbitda,
    a.leverage,
    a.interestRate,
    a.coverageFloor,
  ).maxDebt;
  const purchaseEquity = entryEV - base.debt + base.cash;
  const totalUses = purchaseEquity + base.debt + fees;
  const sponsorEquity = totalUses - initialDebt - base.cash;
  if (sponsorEquity <= 0 || purchaseEquity < 0)
    throw new Error(
      "Transaction requires positive sponsor and purchase equity",
    );
  const {
    ebitda: exitEbitda,
    closingDebt: debt,
    cash,
    fundingGap,
    positiveEbitda,
  } = forecast(base, entryEbitda, initialDebt, a, a.holdYears, 1, projections);
  const exitEV = exitEbitda * a.exitMultiple;
  const residual = exitEV - debt + cash;
  const exitEquity = Math.max(0, residual);
  const growth = (exitEbitda - entryEbitda) * a.entryMultiple;
  const multiple = (a.exitMultiple - a.entryMultiple) * exitEbitda;
  const deleveraging = initialDebt - debt + cash;
  const investable = fundingGap < 1e-8 && positiveEbitda;
  const moic = investable ? exitEquity / sponsorEquity : null;
  const total = exitEquity - sponsorEquity;
  // Remaining outputs are finite whenever these are.
  if (!(
    Number.isFinite(entryEV) &&
    Number.isFinite(purchaseEquity) &&
    Number.isFinite(fees) &&
    Number.isFinite(initialDebt) &&
    Number.isFinite(sponsorEquity) &&
    Number.isFinite(totalUses) &&
    Number.isFinite(residual) &&
    Number.isFinite(exitEV) &&
    Number.isFinite(fundingGap) &&
    Number.isFinite(growth) &&
    Number.isFinite(multiple) &&
    Number.isFinite(deleveraging) &&
    Number.isFinite(total) &&
    (moic === null || Number.isFinite(moic))
  ))
    throw new Error("Nonfinite transaction result; check input scale");
  return {
    entryEbitda,
    entryEV,
    purchaseEquity,
    refinancedDebt: base.debt,
    existingCash: base.cash,
    fees,
    initialDebt,
    sponsorEquity,
    totalUses,
    exitEV,
    exitEquity,
    moic,
    irr: investable
      ? terminalIrr(sponsorEquity, exitEquity, a.holdYears)
      : null,
    fundingGap,
    investable,
    bridge: {
      growth,
      multiple,
      deleveraging,
      fees: -fees,
      equityFloor: Math.max(0, -residual),
      total,
    },
  };
}

export function runLbo(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
): LboResult {
  const errors = validateLboInputs(base, adjustments, a);
  if (errors.length) throw new Error(errors.join("; "));
  const projections: Projection[] = [];
  const {
    exitEV,
    exitEquity,
    moic,
    irr,
    fundingGap,
    investable,
    bridge,
    ...entry
  } = transact(base, entryEbitdaOf(base, adjustments), a, projections);
  // Property order is kept stable for serialized API responses.
  return {
    ...entry,
    projections,
    exitEV,
    exitEquity,
    moic,
    irr,
    fundingGap,
    investable,
    bridge,
  };
}
