import { describe, expect, it } from "vitest";
import {
  buildCompany,
  type DocumentSource,
  type PriceSource,
} from "../pipeline/universe/build";
import {
  FIGURE_FIELDS,
  OPTIONAL_FIELDS,
  numberPattern,
  parsePdfManifest,
  type FigureField,
  type PdfManifest,
} from "../pipeline/universe/manifest";
import type { Page } from "../pipeline/ai/schema";

const SHA = (n: number) => String(n).padStart(64, "a");

/** One year of internally consistent figures, printed in lakhs. */
function yearFigures(revenueLakh: number): Record<FigureField, number[]> {
  const r = revenueLakh;
  return {
    revenue: [r],
    otherIncome: [r * 0.02],
    financeCosts: [r * 0.01],
    depreciation: [r * 0.03],
    pbt: [r * 0.15],
    pat: [r * 0.11],
    taxPaid: [r * 0.04],
    capex: [r * 0.05],
    receivables: [r * 0.2],
    inventory: [r * 0.15],
    payables: [r * 0.06, r * 0.04],
    cash: [r * 0.05],
    debt: [r * 0.1, r * 0.05],
    equity: [r * 0.6],
    shares: [10_000_000],
    totalAssets: [r * 1.1],
    totalEquityAndLiabilities: [r * 1.1],
    cfo: [r * 0.12],
    investing: [-r * 0.05],
    financing: [-r * 0.06],
    openingCash: [r * 0.04],
    closingCash: [r * 0.05],
  };
}

function fixture(years: number[], endMonth = "03-31"): PdfManifest {
  return parsePdfManifest({
    id: "univ-test",
    name: "Test Gears",
    ticker: "TESTGEAR",
    isin: "INE000A01000",
    sector: "Industrials",
    description: "Fixture company.",
    documents: years.map((y, i) => ({
      id: `ar${y}`,
      title: `Annual report FY${y}`,
      url: `https://example.com/ar${y}.pdf`,
      sha256: SHA(i),
      units: "lakh",
      basis: "standalone",
    })),
    years: years.map((y, i) => ({
      doc: `ar${y}`,
      periodEnd: `${y}-${endMonth}`,
      figures: Object.fromEntries(
        Object.entries(yearFigures(30_000 * 1.08 ** i)).map(([k, values]) => [
          k,
          { page: 5, values: values.map((v) => Math.round(v * 100) / 100) },
        ]),
      ),
    })),
    ownership: {
      doc: `ar${years.at(-1)}`,
      page: 9,
      date: `${years.at(-1)}-${endMonth}`,
      promoterShares: 6_000_000,
      pledgedShares: 0,
      pledgeStatement: {
        page: 9,
        quote: "No promoter shares are pledged or encumbered.",
      },
    },
  });
}

/** Prints every figure of the manifest on its cited page, so all verify. */
function pagesFor(manifest: PdfManifest): DocumentSource {
  const m = structuredClone(manifest); // pages as printed now, not after later edits
  return async (doc) => {
    const printed: Record<number, string[]> = {};
    for (const y of m.years.filter((y) => y.doc === doc.id))
      for (const f of FIGURE_FIELDS)
        for (const v of y.figures[f].values)
          (printed[y.figures[f].page] ??= []).push(
            Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2 }),
          );
    if (m.ownership.doc === doc.id)
      (printed[m.ownership.page] ??= []).push(
        String(m.ownership.promoterShares),
        String(m.ownership.pledgedShares),
        "No  promoter shares are\npledged or encumbered.",
      );
    for (const y of m.years.filter((y) => y.doc === doc.id))
      for (const f of OPTIONAL_FIELDS)
        for (const v of y.figures[f]?.values ?? [])
          (printed[y.figures[f]!.page] ??= []).push(
            Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2 }),
          );
    const pages: Page[] = Object.entries(printed).map(([page, text]) => ({
      page: Number(page),
      text: text.join("  "),
    }));
    return { sha256: doc.sha256, pages };
  };
}

