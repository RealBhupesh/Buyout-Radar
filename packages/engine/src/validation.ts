import { DEFAULT_ASSUMPTIONS } from "./defaults";
import type { Adjustment, Assumptions, FinancialYear } from "./types";

const ASSUMPTION_FIELDS = Object.keys(
  DEFAULT_ASSUMPTIONS,
) as (keyof Assumptions)[];
const FINANCIAL_FIELDS = [
  "year",
  "revenue",
  "ebitda",
  "depreciation",
  "interest",
  "taxPaid",
  "pat",
  "receivables",
  "inventory",
  "payables",
  "capex",
  "cash",
  "debt",
  "equity",
  "shares",
] as const satisfies readonly (keyof FinancialYear)[];

const nonblank = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const fiscalYear = (value: number) => Number.isSafeInteger(value) && value > 0;
export const MAX_VALUATION_MULTIPLE = 100;

export function validateAssumptions(a: Assumptions): string[] {
  const errors: string[] = [];
  if (!a || typeof a !== "object" || Array.isArray(a))
    return ["Assumptions must be an object"];
  for (const k of ASSUMPTION_FIELDS)
    if (!Object.hasOwn(a, k) || !Number.isFinite(a[k]))
      errors.push(k + " must be finite");
  for (const k of [
    "interestRate",
    "taxRate",
    "cashSweep",
    "feesRate",
    "capexRate",
    "depreciationRate",
    "workingCapitalRate",
    "amortizationRate",
  ] as const)
    if (a[k] < 0 || a[k] > 1) errors.push(`${k} must be between 0 and 1`);
  if (a.interestRate <= 0) errors.push("Interest rate must be positive");
  if (
    a.entryMultiple <= 0 ||
    a.entryMultiple > MAX_VALUATION_MULTIPLE ||
    a.exitMultiple < 0 ||
    a.exitMultiple > MAX_VALUATION_MULTIPLE
  )
    errors.push("Invalid valuation multiple");
  if (a.leverage < 0 || a.leverage > 10)
    errors.push("Leverage must be between 0 and 10");
  if (!Number.isInteger(a.holdYears) || a.holdYears < 1 || a.holdYears > 10)
    errors.push("Hold period must be 1 to 10 whole years");
  if (a.growthRate <= -1 || a.growthRate > 1)
    errors.push("Growth must be greater than -100% and at most 100%");
  if (a.marginExpansion < -1 || a.marginExpansion > 1)
    errors.push("Invalid margin expansion");
  if (a.coverageFloor <= 0 || a.hurdleRate <= -1 || a.hurdleRate > 2)
    errors.push("Invalid hurdle or coverage floor");
  return errors;
}
/**
 * Shape and evidence-metadata checks for a deterministic LBO scenario.
 * Monetary inputs must already use one consistent scale (INR crore in this
 * workspace); these checks do not convert units, verify quotes against filings,
 * or constitute review of the scenario.
 */
export function validateLboInputs(
  base: FinancialYear,
  adjustments: Adjustment[],
  a: Assumptions,
): string[] {
  const errors = validateAssumptions(a);
  if (!base || typeof base !== "object" || Array.isArray(base))
    errors.push("Base financials must be an object");
  else {
    for (const k of FINANCIAL_FIELDS)
      if (!Object.hasOwn(base, k) || !Number.isFinite(base[k]))
        errors.push("Base " + k + " must be finite");
    if (
      !fiscalYear(base.year) ||
      !Number.isSafeInteger(base.year + a?.holdYears)
    )
      errors.push(
        "Base fiscal year and forecast years must be positive whole years",
      );
    if (
      base.revenue <= 0 ||
      base.shares <= 0 ||
      [
        base.debt,
        base.cash,
        base.capex,
        base.depreciation,
        base.receivables,
        base.inventory,
        base.payables,
      ].some((value) => value < 0)
    )
      errors.push("Invalid base financials");
  }
  if (!Array.isArray(adjustments))
    return [...errors, "Adjustments must be an array"];

  const included = new Set<string>();
  for (const adjustment of adjustments) {
    if (
      !adjustment ||
      !["accepted", "review", "rejected"].includes(adjustment.status)
    ) {
      errors.push("Invalid adjustment status");
      continue;
    }
    if (adjustment.status !== "accepted") continue;
    if (!fiscalYear(adjustment.year)) {
      errors.push("Accepted adjustment is missing a valid fiscal year");
      continue;
    }
    if (adjustment.year !== base?.year) continue;

    if (!nonblank(adjustment.id)) {
      errors.push("Accepted adjustment is missing an id");
    } else {
      // Spaces around an ID do not make a second financial event.
      const key = adjustment.id.trim();
      if (included.has(key)) errors.push("Duplicate accepted adjustment id");
      included.add(key);
    }
    if (!Number.isFinite(adjustment.amount))
      errors.push("Accepted adjustment amount must be finite");
    if (
      !nonblank(adjustment.filingId) ||
      !nonblank(adjustment.quote) ||
      !Number.isSafeInteger(adjustment.page) ||
      adjustment.page < 1
    )
      errors.push(
        "Accepted adjustment is missing filing, quote or page evidence metadata",
      );
  }
  return [...new Set(errors)];
}

export function validateFinancials(years: FinancialYear[]): string[] {
  const errors: string[] = [];
  if (years.length < 5) errors.push("Five financial years required");
  const sorted = [...years].sort((a, b) => a.year - b.year);
  if (new Set(years.map((f) => f.year)).size !== years.length)
    errors.push("Duplicate financial year");
  for (const [i, f] of sorted.entries()) {
    if (FINANCIAL_FIELDS.some((k) => !Number.isFinite(f[k])))
      errors.push(`FY${f.year}: nonfinite financial value`);
    if (
      f.revenue <= 0 ||
      f.shares <= 0 ||
      f.capex < 0 ||
      f.cash < 0 ||
      f.debt < 0 ||
      f.inventory < 0 ||
      f.receivables < 0 ||
      f.payables < 0 ||
      f.depreciation < 0 ||
      !Number.isInteger(f.year)
    )
      errors.push(`FY${f.year}: invalid financial values`);
    if (i > 0 && f.year !== sorted[i - 1].year + 1)
      errors.push("Financial history has a year gap");
  }
  if (years.filter((f) => f.ebitda > 0).length < 4)
    errors.push("Positive EBITDA in fewer than four years");
  return [...new Set(errors)];
}
