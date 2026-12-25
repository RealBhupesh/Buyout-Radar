import type { Assumptions, FinancialYear, Projection } from "./types";

// Check amounts as the row is built. This avoids allocating a second array
// of all its fields for every year of every sensitivity and downside probe.
function finite<T extends number | null>(value: T): T {
  if (value !== null && !Number.isFinite(value))
    throw new Error("Nonfinite forecast result; check input scale");
  return value;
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
  let debt = initialDebt,
    cash = 0,
    prevRevenue = base.revenue;
  for (let year = 1; year <= projectionYears; year++) {
    const revenue = base.revenue * Math.pow(1 + a.growthRate, year);
    const ebitda =
      revenue *
      (entryEbitda / base.revenue + (a.marginExpansion * year) / a.holdYears) *
      ebitdaFactor;
    const depreciation = revenue * a.depreciationRate;
    const interest = debt * a.interestRate;
    const tax = Math.max(0, ebitda - depreciation - interest) * a.taxRate;
    const capex = revenue * a.capexRate;
    const deltaWC = (revenue - prevRevenue) * a.workingCapitalRate;
    const freeCashFlow = ebitda - interest - tax - capex - deltaWC;
    const mandatory = Math.min(debt, initialDebt * a.amortizationRate);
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
    projections.push({
      year: finite(base.year + year),
      revenue: finite(revenue),
      ebitda: finite(ebitda),
      depreciation: finite(depreciation),
      interest: finite(interest),
      tax: finite(tax),
      capex: finite(capex),
      deltaWC: finite(deltaWC),
      freeCashFlow: finite(freeCashFlow),
      openingDebt: finite(debt),
      mandatory: finite(mandatory),
      sweep: finite(sweep),
      closingDebt: finite(closingDebt),
      cash: finite(cash),
      fundingGap: finite(fundingGap),
      coverage: finite(interest > 0 ? ebitda / interest : null),
      netLeverage: finite(ebitda > 0 ? (closingDebt - cash) / ebitda : null),
      dscr: finite(
        debtService > 0 ? (freeCashFlow + interest) / debtService : null,
      ),
    });
    debt = closingDebt;
    prevRevenue = revenue;
  }
  return projections;
}