const price: PriceSource = async (_m, periodEnd) => ({
  date: periodEnd,
  close: 450,
  url: "https://archives.nseindia.com/content/cm/x.csv.zip",
  sha256: SHA(99),
});
const FIVE = [2022, 2023, 2024, 2025, 2026];

describe("numberPattern", () => {
  it("matches a printed amount with Indian grouping and trailing zero", () => {
    expect(numberPattern(43.1).test("Revenue 43.10 rest")).toBe(true);
    expect(numberPattern(33707.12).test("33707.12")).toBe(true);
    expect(numberPattern(33707.12).test("133707.12")).toBe(false);
    expect(numberPattern(-5.5).test("(5.50)")).toBe(true);
  });
});

describe("buildCompany", () => {
  it("publishes five clean years", async () => {
    const m = fixture(FIVE);
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("published");
    if (r.status !== "published") return;
    expect(r.company.financials.map((f) => f.year)).toEqual(FIVE);
    expect(r.company.sources.every((s) => s.kind === "filing")).toBe(true);
    expect(r.company.dataKind).toBe("verified");
    expect(r.company.qualityIssues).toEqual([]);
    // 30,000 lakh = 300 crore; EBITDA = PBT + finance costs + D&A - other income
    expect(r.company.financials[0].revenue).toBeCloseTo(300, 2);
    expect(r.company.financials[0].ebitda).toBeCloseTo(300 * 0.17, 2);
    expect(r.company.marketCap).toBeCloseTo((450 * 10_000_000) / 1e7, 6);
    expect(r.company.promoterPct).toBeCloseTo(60, 6);
  });

  it("holds four clean years", async () => {
    const m = fixture(FIVE.slice(1));
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/four|4 fiscal years/i);
  });

  it("fails two years", async () => {
    const m = fixture([2025, 2026]);
    expect((await buildCompany(m, pagesFor(m), price)).status).toBe("failed");
  });

  it("holds a hundredfold revenue year", async () => {
    const m = fixture(FIVE);
    m.years[2].figures.revenue.values = [
      m.years[2].figures.revenue.values[0] * 100,
    ];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("unit"))).toBe(true);
  });

  it("holds mixed standalone and consolidated", async () => {
    const m = fixture(FIVE);
    m.documents[0].basis = "consolidated";
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("basis"))).toBe(true);
  });

  it("keeps the later filing on a 3% restatement", async () => {
    const m = fixture(FIVE);
    const restated = structuredClone(m.years[3]);
    restated.doc = "ar2026";
    restated.figures.revenue.values = [
      restated.figures.revenue.values[0] * 1.03,
    ];
    m.years.push(restated);
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status !== "held") return;
    expect(r.issues.some((i) => i.startsWith("restatement"))).toBe(true);
    const fy25 = r.company.financials.find((f) => f.year === 2025)!;
    expect(fy25.revenue).toBeCloseTo(
      restated.figures.revenue.values[0] / 100,
      2,
    );
  });

  it("labels a December year end by its period end", async () => {
    const m = fixture([2021, 2022, 2023, 2024, 2025], "12-31");
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("published");
    if (r.status === "published")
      expect(r.company.financials.at(-1)!.year).toBe(2025);
  });

  it("fails on a fingerprint mismatch", async () => {
    const m = fixture(FIVE);
    const source: DocumentSource = async (doc) => ({
      ...(await pagesFor(m)(doc)),
      sha256: SHA(42),
    });
    const r = await buildCompany(m, source, price);
    expect(r.status).toBe("failed");
    if (r.status === "failed") expect(r.reason).toMatch(/fingerprint/);
  });

  it("holds a figure that is not on its cited page", async () => {
    const m = fixture(FIVE);
    const source = pagesFor(m);
    m.years[4].figures.pat.values = [12345.67];
    const r = await buildCompany(m, source, price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("unverified"))).toBe(true);
  });

  it("holds a year whose cash does not roll forward", async () => {
    const m = fixture(FIVE);
    m.years[1].figures.cfo.values = [m.years[1].figures.cfo.values[0] + 500];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/reconciliation failed/);
  });

  it("holds when no market price is available", async () => {
    const m = fixture(FIVE);
    const r = await buildCompany(m, pagesFor(m), async () => null);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("price-date"))).toBe(true);
  });

  it("rejects a manifest with a missing figure", () => {
    const m = fixture(FIVE) as unknown as { years: { figures: object }[] };
    delete (m.years[0].figures as Record<string, unknown>).pat;
    expect(() => parsePdfManifest(m)).toThrow(/pat/);
  });
});

