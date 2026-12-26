import type {
  Company,
  FinancialYear,
  SourceRef,
} from "../../packages/engine/src/types";
import { impliedEntryMultiple } from "../../packages/engine/src/takeprivate";
import { validateCompany, type AccountingCheck } from "../ingest/checks";
import type { Page } from "../ai/schema";
import {
  FIGURE_FIELDS,
  OPTIONAL_FIELDS,
  UNITS,
  numberPattern,
  type FigureField,
  type OptionalField,
  type ManifestDocument,
  type ManifestYear,
  type PdfManifest,
} from "./manifest";

/** Reads one document: its actual fingerprint and its pages. */
export type DocumentSource = (
  doc: ManifestDocument,
) => Promise<{ sha256: string; pages: Page[] }>;
export interface MarketPrice {
  date: string;
  close: number;
  url: string;
  sha256: string;
}
/** Closing price on, or within seven days before, `periodEnd`; null if none. */
export type PriceSource = (
  m: PdfManifest,
  periodEnd: string,
) => Promise<MarketPrice | null>;

export type BuildResult =
  | { status: "published"; company: Company }
  | { status: "held"; company: Company; issues: string[] }
  | { status: "failed"; id: string; reason: string };

const cents = (x: number) => Math.round(x * 100) / 100;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const fiscalYear = (periodEnd: string) => Number(periodEnd.slice(0, 4));
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b),
    m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Which manifest figure each engine field is read from (and cited to). */
const CITED: Record<Exclude<keyof FinancialYear, "year">, FigureField> = {
  revenue: "revenue",
  ebitda: "pbt",
  depreciation: "depreciation",
  interest: "financeCosts",
  taxPaid: "taxPaid",
  pat: "pat",
  receivables: "receivables",
  inventory: "inventory",
  payables: "payables",
  capex: "capex",
  cash: "cash",
  debt: "debt",
  equity: "equity",
  shares: "shares",
};

