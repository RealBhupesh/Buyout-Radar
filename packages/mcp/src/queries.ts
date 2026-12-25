/**
 * Read-only queries over the committed real universe. Every figure comes from
 * the same engine and data files the web app uses; nothing here estimates,
 * ranks with a model, or keeps state between calls.
 */
import { readFileSync } from "node:fs";
import {
  DEFAULT_ASSUMPTIONS,
  FUNNEL_STAGES,
  maxEntryPrice,
  qualityMetrics,
  runLbo,
  screenFunnel,
  sensitivity,
  type Assumptions,
  type Company,
  type FunnelCriteria,
  type FunnelExit,
} from "@buyout/engine";
import { analyze, DEFAULT_BUY_BOX } from "../../../apps/web/lib/research";
import {
  DEFAULT_FUNNEL,
  funnelCriteria,
  funnelRow,
  stageRule,
} from "../../../apps/web/lib/funnel";
import {
  precedentSummary,
  type Precedent,
} from "../../../apps/web/lib/precedents";
import { parseScenario } from "../../../apps/web/lib/scenario";

const readData = <T>(name: string): T =>
  JSON.parse(
    readFileSync(
      new URL(`../../../apps/web/data/${name}`, import.meta.url),
      "utf8",
    ),
  ) as T;

export interface UniverseReport {
  builtAt: string;
  method: string;
  attempted: number;
  published: number;
  held: { id: string; name: string; issues: string[] }[];
  failed: { id: string; name?: string; issues?: string[] }[];
}

const COMPANIES = readData<Company[]>("universe.json");
const REPORT = readData<UniverseReport>("universe-report.json");
const PRECEDENTS = readData<Precedent[]>("precedents.json");
const ANALYSED = new Map(COMPANIES.map((c) => [c.id, analyze(c)]));

export const UNITS =
  "Money is INR crore (₹ Cr) unless a field says otherwise; prices per share are INR; rates are decimals (0.2 = 20%).";

// ---------- formatting ----------
const num = (n: number, digits = 0) =>
  n.toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
export const cr = (n: number | null | undefined) =>
  n === null || n === undefined ? "n/a" : `₹${num(n)} Cr`;
export const pct = (n: number | null | undefined, digits = 1) =>
  n === null || n === undefined ? "n/a" : `${(n * 100).toFixed(digits)}%`;
const score = (n: number | null | undefined) =>
  n === null || n === undefined ? "n/a" : String(Math.round(n));
const times = (n: number | null | undefined) =>
  n === null || n === undefined ? "n/a" : `${n.toFixed(2)}×`;

// ---------- lookup ----------
/** Finds a company by id or ticker, case-insensitively. */
export function findCompany(idOrTicker: string): Company {
  const key = idOrTicker.trim().toLowerCase();
  const company = COMPANIES.find(
    (c) => c.id.toLowerCase() === key || c.ticker.toLowerCase() === key,
  );
  if (company) return company;
  const held = REPORT.held.find((h) => h.id.toLowerCase() === key);
  if (held)
    throw new Error(
      `${held.name} was collected but held from publication: ${held.issues.join("; ")}. Call radar_universe_report for details.`,
    );
  throw new Error(
    `No published company matches "${idOrTicker}". Valid ids: ${COMPANIES.map((c) => `${c.id} (${c.ticker})`).join(", ")}.`,
  );
}
const analysed = (c: Company) => ANALYSED.get(c.id)!;