import { nseClose } from "../pipeline/universe/sources";
import { summarize } from "../pipeline/universe/run";

describe("nseClose", () => {
  const csv = [
    "TradDt,BizDt,Sgmt,Src,FinInstrmTp,FinInstrmId,ISIN,TckrSymb,SctySrs,ClsPric",
    "2026-03-30,2026-03-30,CM,NSE,STK,1,INE631A01022,SHANTIGEAR,EQ,431.30",
    "2026-03-30,2026-03-30,CM,NSE,STK,2,INE631A01022,SHANTIGEAR,BE,430.00",
  ].join("\n");
  it("reads the EQ close for an ISIN", () => {
    expect(nseClose(csv, "INE631A01022")).toBe(431.3);
  });
  it("returns null for an absent ISIN", () => {
    expect(nseClose(csv, "INE000000000")).toBeNull();
  });
});

describe("summarize", () => {
  it("report counts add up", () => {
    const m = fixture(FIVE);
    const company = { id: "a" } as never;
    const report = summarize(
      [
        { status: "published", company },
        { status: "held", company: { id: "b" } as never, issues: ["x"] },
        { status: "failed", id: "c", reason: "y" },
      ],
      "2026-11-14",
    );
    expect(m.id).toBe("univ-test");
    expect(report).toMatchObject({
      builtAt: "2026-11-14",
      attempted: 3,
      published: 1,
      held: [{ id: "b", issues: ["x"] }],
      failed: [{ id: "c", reason: "y" }],
    });
  });
});

describe("buildCompany disclosures", () => {
  it("reconciles cash with an exchange-rate line", async () => {
    const m = fixture(FIVE);
    const y = m.years[2];
    y.figures.fxEffect = { page: 5, values: [170.2] };
    y.figures.closingCash.values = [y.figures.closingCash.values[0] + 170.2];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("published");
  });

  it("adds debt-like supplier finance to debt", async () => {
    const m = fixture(FIVE);
    m.years[4].figures.debtLike = { page: 5, values: [13783.05] };
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("published");
    if (r.status !== "published") return;
    const debt = m.years[4].figures.debt.values.reduce((s, v) => s + v, 0);
    expect(r.company.financials[4].debt).toBeCloseTo(
      (debt + 13783.05) / 100,
      2,
    );
  });

  it("keeps a tax refund negative", async () => {
    const m = fixture(FIVE);
    m.years[1].figures.taxPaid.values = [-152.28];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("published");
    if (r.status === "published")
      expect(r.company.financials[1].taxPaid).toBeCloseTo(-1.52, 2);
  });

  it("holds a zero pledge with no pledge statement", async () => {
    const m = fixture(FIVE);
    delete m.ownership.pledgeStatement;
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/pledge statement/);
  });

  it("holds a pledge statement that is not on its page", async () => {
    const m = fixture(FIVE);
    const source = pagesFor(m);
    m.ownership.pledgeStatement = {
      page: 9,
      quote: "Promoter shares are pledged with lenders.",
    };
    const r = await buildCompany(m, source, price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/pledge statement/);
  });
});

