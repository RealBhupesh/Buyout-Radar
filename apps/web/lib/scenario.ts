import { validateAssumptions, type Assumptions } from "@buyout/engine";
import { multiple, pct } from "./format";
export function parseScenario(input: unknown, base: Assumptions): Assumptions {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Assumptions must be an object");
  const a = { ...base };
  for (const [key, value] of Object.entries(input)) {
    if (!Object.hasOwn(a, key)) throw new Error(`Unknown assumption: ${key}`);
    if (typeof value !== "number" || !Number.isFinite(value))
      throw new Error(`Invalid ${key}`);
    (a as unknown as Record<string, number>)[key] = value;
  }
  const errors = validateAssumptions(a);
  if (errors.length) throw new Error(errors.join("; "));
  return a;
}
export function scenarioQuery(a: Assumptions) {
  return new URLSearchParams({ scenario: JSON.stringify(a) }).toString();
}
export function scenarioFromQuery(raw: string | undefined, base: Assumptions) {
  if (!raw) return { assumptions: base, error: null };
  try {
    if (raw.length > 3000) throw new Error("Scenario is too large");
    return { assumptions: parseScenario(JSON.parse(raw), base), error: null };
  } catch {
    return {
      assumptions: base,
      error: "The scenario link was invalid. Base assumptions are shown.",
    };
  }
}
const ASSUMPTION_LABELS: Record<keyof Assumptions, string> = {
  entryMultiple: "Entry EV / EBITDA",
  exitMultiple: "Exit EV / EBITDA",
  leverage: "Leverage cap",
  interestRate: "Interest rate",
  taxRate: "Tax rate",
  cashSweep: "Excess cash sweep",
  holdYears: "Hold period",
  feesRate: "Fees / entry EV",
  hurdleRate: "IRR hurdle",
  growthRate: "Revenue growth",
  marginExpansion: "Total margin change",
  capexRate: "Capex / revenue",
  depreciationRate: "D&A / revenue",
  workingCapitalRate: "Working capital / revenue",
  amortizationRate: "Mandatory repayment",
  coverageFloor: "Coverage floor",
};
export function assumptionLabel(key: keyof Assumptions) {
  return ASSUMPTION_LABELS[key];
}
export function assumptionValue(key: keyof Assumptions, value: number) {
  if (key === "holdYears") return `${value} ${value === 1 ? "year" : "years"}`;
  if (key === "marginExpansion") return `${(value * 100).toFixed(1)} pp`;
  return [
    "entryMultiple",
    "exitMultiple",
    "leverage",
    "coverageFloor",
  ].includes(key)
    ? multiple(value)
    : pct(value);
}
