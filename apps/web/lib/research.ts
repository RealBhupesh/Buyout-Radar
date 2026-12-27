import {
  cashMetrics,
  companyAssumptions,
  lboFitScore,
  normalizedEbitda,
  qualityMetrics,
  runLbo,
  validateFinancials,
  type Company,
  type LboResult,
} from "@buyout/engine";
import type { FunnelRow } from "@buyout/engine";
import { funnelRow } from "./funnel";
export function analyze(company: Company) {
  const issues = [
    ...company.qualityIssues,
    ...validateFinancials(company.financials),
  ];
  const assumptions = companyAssumptions(company),
    latest = company.financials.at(-1)!;
  let model: LboResult | null = null;
  if (latest && !issues.length)
    try {
      model = runLbo(latest, company.adjustments, assumptions);
    } catch (e) {
      issues.push((e as Error).message);
    }
  const cash = cashMetrics(company.financials);
  const valid = issues.length === 0 && !!model?.investable;
  const status: "complete" | "incomplete" | "unfunded" = issues.length
    ? "incomplete"
    : model?.investable
      ? "complete"
      : "unfunded";
  return {
    company,
    assumptions,
    latest,
    model,
    cash,
    /** 0 to 100 screening heuristic; detail is in the diligence pack. Withheld on incomplete data. */
    fitScore:
      latest && !issues.length
        ? lboFitScore(qualityMetrics(company.financials)).score
        : null,
    /** Scenario equity price against the recorded market value; 0.2 is a 20% premium. */
    impliedPremium:
      model && company.marketCap > 0
        ? model.purchaseEquity / company.marketCap - 1
        : null,
    valid,
    issues,
    status,
    ebitda: latest
      ? normalizedEbitda(latest.ebitda, company.adjustments, latest.year)
      : 0,
    irr: valid ? model!.irr : null,
    verdict:
      status === "incomplete"
        ? "Data incomplete"
        : status === "unfunded"
          ? "Funding shortfall"
          : model!.irr !== null && model!.irr >= assumptions.hurdleRate
            ? "Worth a closer look"
            : "Price discipline required",
  };
}
export type Research = ReturnType<typeof analyze>;

/** The part of a company's analysis that screens, tables and exports display. */
export interface ResearchRow {
  company: Pick<
    Company,
    | "id"
    | "name"
    | "ticker"
    | "sector"
    | "marketCap"
    | "promoterPct"
    | "pledgedPct"
    | "dataKind"
  >;
  assumptions: { entryMultiple: number };
  latest: { year: number; revenue: number; pat: number } | null;
  cash: { averageConversion: number | null };
  valid: boolean;
  status: Research["status"];
  irr: number | null;
}
/** A Radar row: the list fields plus the sourcing funnel's inputs, computed on the server. */
export interface RadarRow extends ResearchRow {
  funnel: FunnelRow;
}
/**
 * Analyzes on the server and drops statements, sources and projections, so a
 * list page does not send every company's evidence ledger to the browser.
 */
export function researchRow(company: Company): RadarRow {
  const analysed = analyze(company);
  const { assumptions, latest, cash, valid, status, irr } = analysed;
  const { id, name, ticker, sector, marketCap, promoterPct, pledgedPct } =
    company;
  return {
    company: {
      id,
      name,
      ticker,
      sector,
      marketCap,
      promoterPct,
      pledgedPct,
      dataKind: company.dataKind,
    },
    assumptions: { entryMultiple: assumptions.entryMultiple },
    latest: latest
      ? { year: latest.year, revenue: latest.revenue, pat: latest.pat }
      : null,
    cash: { averageConversion: cash.averageConversion },
    valid,
    status,
    irr,
    funnel: funnelRow(analysed),
  };
}
export interface BuyBox {
  search: string;
  sector: string;
  minIrr: number;
  minConversion: number;
  maxPledge: number;
  minCap: number;
  maxCap: number;
  onlyQualified: boolean;
  sort: "irr" | "conversion" | "marketCap";
}
export const DEFAULT_BUY_BOX: BuyBox = {
  search: "",
  sector: "All sectors",
  minIrr: 0.2,
  minConversion: 0.4,
  maxPledge: 5,
  minCap: 1000,
  maxCap: 20000,
  onlyQualified: false,
  sort: "irr",
};
/** Middle funded base-case IRR; an even count averages the two in the middle. */
export function medianIrr(rows: ResearchRow[]): number | null {
  const irrs = rows
    .flatMap((r) => (r.valid && r.irr !== null ? [r.irr] : []))
    .sort((a, b) => a - b);
  if (!irrs.length) return null;
  const mid = Math.floor(irrs.length / 2);
  return irrs.length % 2 ? irrs[mid] : (irrs[mid - 1] + irrs[mid]) / 2;
}
export function inBuyBox(r: ResearchRow, b: BuyBox) {
  return (
    r.valid &&
    r.irr !== null &&
    r.irr >= b.minIrr &&
    (r.cash.averageConversion ?? -1) >= b.minConversion &&
    r.company.pledgedPct <= b.maxPledge &&
    r.company.marketCap >= b.minCap &&
    r.company.marketCap <= b.maxCap
  );
}
export function screen<Row extends ResearchRow>(
  rows: Row[],
  b: BuyBox,
  watchIds?: string[],
) {
  const search = b.search.trim().toLowerCase();
  return rows
    .filter(
      (r) =>
        (!watchIds || watchIds.includes(r.company.id)) &&
        `${r.company.name} ${r.company.ticker}`
          .toLowerCase()
          .includes(search) &&
        (b.sector === "All sectors" || r.company.sector === b.sector) &&
        (!b.onlyQualified || inBuyBox(r, b)),
    )
    .sort((a, z) =>
      b.sort === "irr"
        ? (z.irr ?? -Infinity) - (a.irr ?? -Infinity)
        : b.sort === "conversion"
          ? (z.cash.averageConversion ?? -Infinity) -
            (a.cash.averageConversion ?? -Infinity)
          : z.company.marketCap - a.company.marketCap,
    );
}