describe("buildCompany statements and exceptional items", () => {
  it("publishes a zero pledge backed by a statement with no printed 0", async () => {
    const m = fixture(FIVE);
    const base = pagesFor(m);
    const source: DocumentSource = async (doc) => {
      const read = await base(doc);
      return {
        ...read,
        pages: read.pages.map((p) =>
          p.page === 9
            ? { ...p, text: p.text.replace(/(^|\s)0(\s|$)/g, " ") }
            : p,
        ),
      };
    };
    const r = await buildCompany(m, source, price);
    expect(r.status === "held" ? r.issues : []).toEqual([]);
    expect(r.status).toBe("published");
  });

  it("removes exceptional items from EBITDA", async () => {
    const m = fixture(FIVE);
    m.years[2].figures.exceptional = { page: 5, values: [7653.48] };
    const base = pagesFor(m);
    const before = (m.years[2].figures.pbt.values[0] - 7653.48).toFixed(2);
    const source: DocumentSource = async (doc) => {
      const read = await base(doc);
      return {
        ...read,
        pages: read.pages.map((p) =>
          p.page === 5 && doc.id === "ar2024"
            ? { ...p, text: `${p.text}  ${before}` }
            : p,
        ),
      };
    };
    const r = await buildCompany(m, source, price);
    expect(r.status).toBe("published");
    if (r.status !== "published") return;
    const y = m.years[2].figures;
    const v = (k: keyof typeof y) =>
      (y[k]?.values ?? []).reduce((s, x) => s + x, 0);
    expect(r.company.financials[2].ebitda).toBeCloseTo(
      (v("pbt") +
        v("financeCosts") +
        v("depreciation") -
        v("otherIncome") -
        7653.48) /
        100,
      2,
    );
  });
});

describe("buildCompany pledge citations", () => {
  it("verifies a non-zero pledge on its own cited document", async () => {
    const m = fixture(FIVE);
    m.ownership.pledgedShares = 1_280_000;
    delete m.ownership.pledgeStatement;
    m.ownership.pledgeSource = { doc: "ar2025", page: 7 };
    const base = pagesFor({
      ...m,
      ownership: { ...m.ownership, pledgedShares: 0 },
    });
    const source: DocumentSource = async (doc) => {
      const read = await base(doc);
      const pages = read.pages.map((p) =>
        p.page === 9
          ? { ...p, text: p.text.replace(/(^|\s)0(\s|$)/g, " ") }
          : p,
      );
      if (doc.id === "ar2025")
        pages.push({
          page: 7,
          text: "encumbrances on 12,80,000 equity shares",
        });
      return { ...read, pages };
    };
    const r = await buildCompany(m, source, price);
    expect(r.status === "held" ? r.issues : []).toEqual([]);
    if (r.status !== "published") return;
    const ref = r.company.sources.find((s) => s.field === "pledgedPct")!;
    expect(ref.page).toBe(7);
  });
});