// ---------- radar_list_companies ----------
export function listCompanies(sector?: string) {
  const funnel = runFunnel({});
  const exitOf = new Map(funnel.data.companies.map((r) => [r.id, r.exit]));
  const rows = COMPANIES.filter(
    (c) => !sector || c.sector.toLowerCase() === sector.toLowerCase(),
  ).map((c) => {
    const r = analysed(c);
    return {
      id: c.id,
      name: c.name,
      ticker: c.ticker,
      sector: c.sector,
      marketCap: c.marketCap,
      latestYear: r.latest?.year ?? null,
      revenue: r.latest?.revenue ?? null,
      normalizedEbitda: r.ebitda,
      status: r.status,
      verdict: r.verdict,
      baseIrr: r.irr,
      fitScore: r.fitScore,
      funnelExit: exitOf.get(c.id)!,
    };
  });
  const sectors = [...new Set(COMPANIES.map((c) => c.sector))];
  const markdown = [
    `# Buyout Radar universe: ${rows.length} of ${COMPANIES.length} published companies${sector ? ` in ${sector}` : ""}`,
    "",
    "| Company | Sector | Market value | FY revenue | Norm. EBITDA | Base IRR | Fit | Verdict | Funnel exit |",
    "|---|---|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.name} (${r.id}, ${r.ticker}) | ${r.sector} | ${cr(r.marketCap)} | FY${r.latestYear} ${cr(r.revenue)} | ${cr(r.normalizedEbitda)} | ${pct(r.baseIrr)} | ${score(r.fitScore)} | ${r.verdict} | ${r.funnelExit} |`,
    ),
    "",
    rows.length
      ? "Base IRR uses each company's default take-private scenario (market price + 20% premium). Use radar_get_company for evidence and radar_model_lbo to change assumptions."
      : `No company in that sector. Sectors: ${sectors.join(", ")}.`,
  ].join("\n");
  return { markdown, data: { units: UNITS, companies: rows, sectors } };
}

// ---------- radar_get_company ----------
export function getCompany(idOrTicker: string) {
  const c = findCompany(idOrTicker);
  const r = analysed(c);
  const hurdle =
    r.issues.length === 0 && r.latest
      ? safe(() => maxEntryPrice(r.latest, c.adjustments, r.assumptions))
      : null;
  const quality = qualityMetrics(c.financials);
  // One line per document: which fields and pages cite it.
  const documents = new Map<
    string,
    { title: string; url: string; kind: string; cites: string[] }
  >();
  for (const s of c.sources) {
    const url = s.url.split("#")[0];
    const doc = documents.get(url) ?? {
      title: s.title,
      url,
      kind: s.kind,
      cites: [],
    };
    doc.cites.push(`${s.field} FY${s.year} p.${s.page}`);
    documents.set(url, doc);
  }
  const model = r.model
    ? {
        entryEbitda: r.model.entryEbitda,
        entryEV: r.model.entryEV,
        purchaseEquity: r.model.purchaseEquity,
        initialDebt: r.model.initialDebt,
        sponsorEquity: r.model.sponsorEquity,
        exitEquity: r.model.exitEquity,
        irr: r.model.irr,
        moic: r.model.moic,
        investable: r.model.investable,
        fundingGap: r.model.fundingGap,
        bridge: r.model.bridge,
      }
    : null;
  const data = {
    units: UNITS,
    company: {
      id: c.id,
      name: c.name,
      ticker: c.ticker,
      sector: c.sector,
      description: c.description,
      marketCap: c.marketCap,
      promoterPct: c.promoterPct,
      pledgedPct: c.pledgedPct,
      dataKind: c.dataKind,
    },
    status: r.status,
    verdict: r.verdict,
    issues: r.issues,
    fitScore: r.fitScore,
    normalizedEbitda: r.ebitda,
    netDebtToEbitda: quality.netDebtToEbitda,
    averageCashConversion: r.cash.averageConversion,
    impliedPremium: r.impliedPremium,
    assumptions: r.assumptions,
    baseModel: model,
    hurdlePrice: hurdle
      ? {
          ...hurdle,
          discountToMarket: hurdle.equityValue / c.marketCap - 1,
        }
      : null,
    financials: c.financials,
    adjustments: c.adjustments,
    sources: [...documents.values()],
    sourceCount: c.sources.length,
  };
  const fy = c.financials;
  const markdown = [
    `# ${c.name} (${c.ticker}) — ${c.sector}`,
    "",
    c.description,
    "",
    `- Market value ${cr(c.marketCap)}; promoters hold ${c.promoterPct.toFixed(1)}%, ${c.pledgedPct.toFixed(1)}% of that pledged`,
    `- Status **${r.status}**, verdict **${r.verdict}**; screening fit ${r.fitScore === null ? "withheld" : score(r.fitScore)}/100`,
    `- Normalized EBITDA ${cr(r.ebitda)}; net debt/EBITDA ${times(quality.netDebtToEbitda)}; average cash conversion ${pct(r.cash.averageConversion)}`,
    ...(r.issues.length ? [`- Open issues: ${r.issues.join("; ")}`] : []),
    "",
    "## Base take-private scenario",
    model
      ? [
          `Entry at ${times(r.assumptions.entryMultiple)} EBITDA = EV ${cr(model.entryEV)} (equity ${cr(model.purchaseEquity)}, ${pct(r.impliedPremium)} vs market). Debt ${cr(model.initialDebt)}, sponsor equity ${cr(model.sponsorEquity)}.`,
          `Exit after ${r.assumptions.holdYears} years at ${times(r.assumptions.exitMultiple)}: equity ${cr(model.exitEquity)}, **IRR ${pct(model.irr)}**, MOIC ${times(model.moic)}${model.investable ? "" : ` — not investable, funding gap ${cr(model.fundingGap)}`}.`,
          `Value bridge: growth ${cr(model.bridge.growth)}, multiple ${cr(model.bridge.multiple)}, deleveraging ${cr(model.bridge.deleveraging)}, fees ${cr(model.bridge.fees)}.`,
        ].join("\n")
      : "No model: data is incomplete.",
    hurdle
      ? `\nHighest price that still earns the ${pct(hurdle.targetIrr, 0)} hurdle: equity ${cr(hurdle.equityValue)} (${times(hurdle.entryMultiple)} EBITDA), ${pct(data.hurdlePrice!.discountToMarket)} vs market.`
      : "\nNo price earns the hurdle under base assumptions.",
    "",
    "## Reported financials (₹ Cr)",
    `| Field | ${fy.map((f) => `FY${f.year}`).join(" | ")} |`,
    `|---|${fy.map(() => "---").join("|")}|`,
    ...(
      ["revenue", "ebitda", "pat", "capex", "cash", "debt", "equity"] as const
    ).map((k) => `| ${k} | ${fy.map((f) => num(f[k], 1)).join(" | ")} |`),
    "",
    `## Sources (${c.sources.length} cited figures in ${documents.size} documents)`,
    ...[...documents.values()].map(
      (d) =>
        `- [${d.title}](${d.url}): ${d.cites.length} figure${d.cites.length === 1 ? "" : "s"}: ${d.cites.join(", ")}`,
    ),
  ].join("\n");
  return { markdown, data };
}

