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

/** Only the fields used by screening, list exports and the public list API. */
export function screeningRow(company: Company) {
  const {
    id,
    name,
    ticker,
    sector,
    marketCap,
    promoterPct,
    pledgedPct,
    dataKind,
  } = company;
  const r = analyze(company);
  return {
    company: {
      id,
      name,
      ticker,
      sector,
      marketCap,
      promoterPct,
      pledgedPct,
      dataKind,
    },
    latest: r.latest && {
      year: r.latest.year,
      revenue: r.latest.revenue,
      pat: r.latest.pat,
    },
    assumptions: { entryMultiple: r.assumptions.entryMultiple },
    cash: { averageConversion: r.cash.averageConversion },
    model: r.model && { fundingGap: r.model.fundingGap },
    valid: r.valid,
    status: r.status,
    irr: r.irr,
    issues: r.issues,
    fitScore: r.fitScore,
    impliedPremium: r.impliedPremium,
  };
}
export type ScreeningRow = ReturnType<typeof screeningRow>;

export interface BuyBox {
  search: string;
  sector: string;
  minIrr: number;
  minConversion: number;
  maxPledge: number;
  minCap: number;
  maxCap: number;
  onlyQualified: boolean;
  readiness?: ScreeningRow["status"];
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
export function buyBoxChecks(r: ScreeningRow, b: BuyBox) {
  return {
    irr: r.valid && r.irr !== null && r.irr >= b.minIrr,
    conversion:
      r.cash.averageConversion !== null &&
      r.cash.averageConversion >= b.minConversion,
    pledge: r.company.pledgedPct <= b.maxPledge,
    marketCap:
      r.company.marketCap >= b.minCap && r.company.marketCap <= b.maxCap,
  };
}
export function inBuyBox(r: ScreeningRow, b: BuyBox) {
  const { irr, conversion, pledge, marketCap } = buyBoxChecks(r, b);
  return irr && conversion && pledge && marketCap;
}
export function screen<T extends ScreeningRow>(
  rows: T[],
  b: BuyBox,
  watchIds?: string[],
) {
  const watch = watchIds && new Set(watchIds);
  const search = b.search.trim().toLowerCase();
  return rows
    .filter(
      (r) =>
        (!watch || watch.has(r.company.id)) &&
        (!b.readiness || r.status === b.readiness) &&
        (!search ||
          `${r.company.name} ${r.company.ticker}`
            .toLowerCase()
            .includes(search)) &&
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
