/**
 * A company built from issuer annual-report PDFs. Every figure names the page
 * it is printed on; the builder refuses to publish a value it cannot find there.
 */
export const UNITS = {
  crore: 1,
  million: 0.1,
  lakh: 0.01,
  thousand: 0.0001,
  rupee: 0.0000001,
} as const;
export type Units = keyof typeof UNITS;

/** Figures as printed. `shares` is an absolute share count; all others are in the document's units. */
export const FIGURE_FIELDS = [
  "revenue",
  "otherIncome",
  "financeCosts",
  "depreciation",
  "pbt",
  "pat",
  "taxPaid",
  "capex",
  "receivables",
  "inventory",
  "payables",
  "cash",
  "debt",
  "equity",
  "shares",
  "totalAssets",
  "totalEquityAndLiabilities",
  "cfo",
  "investing",
  "financing",
  "openingCash",
  "closingCash",
] as const;
export type FigureField = (typeof FIGURE_FIELDS)[number];
/**
 * Present only when the document prints them: `fxEffect` is the cash-flow
 * statement's exchange-rate line; `debtLike` is interest-bearing supplier
 * finance or acceptances shown outside borrowings, added to debt;
 * `exceptional` is the profit-and-loss exceptional item, signed by its effect
 * on profit before tax (gain positive), removed from EBITDA.
 */
export const OPTIONAL_FIELDS = ["fxEffect", "debtLike", "exceptional"] as const;
export type OptionalField = (typeof OPTIONAL_FIELDS)[number];

/** The values printed on one PDF page whose sum is the figure. Empty means nil (e.g. no borrowings). */
export interface Figure {
  page: number;
  values: number[];
}
export interface ManifestDocument {
  id: string;
  title: string;
  url: string;
  sha256: string;
  units: Units;
  basis: "standalone" | "consolidated";
}
export interface ManifestYear {
  doc: string;
  /** Balance-sheet date, YYYY-MM-DD. The fiscal year is its calendar year. */
  periodEnd: string;
  figures: Record<FigureField, Figure> & Partial<Record<OptionalField, Figure>>;
}
export interface PdfManifest {
  id: string;
  name: string;
  ticker: string;
  isin: string;
  sector: string;
  description: string;
  documents: ManifestDocument[];
  years: ManifestYear[];
  ownership: {
    doc: string;
    page: number;
    date: string;
    promoterShares: number;
    pledgedShares: number;
    /** Where a non-zero pledge is printed, when not on the ownership page. */
    pledgeSource?: { doc: string; page: number };
    /** Required when pledgedShares is 0: the sentence stating it, as printed. */
    pledgeStatement?: { doc?: string; page: number; quote: string };
  };
}

const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
const text = (x: unknown, label: string) => {
  if (typeof x !== "string" || !x.trim()) throw new Error(`${label} required`);
  return x;
};
const positiveInt = (x: unknown, label: string) => {
  if (!Number.isInteger(x) || (x as number) < 1)
    throw new Error(`${label} must be a positive page number`);
  return x as number;
};
const date = (x: unknown, label: string) => {
  const s = text(x, label);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)))
    throw new Error(`${label} must be YYYY-MM-DD`);
  return s;
};