function safe<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

// ---------- radar_screen_funnel ----------
export function runFunnel(overrides: Partial<FunnelCriteria>) {
  const criteria: FunnelCriteria = {
    ...funnelCriteria(DEFAULT_BUY_BOX, DEFAULT_FUNNEL),
    ...overrides,
  };
  if (criteria.minMarketCap > criteria.maxMarketCap)
    throw new Error(
      `Minimum market value ${cr(criteria.minMarketCap)} is above the maximum ${cr(criteria.maxMarketCap)}.`,
    );
  const rows = COMPANIES.map((c) => funnelRow(analysed(c)));
  const result = screenFunnel(rows, criteria);
  const exitOf = new Map(result.rows.map((r) => [r.id, r.exit]));
  const companies = rows.map((row) => {
    const c = COMPANIES.find((x) => x.id === row.id)!;
    const exit = exitOf.get(row.id) as FunnelExit;
    return {
      id: row.id,
      name: c.name,
      exit,
      reason: stageRule(exit, criteria),
      inputs: row,
    };
  });
  const order = [...FUNNEL_STAGES, "shortlist"] as FunnelExit[];
  companies.sort((a, z) => order.indexOf(z.exit) - order.indexOf(a.exit));
  const markdown = [
    `# Sourcing funnel: ${rows.length} screened → ${result.counts.shortlist} shortlisted`,
    "",
    "Criteria: " +
      [
        `market value ${cr(criteria.minMarketCap)}–${cr(criteria.maxMarketCap)}`,
        `fit ≥ ${criteria.minFitScore}`,
        `net debt/EBITDA ≤ ${criteria.maxNetDebtToEbitda}×`,
        `hurdle price at most ${pct(criteria.maxDiscountToMarket, 0)} below market`,
        `promoters ≥ ${criteria.minPromoterPct}%`,
      ].join("; "),
    "",
    "Leaves at: " + order.map((s) => `${s} ${result.counts[s]}`).join(", "),
    "",
    ...companies.map(
      (r) =>
        `- **${r.name}** (${r.id}): ${r.reason}. [fit ${score(r.inputs.fitScore)}, ND/EBITDA ${times(r.inputs.netDebtToEbitda)}, hurdle vs market ${pct(r.inputs.hurdleDiscount)}, promoters ${r.inputs.promoterPct?.toFixed(1) ?? "n/a"}%]`,
    ),
    "",
    "A company leaves at the first test it fails; a missing value fails the test that reads it.",
  ].join("\n");
  return {
    markdown,
    data: { units: UNITS, criteria, counts: result.counts, companies },
  };
}