export async function buildCompany(
  m: PdfManifest,
  source: DocumentSource,
  price: PriceSource,
): Promise<BuildResult> {
  try {
    const docs = new Map(m.documents.map((d) => [d.id, d]));
    const issues: string[] = [];
    const crore = (y: ManifestYear, f: FigureField | OptionalField) =>
      f === "shares"
        ? sum(y.figures.shares.values)
        : sum(y.figures[f]?.values ?? []) * UNITS[docs.get(y.doc)!.units];

    // One entry per fiscal year; a later filing replaces an earlier one.
    const docEnd = (id: string) =>
      m.years
        .filter((y) => y.doc === id)
        .map((y) => y.periodEnd)
        .sort()
        .at(-1)!;
    const byYear = new Map<number, ManifestYear>();
    for (const y of [...m.years].sort((a, b) =>
      docEnd(a.doc).localeCompare(docEnd(b.doc)),
    )) {
      const fy = fiscalYear(y.periodEnd),
        earlier = byYear.get(fy);
      if (earlier)
        for (const f of ["revenue", "pat"] as const) {
          const before = crore(earlier, f),
            after = crore(y, f);
          const change =
            Math.abs(after - before) / Math.max(Math.abs(before), 1e-9);
          if (change > 0.01)
            issues.push(
              `restatement: FY${fy} ${f} differs ${(change * 100).toFixed(1)}% between ${earlier.doc} and ${y.doc}; later filing kept`,
            );
        }
      byYear.set(fy, y);
    }
    const kept = [...byYear.entries()]
      .sort(([a], [b]) => a - b)
      .slice(-5)
      .map(([, y]) => y);
    if (kept.length < 3)
      return {
        status: "failed",
        id: m.id,
        reason: `only ${kept.length} fiscal years`,
      };
    if (kept.length < 5)
      issues.push(`history: only ${kept.length} fiscal years`);

    // Fingerprints first: nothing is read from a document that changed.
    const statement = m.ownership.pledgeStatement;
    const statementDoc = statement?.doc ?? m.ownership.doc;
    const pledgeAt = m.ownership.pledgeSource ?? {
      doc: m.ownership.doc,
      page: m.ownership.page,
    };
    const needed = new Set([
      ...kept.map((y) => y.doc),
      m.ownership.doc,
      statementDoc,
      pledgeAt.doc,
    ]);
    const pages = new Map<string, Page[]>();
    for (const id of needed) {
      const doc = docs.get(id)!;
      const read = await source(doc);
      if (read.sha256.toLowerCase() !== doc.sha256)
        return {
          status: "failed",
          id: m.id,
          reason: `fingerprint mismatch for ${id}; re-check the document before updating its fingerprint`,
        };
      pages.set(id, read.pages);
    }
    const printed = (docId: string, page: number, value: number) => {
      const text = pages
        .get(docId)!
        .find((p) => p.page === page)
        ?.text.replaceAll(",", "");
      return text !== undefined && numberPattern(value).test(text);
    };
    for (const y of kept)
      for (const f of [...FIGURE_FIELDS, ...OPTIONAL_FIELDS]) {
        const figure = y.figures[f];
        for (const v of figure?.values ?? [])
          if (!printed(y.doc, figure!.page, v))
            issues.push(
              `unverified: FY${fiscalYear(y.periodEnd)} ${f} ${v} not found on ${y.doc} p.${figure!.page}`,
            );
      }
    // An exceptional item's sign moves EBITDA by twice its size if wrong, so
    // the profit before exceptional items it implies must also be printed.
    for (const y of kept) {
      const ex = y.figures.exceptional;
      if (!ex || sum(ex.values) === 0) continue;
      const before = sum(y.figures.pbt.values) - sum(ex.values);
      if (!printed(y.doc, y.figures.pbt.page, before))
        issues.push(
          `unverified: exceptional sign — FY${fiscalYear(y.periodEnd)} profit before exceptional items ${before.toFixed(2)} not found on ${y.doc} p.${y.figures.pbt.page}`,
        );
    }
    // A zero pledge must be stated, not inferred from a stray "0" on the page.
    const squash = (t: string) =>
      t
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    if (m.ownership.pledgedShares === 0) {
      const page = statement
        ? pages.get(statementDoc)!.find((p) => p.page === statement.page)
        : undefined;
      if (!statement)
        issues.push("unverified: zero pledged shares needs a pledge statement");
      else if (
        !/pledg|encumb/i.test(statement.quote) ||
        statement.quote.length < 20
      )
        issues.push(
          "unverified: pledge statement must quote a sentence about pledged or encumbered shares",
        );
      else if (!page || !squash(page.text).includes(squash(statement.quote)))
        issues.push(
          `unverified: pledge statement not found on ${statementDoc} p.${statement.page}`,
        );
    }
    // A zero pledge is proven by its statement below, not by a printed 0.
    if (!printed(m.ownership.doc, m.ownership.page, m.ownership.promoterShares))
      issues.push(
        `unverified: promoterShares ${m.ownership.promoterShares} not found on ${m.ownership.doc} p.${m.ownership.page}`,
      );
    if (
      m.ownership.pledgedShares > 0 &&
      !printed(pledgeAt.doc, pledgeAt.page, m.ownership.pledgedShares)
    )
      issues.push(
        `unverified: pledgedShares ${m.ownership.pledgedShares} not found on ${pledgeAt.doc} p.${pledgeAt.page}`,
      );

    const bases = new Set(kept.map((y) => docs.get(y.doc)!.basis));
    if (bases.size > 1) issues.push("basis: mixes standalone and consolidated");
    const mid = median(kept.map((y) => crore(y, "revenue")));
    for (const y of kept) {
      const ratio = crore(y, "revenue") / mid;
      // Tight enough to catch a lakh/million slip (10×); real five-year growth stays well inside it.
      if (ratio > 5 || ratio < 1 / 5)
        issues.push(
          `unit: FY${fiscalYear(y.periodEnd)} revenue is ${ratio.toFixed(1)}× the median year`,
        );
    }

    const financials: FinancialYear[] = kept.map((y) => {
      const c = (f: FigureField) => cents(crore(y, f));
      return {
        year: fiscalYear(y.periodEnd),
        revenue: c("revenue"),
        ebitda: cents(
          crore(y, "pbt") +
            crore(y, "financeCosts") +
            crore(y, "depreciation") -
            crore(y, "otherIncome") -
            crore(y, "exceptional"),
        ),
        depreciation: c("depreciation"),
        interest: c("financeCosts"),
        // Paid is positive, a net refund negative, as entered.
        taxPaid: c("taxPaid"),
        pat: c("pat"),
        receivables: c("receivables"),
        inventory: c("inventory"),
        payables: c("payables"),
        capex: Math.abs(c("capex")),
        cash: c("cash"),
        debt: cents(crore(y, "debt") + crore(y, "debtLike")),
        equity: c("equity"),
        shares: crore(y, "shares"),
      };
    });
    const checks: AccountingCheck[] = kept.flatMap((y) => {
      const fy = fiscalYear(y.periodEnd);
      return [
        {
          label: `FY${fy} balance sheet`,
          kind: "balance-sheet" as const,
          actual: crore(y, "totalAssets"),
          expected: crore(y, "totalEquityAndLiabilities"),
          tolerance: 0.02,
        },
        {
          label: `FY${fy} cash roll-forward`,
          kind: "cash-rollforward" as const,
          actual: crore(y, "closingCash"),
          expected:
            crore(y, "openingCash") +
            crore(y, "cfo") +
            crore(y, "investing") +
            crore(y, "financing") +
            crore(y, "fxEffect"),
          tolerance: 0.05,
        },
      ];
    });

    const latest = kept.at(-1)!,
      base = financials.at(-1)!;
    const market = await price(m, latest.periodEnd);
    if (!market)
      issues.push(
        `price-date: no NSE close within seven days before ${latest.periodEnd}`,
      );
    const marketCap = market ? cents((market.close * base.shares) / 1e7) : 0;
    let entryMultiple = 0;
    if (marketCap > 0 && base.ebitda > 0)
      entryMultiple = impliedEntryMultiple(
        { marketCap, debt: base.debt, cash: base.cash, ebitda: base.ebitda },
        0.2,
      );
    if (!(entryMultiple >= 2 && entryMultiple <= 100))
      issues.push(
        entryMultiple > 0
          ? `valuation: implausible market multiple ${entryMultiple.toFixed(2)}× (check units and price)`
          : "valuation: no usable market multiple (latest EBITDA or market value not positive)",
      );
    const ownershipGap =
      Math.abs(Date.parse(m.ownership.date) - Date.parse(latest.periodEnd)) /
      86_400_000;
    if (ownershipGap > 100)
      issues.push(
        `ownership: holding dated ${m.ownership.date}, ${Math.round(ownershipGap)} days from the ${latest.periodEnd} year end`,
      );
    if (
      m.ownership.promoterShares > base.shares ||
      m.ownership.pledgedShares > m.ownership.promoterShares
    )
      issues.push(
        "ownership: promoter or pledged shares exceed the shares they are part of",
      );
    const first = financials[0];
    const span = base.year - first.year;
    const cagr =
      span > 0 && first.revenue > 0
        ? (base.revenue / first.revenue) ** (1 / span) - 1
        : 0;

    const ref = (
      field: SourceRef["field"],
      year: number,
      doc: ManifestDocument,
      page: number,
    ): SourceRef => ({
      field,
      year,
      filingId: doc.sha256,
      page,
      url: `${doc.url}#page=${page}`,
      title: doc.title,
      kind: "filing",
    });
    const sources: SourceRef[] = kept.flatMap((y) =>
      (Object.keys(CITED) as (keyof typeof CITED)[]).map((field) =>
        ref(
          field,
          fiscalYear(y.periodEnd),
          docs.get(y.doc)!,
          y.figures[CITED[field]].page,
        ),
      ),
    );
    const ownershipDoc = docs.get(m.ownership.doc)!;
    sources.push(
      ref("promoterPct", base.year, ownershipDoc, m.ownership.page),
      m.ownership.pledgedShares > 0
        ? ref("pledgedPct", base.year, docs.get(pledgeAt.doc)!, pledgeAt.page)
        : statement
          ? ref(
              "pledgedPct",
              base.year,
              docs.get(statementDoc)!,
              statement.page,
            )
          : ref("pledgedPct", base.year, ownershipDoc, m.ownership.page),
    );
    if (market)
      sources.push({
        field: "marketCap",
        year: base.year,
        filingId: market.sha256,
        page: 1,
        url: market.url,
        title: `NSE closing price ${market.date}`,
        kind: "filing",
      });

    const company: Company = {
      id: m.id,
      name: m.name,
      ticker: m.ticker,
      sector: m.sector,
      description: m.description,
      marketCap,
      promoterPct: (100 * m.ownership.promoterShares) / base.shares,
      pledgedPct: (100 * m.ownership.pledgedShares) / base.shares,
      entryMultiple:
        entryMultiple >= 2 && entryMultiple <= 100 ? cents(entryMultiple) : 0,
      growthRate:
        Math.round(Math.min(0.15, Math.max(-0.05, cagr)) * 1000) / 1000,
      financials,
      adjustments: [],
      sources,
      dataKind: "verified",
      qualityIssues: [],
    };
    const all = [...new Set([...issues, ...validateCompany(company, checks)])];
    company.qualityIssues = all;
    return all.length
      ? { status: "held", company, issues: all }
      : { status: "published", company };
  } catch (e) {
    return { status: "failed", id: m.id, reason: (e as Error).message };
  }
}