export function parsePdfManifest(input: unknown): PdfManifest {
  if (!isRecord(input)) throw new Error("Manifest must be an object");
  const id = text(input.id, "id");
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error("id must be kebab-case");
  if (!Array.isArray(input.documents) || !input.documents.length)
    throw new Error("documents required");
  const documents = input.documents.map((d, i): ManifestDocument => {
    if (!isRecord(d)) throw new Error(`documents[${i}] must be an object`);
    const url = text(d.url, `documents[${i}].url`);
    if (!url.startsWith("https://"))
      throw new Error(`documents[${i}].url must be https`);
    const sha256 = text(d.sha256, `documents[${i}].sha256`).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(sha256))
      throw new Error(`documents[${i}].sha256 must be 64 hex characters`);
    if (!Object.hasOwn(UNITS, d.units as string))
      throw new Error(
        `documents[${i}].units must be one of ${Object.keys(UNITS).join(", ")}`,
      );
    if (d.basis !== "standalone" && d.basis !== "consolidated")
      throw new Error(
        `documents[${i}].basis must be standalone or consolidated`,
      );
    return {
      id: text(d.id, `documents[${i}].id`),
      title: text(d.title, `documents[${i}].title`),
      url,
      sha256,
      units: d.units as Units,
      basis: d.basis,
    };
  });
  const docIds = new Set(documents.map((d) => d.id));
  if (docIds.size !== documents.length)
    throw new Error("Duplicate document id");
  const knownDoc = (x: unknown, label: string) => {
    const s = text(x, label);
    if (!docIds.has(s)) throw new Error(`${label} names unknown document ${s}`);
    return s;
  };
  if (!Array.isArray(input.years) || !input.years.length)
    throw new Error("years required");
  const years = input.years.map((y, i): ManifestYear => {
    if (!isRecord(y) || !isRecord(y.figures))
      throw new Error(`years[${i}] must have figures`);
    const figures = {} as ManifestYear["figures"];
    for (const field of [...FIGURE_FIELDS, ...OPTIONAL_FIELDS]) {
      const f = y.figures[field];
      if (
        f === undefined &&
        (OPTIONAL_FIELDS as readonly string[]).includes(field)
      )
        continue;
      if (!isRecord(f) || !Array.isArray(f.values))
        throw new Error(`years[${i}].figures.${field} required`);
      if (!f.values.every((v) => typeof v === "number" && Number.isFinite(v)))
        throw new Error(`years[${i}].figures.${field} values must be numbers`);
      figures[field] = {
        page: positiveInt(f.page, `years[${i}].figures.${field}.page`),
        values: [...(f.values as number[])],
      };
    }
    if (!figures.revenue.values.length || !figures.shares.values.length)
      throw new Error(`years[${i}] revenue and shares must have values`);
    return {
      doc: knownDoc(y.doc, `years[${i}].doc`),
      periodEnd: date(y.periodEnd, `years[${i}].periodEnd`),
      figures,
    };
  });
  const o = input.ownership;
  if (!isRecord(o)) throw new Error("ownership required");
  for (const k of ["promoterShares", "pledgedShares"] as const)
    if (!Number.isInteger(o[k]) || (o[k] as number) < 0)
      throw new Error(`ownership.${k} must be a whole share count`);
  const ps = o.pledgeStatement,
    src = o.pledgeSource;
  if (src !== undefined && !isRecord(src))
    throw new Error("ownership.pledgeSource must be an object");
  if (ps !== undefined && !isRecord(ps))
    throw new Error("ownership.pledgeStatement must be an object");
  return {
    id,
    name: text(input.name, "name"),
    ticker: text(input.ticker, "ticker"),
    isin: text(input.isin, "isin"),
    sector: text(input.sector, "sector"),
    description: text(input.description, "description"),
    documents,
    years,
    ownership: {
      doc: knownDoc(o.doc, "ownership.doc"),
      page: positiveInt(o.page, "ownership.page"),
      date: date(o.date, "ownership.date"),
      promoterShares: o.promoterShares as number,
      pledgedShares: o.pledgedShares as number,
      ...(isRecord(src)
        ? {
            pledgeSource: {
              doc: knownDoc(src.doc, "ownership.pledgeSource.doc"),
              page: positiveInt(src.page, "ownership.pledgeSource.page"),
            },
          }
        : {}),
      ...(isRecord(ps)
        ? {
            pledgeStatement: {
              ...(ps.doc === undefined
                ? {}
                : { doc: knownDoc(ps.doc, "ownership.pledgeStatement.doc") }),
              page: positiveInt(ps.page, "ownership.pledgeStatement.page"),
              quote: text(ps.quote, "ownership.pledgeStatement.quote"),
            },
          }
        : {}),
    },
  };
}

/**
 * Matches the absolute value as a complete printed number: Indian or Western
 * digit grouping, optional trailing zeros, never part of a longer number.
 * Page text is expected with commas removed.
 */
export function numberPattern(value: number): RegExp {
  const [int, frac = ""] = Math.abs(value).toFixed(2).split(".");
  const trimmed = frac.replace(/0+$/, "");
  const decimals = trimmed ? `\\.${trimmed}0*` : `(?:\\.0+)?`;
  // Never followed by more digits or by a decimal part: 12 must not match 12.56.
  return new RegExp(`(?<![\\d.])${int}${decimals}(?!\\d|\\.\\d)`);
}