describe("final review fixes", () => {
  it("does not match a whole number inside a decimal", () => {
    expect(numberPattern(12).test("12.56")).toBe(false);
    expect(numberPattern(0).test("0.45")).toBe(false);
    expect(numberPattern(100).test("100.45")).toBe(false);
    expect(numberPattern(12).test("12.")).toBe(true);
    expect(numberPattern(12).test("12.00")).toBe(true);
    expect(numberPattern(0).test("Nil 0 ")).toBe(true);
  });

  it("holds a non-positive latest EBITDA with a valuation issue", async () => {
    const m = fixture(FIVE);
    const y = m.years[4].figures;
    y.otherIncome.values = [
      y.pbt.values[0] + y.financeCosts.values[0] + y.depreciation.values[0] + 1,
    ];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("valuation"))).toBe(true);
  });

  it("holds an exceptional item whose pre-exceptional profit is not printed", async () => {
    const m = fixture(FIVE);
    m.years[2].figures.exceptional = { page: 5, values: [-120] }; // wrong sign: page prints PBT + 120
    const base = pagesFor(m);
    const pbt = m.years[2].figures.pbt.values[0];
    const source: DocumentSource = async (doc) => {
      const read = await base(doc);
      return {
        ...read,
        pages: read.pages.map((p) =>
          p.page === 5 && doc.id === "ar2024"
            ? { ...p, text: `${p.text}  ${(pbt - 120).toFixed(2)}` }
            : p,
        ),
      };
    };
    const r = await buildCompany(m, source, price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/exceptional sign/);
  });

  it("publishes an exceptional item whose pre-exceptional profit is printed", async () => {
    const m = fixture(FIVE);
    m.years[2].figures.exceptional = { page: 5, values: [120] };
    const base = pagesFor(m);
    const pbt = m.years[2].figures.pbt.values[0];
    const source: DocumentSource = async (doc) => {
      const read = await base(doc);
      return {
        ...read,
        pages: read.pages.map((p) =>
          p.page === 5 && doc.id === "ar2024"
            ? { ...p, text: `${p.text}  ${(pbt - 120).toFixed(2)}` }
            : p,
        ),
      };
    };
    const r = await buildCompany(m, source, price);
    expect(r.status === "held" ? r.issues : []).toEqual([]);
  });

  it("holds a tenfold revenue year", async () => {
    const m = fixture(FIVE);
    m.years[2].figures.revenue.values = [
      m.years[2].figures.revenue.values[0] * 10,
    ];
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("unit"))).toBe(true);
  });

  it("holds an implausibly low market multiple", async () => {
    const m = fixture(FIVE);
    const r = await buildCompany(m, pagesFor(m), async (_m, d) => ({
      date: d,
      close: 1,
      url: "https://archives.nseindia.com/x.zip",
      sha256: SHA(98),
    }));
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("valuation"))).toBe(true);
  });

  it("holds ownership dated more than 100 days from the latest year end", async () => {
    const m = fixture(FIVE);
    m.ownership.date = "2025-06-30";
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("ownership"))).toBe(true);
  });

  it("holds promoter shares above total shares", async () => {
    const m = fixture(FIVE);
    m.ownership.promoterShares = 20_000_000;
    const r = await buildCompany(m, pagesFor(m), price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.some((i) => i.startsWith("ownership"))).toBe(true);
  });
});

describe("deferred review minors", () => {
  it("rejects a pledge statement that does not mention a pledge or encumbrance", async () => {
    const m = fixture(FIVE);
    const base = pagesFor(m);
    m.ownership.pledgeStatement = { page: 9, quote: "No" };
    const r = await buildCompany(m, base, price);
    expect(r.status).toBe("held");
    if (r.status === "held")
      expect(r.issues.join(" ")).toMatch(/pledge statement/);
  });
});

import { nseClose as closeFor } from "../pipeline/universe/sources";
describe("nseClose ticker cross-check", () => {
  const csv = [
    "TradDt,ISIN,TckrSymb,SctySrs,ClsPric",
    "2026-03-30,INE631A01022,SHANTIGEAR,EQ,431.30",
  ].join("\n");
  it("returns null when the ISIN row belongs to a different ticker", () => {
    expect(closeFor(csv, "INE631A01022", "OTHERCO")).toBeNull();
  });
  it("returns the close when ISIN and ticker agree", () => {
    expect(closeFor(csv, "INE631A01022", "SHANTIGEAR")).toBe(431.3);
  });
});

import { archiveMissing, HttpError } from "../pipeline/universe/sources";
describe("archiveMissing", () => {
  it("treats only a 404 as a day with no archive", () => {
    expect(archiveMissing(new HttpError(404, "https://x"))).toBe(true);
    expect(archiveMissing(new HttpError(503, "https://x"))).toBe(false);
    expect(
      archiveMissing(new Error("The operation was aborted due to timeout")),
    ).toBe(false);
  });
});