// ---------- radar_model_lbo ----------
export function modelLbo(
  idOrTicker: string,
  overrides: Partial<Assumptions>,
  includeProjections: boolean,
) {
  const c = findCompany(idOrTicker);
  const r = analysed(c);
  if (!r.latest || r.issues.length)
    throw new Error(
      `${c.name} cannot be modelled until its open issues are resolved: ${r.issues.join("; ")}`,
    );
  // parseScenario rejects unknown keys and validates the full assumption set.
  const a = parseScenario(overrides, r.assumptions);
  const m = runLbo(r.latest, c.adjustments, a);
  const hurdle = safe(() => maxEntryPrice(r.latest, c.adjustments, a));
  const grid = sensitivity(r.latest, c.adjustments, a, "multiples");
  const changed = Object.keys(overrides) as (keyof Assumptions)[];
  const data = {
    units: UNITS,
    company: { id: c.id, name: c.name, marketCap: c.marketCap },
    baseYear: r.latest.year,
    assumptions: a,
    changed: Object.fromEntries(
      changed.map((k) => [k, { from: r.assumptions[k], to: a[k] }]),
    ),
    result: {
      entryEbitda: m.entryEbitda,
      entryEV: m.entryEV,
      purchaseEquity: m.purchaseEquity,
      premiumToMarket: m.purchaseEquity / c.marketCap - 1,
      initialDebt: m.initialDebt,
      sponsorEquity: m.sponsorEquity,
      fees: m.fees,
      exitEV: m.exitEV,
      exitEquity: m.exitEquity,
      irr: m.irr,
      moic: m.moic,
      meetsHurdle: m.irr !== null && m.irr >= a.hurdleRate,
      investable: m.investable,
      fundingGap: m.fundingGap,
      bridge: m.bridge,
    },
    hurdlePrice: hurdle,
    sensitivity: {
      description:
        "IRR by entry multiple (rows) and exit multiple (columns); null where unfunded or invalid",
      ...grid,
    },
    ...(includeProjections ? { projections: m.projections } : {}),
  };
  const markdown = [
    `# LBO: ${c.name}, FY${r.latest.year} base`,
    changed.length
      ? `Changed: ${changed.map((k) => `${k} ${r.assumptions[k]} → ${a[k]}`).join(", ")}`
      : "Base assumptions (no overrides).",
    "",
    `- Entry ${times(a.entryMultiple)} × ${cr(m.entryEbitda)} EBITDA = EV ${cr(m.entryEV)}; equity ${cr(m.purchaseEquity)} (${pct(data.result.premiumToMarket)} vs market ${cr(c.marketCap)})`,
    `- Funding: debt ${cr(m.initialDebt)} (${times(a.leverage)}) at ${pct(a.interestRate)}, sponsor equity ${cr(m.sponsorEquity)}, fees ${cr(m.fees)}`,
    `- Exit year ${a.holdYears} at ${times(a.exitMultiple)}: EV ${cr(m.exitEV)}, equity ${cr(m.exitEquity)}`,
    `- **IRR ${pct(m.irr)}, MOIC ${times(m.moic)}** — ${data.result.meetsHurdle ? "meets" : "misses"} the ${pct(a.hurdleRate, 0)} hurdle${m.investable ? "" : `; NOT investable, funding gap ${cr(m.fundingGap)}`}`,
    hurdle
      ? `- Highest price for a ${pct(hurdle.targetIrr, 0)} IRR: equity ${cr(hurdle.equityValue)} (${times(hurdle.entryMultiple)}), headroom ${pct(hurdle.headroom)}`
      : "- No entry price earns the hurdle under these assumptions",
    "",
    "## IRR sensitivity: entry (rows) × exit (columns) multiple",
    `| entry \\ exit | ${grid.columns.map((x) => times(x)).join(" | ")} |`,
    `|---|${grid.columns.map(() => "---").join("|")}|`,
    ...grid.rows.map(
      (row, i) =>
        `| ${times(row)} | ${grid.cells[i].map((v) => pct(v)).join(" | ")} |`,
    ),
    ...(includeProjections
      ? [
          "",
          "## Projections (₹ Cr)",
          "| Year | Revenue | EBITDA | FCF | Closing debt |",
          "|---|---|---|---|---|",
          ...m.projections.map(
            (p) =>
              `| ${p.year} | ${num(p.revenue)} | ${num(p.ebitda)} | ${num(p.freeCashFlow)} | ${num(p.closingDebt)} |`,
          ),
        ]
      : []),
  ].join("\n");
  return { markdown, data };
}

