import type { Assumptions, FinancialYear, Projection } from "./types";

/** Closing position and whole-forecast tests, without the yearly schedule. */
export interface ForecastSummary {
  ebitda: number;
  closingDebt: number;
  cash: number;
  fundingGap: number;
  /** Every forecast year has positive EBITDA. */
  positiveEbitda: boolean;
  /** Lowest interest cover; Infinity when no year bears interest. */
  minCoverage: number;
}

/**
 * The single cash-flow and debt schedule behind every model and solver.
 * Solvers omit `schedule`, so repeated trials do not allocate yearly rows.
 */
export function forecast(
  base: FinancialYear,
  entryEbitda: number,
  initialDebt: number,
  a: Assumptions,
  projectionYears = a.holdYears,
  ebitdaFactor = 1,
  schedule?: Projection[],
): ForecastSummary {
  const entryMargin = entryEbitda / base.revenue,
    scheduledRepayment = initialDebt * a.amortizationRate;
  let debt = initialDebt,
    cash = 0,
    prevRevenue = base.revenue,
    ebitda = entryEbitda,
    totalGap = 0,
    positiveEbitda = true,
    minCoverage = Infinity;
  for (let year = 1; year <= projectionYears; year++) {
    const revenue = base.revenue * Math.pow(1 + a.growthRate, year);
    ebitda =
      revenue *
      (entryMargin + (a.marginExpansion * year) / a.holdYears) *
      ebitdaFactor;
    const depreciation = revenue * a.depreciationRate;
    const interest = debt * a.interestRate;
    const tax = Math.max(0, ebitda - depreciation - interest) * a.taxRate;
    const capex = revenue * a.capexRate;
    const deltaWC = (revenue - prevRevenue) * a.workingCapitalRate;
    const freeCashFlow = ebitda - interest - tax - capex - deltaWC;
    const mandatory = Math.min(debt, scheduledRepayment);
    const afterMandatory = freeCashFlow - mandatory;
    const sweep = Math.min(
      debt - mandatory,
      Math.max(0, afterMandatory) * a.cashSweep,
    );
    const shortfall = Math.max(0, -afterMandatory);
    const fundingGap = Math.max(0, shortfall - cash);
    cash = Math.max(0, cash - shortfall) + Math.max(0, afterMandatory - sweep);
    const closingDebt = Math.max(0, debt - mandatory - sweep);
    const debtService = interest + mandatory;
    const coverage = interest > 0 ? ebitda / interest : null;
    const netLeverage = ebitda > 0 ? (closingDebt - cash) / ebitda : null;
    const dscr =
      debtService > 0 ? (freeCashFlow + interest) / debtService : null;
    if (!(
      Number.isFinite(base.year + year) &&
      Number.isFinite(revenue) &&
      Number.isFinite(ebitda) &&
      Number.isFinite(depreciation) &&
      Number.isFinite(interest) &&
      Number.isFinite(tax) &&
      Number.isFinite(capex) &&
      Number.isFinite(deltaWC) &&
      Number.isFinite(freeCashFlow) &&
      Number.isFinite(debt) &&
      Number.isFinite(mandatory) &&
      Number.isFinite(sweep) &&
      Number.isFinite(closingDebt) &&
      Number.isFinite(cash) &&
      Number.isFinite(fundingGap) &&
      (coverage === null || Number.isFinite(coverage)) &&
      (netLeverage === null || Number.isFinite(netLeverage)) &&
      (dscr === null || Number.isFinite(dscr))
    ))
      throw new Error("Nonfinite forecast result; check input scale");
    schedule?.push({
      year: base.year + year,
      revenue,
      ebitda,
      depreciation,
      interest,
      tax,
      capex,
      deltaWC,
      freeCashFlow,
      openingDebt: debt,
      mandatory,
      sweep,
      closingDebt,
      cash,
      fundingGap,
      coverage,
      netLeverage,
      dscr,
    });
    totalGap += fundingGap;
    if (!(ebitda > 0)) positiveEbitda = false;
    if (coverage !== null && coverage < minCoverage) minCoverage = coverage;
    debt = closingDebt;
    prevRevenue = revenue;
  }
  return {
    ebitda,
    closingDebt: debt,
    cash,
    fundingGap: totalGap,
    positiveEbitda,
    minCoverage,
  };
}

export function projectCashFlows(
  base: FinancialYear,
  entryEbitda: number,
  initialDebt: number,
  a: Assumptions,
  projectionYears = a.holdYears,
  /** Parallel multiplier applied to every forecast EBITDA, e.g. 0.8 for a 20% shock. */
  ebitdaFactor = 1,
): Projection[] {
  const projections: Projection[] = [];
  forecast(
    base,
    entryEbitda,
    initialDebt,
    a,
    projectionYears,
    ebitdaFactor,
    projections,
  );
  return projections;
}