export const ASSUMPTION_KEYS = Object.keys(
  DEFAULT_ASSUMPTIONS,
) as (keyof Assumptions)[];

// ---------- radar_list_precedents ----------
export function listPrecedents(sector?: string) {
  const deals = PRECEDENTS.filter(
    (d) => !sector || d.sector.toLowerCase() === sector.toLowerCase(),
  ).sort((a, z) => z.announced.localeCompare(a.announced));
  const summary = precedentSummary(deals);
  const markdown = [
    `# Precedent control deals: ${deals.length}${sector ? ` in ${sector}` : ""}`,
    "",
    summary.medianEvEbitda === null
      ? "No source in this set states an EV/EBITDA multiple, so there is no benchmark median. Values a source does not print are n/a, never estimated."
      : `Median disclosed EV/EBITDA ${times(summary.medianEvEbitda)} across ${summary.disclosed} deals.`,
    "",
    ...deals.map(
      (d) =>
        `- **${d.target}** ← ${d.acquirer} (${d.announced}, ${d.sector}): stake ${d.stakeAcquiredPct === null ? "n/a" : `${d.stakeAcquiredPct}%`}, price ${d.pricePerShare === null ? "n/a" : `₹${num(d.pricePerShare, 2)}/share`}, equity ${cr(d.equityValue)}, EV/EBITDA ${times(d.evEbitda)}, open offer ${d.openOffer ? "yes" : "no"}. Source: [${d.sourceTitle}](${d.sourceUrl}). ${d.note}`,
    ),
  ].join("\n");
  return { markdown, data: { units: UNITS, summary, deals } };
}

// ---------- radar_universe_report ----------
export function universeReport() {
  const markdown = [
    `# Universe build ${REPORT.builtAt}: ${REPORT.published} of ${REPORT.attempted} published`,
    "",
    REPORT.method,
    "",
    "Published: " +
      COMPANIES.map(
        (c) => `${c.name} (${c.id}, ${c.sources.length} cited figures)`,
      ).join("; "),
    "",
    REPORT.held.length
      ? "Held from publication:\n" +
        REPORT.held
          .map((h) => `- ${h.name} (${h.id}): ${h.issues.join("; ")}`)
          .join("\n")
      : "Nothing held.",
    REPORT.failed.length
      ? `Failed: ${REPORT.failed.map((f) => f.name ?? f.id).join(", ")}`
      : "Nothing failed.",
  ].join("\n");
  return {
    markdown,
    data: {
      ...REPORT,
      companies: COMPANIES.map((c) => ({
        id: c.id,
        name: c.name,
        citedFigures: c.sources.length,
      })),
    },
  };
}
