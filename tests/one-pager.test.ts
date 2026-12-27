import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFParse } from "pdf-parse";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  companyAssumptions,
  runLbo,
  type Assumptions,
  type Company,
} from "../packages/engine/src/index";
import { GET as exportModel } from "../apps/web/app/api/companies/[id]/export/route";
import { GET } from "../apps/web/app/api/companies/[id]/one-pager/route";
import { DEMO_COMPANIES } from "../apps/web/lib/demo";
import {
  DEFAULT_DEAL_TERMS,
  diligencePack,
  noPriceReason,
  type DealTerms,
} from "../apps/web/lib/diligence";
import { num } from "../apps/web/lib/format";
import { buildOnePager, onePagerVerdict } from "../apps/web/lib/one-pager";

const universe = JSON.parse(
  readFileSync("apps/web/data/universe.json", "utf8"),
) as Company[];
const company = (id: string) =>
  [...universe, ...DEMO_COMPANIES].find((c) => c.id === id)!;
const mayur = company("univ-mayur-uniquoters"),
  gna = company("univ-gna-axles"),
  demo = company("demo-01");

const A4 = [595.28, 841.89];
async function readText(bytes: Uint8Array) {
  const parser = new PDFParse({ data: bytes.slice() });
  try {
    const { text, total } = await parser.getText();
    return { pages: total, text: text.replace(/\s+/g, " ") };
  } finally {
    await parser.destroy();
  }
}
/** Every run of text must sit inside the margins and clear of every other. */
async function expectCleanLayout(bytes: Uint8Array, label: string) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0 });
  const page = await (await task.promise).getPage(1);
  expect(page.view[2]).toBeCloseTo(A4[0], 1);
  expect(page.view[3]).toBeCloseTo(A4[1], 1);
  const boxes = (await page.getTextContent()).items.flatMap((item) => {
    if (!("str" in item) || !item.str.trim()) return [];
    const [, , , size, x, y] = item.transform;
    // Cap height upward and a shallow descender downward.
    return [
      {
        str: item.str,
        x,
        right: x + item.width,
        low: y - size * 0.15,
        high: y + size * 0.7,
      },
    ];
  });
  await task.destroy();
  expect(boxes.length).toBeGreaterThan(80);
  for (const b of boxes) {
    expect(b.x, `${label}: ${b.str}`).toBeGreaterThanOrEqual(39.9);
    expect(b.right, `${label}: ${b.str}`).toBeLessThanOrEqual(A4[0] - 39.4);
    expect(b.low, `${label}: ${b.str}`).toBeGreaterThan(20);
    expect(b.high, `${label}: ${b.str}`).toBeLessThan(A4[1] - 20);
  }
  const overlaps = boxes.flatMap((a, i) =>
    boxes
      .slice(i + 1)
      .filter(
        (b) =>
          a.x < b.right - 0.2 &&
          b.x < a.right - 0.2 &&
          a.low < b.high &&
          b.low < a.high,
      )
      .map((b) => `${label}: "${a.str}" over "${b.str}"`),
  );
  expect(overlaps).toEqual([]);
}
const percent = (v: number) => `${(v * 100).toFixed(1)}%`;
const BROKEN = /NaN|Infinity|undefined|null|Unavailable|\[object/;

describe("one-page PDF content", () => {
  it("covers the nine published companies", () => {
    expect(universe).toHaveLength(9);
  });
  it.each([...universe, demo].map((c) => [c.name, c] as const))(
    "prints the engine's results for %s on one page",
    async (_, c) => {
      const a = companyAssumptions(c),
        pack = diligencePack(c, a),
        { model } = pack;
      const bytes = await buildOnePager(c, a);
      const { pages, text } = await readText(bytes);
      expect(pages).toBe(1);
      await expectCleanLayout(bytes, c.name);
      expect(text).not.toMatch(BROKEN);

      const last = c.financials.at(-1)!;
      for (const s of [c.name, c.ticker, c.sector, `FY${last.year} annual`])
        expect(text).toContain(s);
      const verdict = onePagerVerdict(c, pack);
      expect(text).toContain(verdict.headline);
      expect(text).toContain(verdict.detail);

      // Key returns, read from the labelled tiles.
      const tiles = text.slice(
        text.indexOf(verdict.detail) + verdict.detail.length,
        text.indexOf("What to pay"),
      );
      expect(tiles).toContain(
        model.irr === null ? "Withheld" : percent(model.irr),
      );
      if (model.moic !== null)
        expect(tiles).toContain(`${model.moic.toFixed(1)}×`);
      expect(tiles).toContain(`${a.entryMultiple.toFixed(1)}×`);
      expect(tiles).toContain(`INR ${num(model.sponsorEquity)} Cr`);
      expect(tiles).toContain(`INR ${num(model.initialDebt)} Cr`);

      // Price, cases and headroom.
      const { hurdlePrice } = pack;
      if (hurdlePrice)
        expect(text).toContain(
          `Highest for 20% 20.0% ${hurdlePrice.entryMultiple.toFixed(1)}× ${num(hurdlePrice.equityValue)} ${hurdlePrice.equityValue < c.marketCap ? "-" : "+"}${percent(Math.abs(hurdlePrice.equityValue / c.marketCap - 1))}`,
        );
      else
        expect(text).toContain(
          "Highest for 20% Withheld Withheld Withheld Withheld",
        );
      for (const r of pack.cases)
        expect(text).toContain(
          r.irr === null
            ? `${r.name} Withheld Withheld`
            : `${r.name} ${percent(r.irr)} ${r.moic!.toFixed(1)}×`,
        );
      expect(text).toContain(
        `Interest cover ${pack.headroom.coverage === null ? "Already fails" : percent(pack.headroom.coverage)}`,
      );

      // History and citations.
      const row = (pick: (f: Company["financials"][number]) => number) =>
        c.financials.map((f) => num(pick(f), 1)).join(" ");
      expect(text).toContain(`Revenue ${row((f) => f.revenue)}`);
      expect(text).toContain(`Reported EBITDA ${row((f) => f.ebitda)}`);
      expect(text).toContain(`Profit after tax ${row((f) => f.pat)}`);
      expect(text).toContain(`net cash) ${row((f) => f.debt - f.cash)}`);
      const sources = text.slice(text.indexOf(`Sources for FY${last.year}`));
      for (const s of c.sources.filter((s) => s.year === last.year))
        expect(sources).toContain(`p. ${s.page}:`);
      for (const title of new Set(
        c.sources.filter((s) => s.year === last.year).map((s) => s.title),
      ))
        // A two-line title reads back with its page list in between.
        expect(sources).toContain(title.slice(0, 20));
      expect(text).toContain("not an offer, valuation or recommendation");
    },
  );

  it("marks sample companies as fictional and real ones not", async () => {
    const sample = await readText(
      await buildOnePager(demo, companyAssumptions(demo)),
    );
    expect(sample.text).toContain("FICTIONAL SAMPLE DATA");
    expect(sample.text).toContain("Fictional company");
    expect(sample.text).toContain("All data on this page is fictional");
    const real = await readText(
      await buildOnePager(mayur, companyAssumptions(mayur)),
    );
    expect(real.text).not.toMatch(/fictional/i);
  });

  it("withholds every return when the plan is not funded", async () => {
    const a = companyAssumptions(gna),
      { fundingGap } = runLbo(gna.financials.at(-1)!, gna.adjustments, a);
    const { text } = await readText(await buildOnePager(gna, a));
    expect(text).toContain(
      `Not financeable as modeled: the plan runs INR ${num(fundingGap)} Cr short of cash.`,
    );
    expect(text).toContain("This scenario Withheld");
    expect(text).toContain("Needs a funded plan first");
    expect(text).toContain("Funding Already fails");
    expect(text).not.toMatch(/(Clears|Misses) the/);
  });

  it("follows the scenario and the deal terms", async () => {
    const a: Assumptions = {
      ...companyAssumptions(mayur),
      entryMultiple: 7,
      growthRate: 0.12,
      hurdleRate: 0.225,
      holdYears: 4,
    };
    const terms: DealTerms = {
      premium: 0.35,
      promoterStakeSold: 0.5,
      acceptance: 0.25,
    };
    const pack = diligencePack(mayur, a, terms);
    const { text } = await readText(await buildOnePager(mayur, a, terms));
    expect(text).toContain(
      `Clears the 22.5% hurdle: ${percent(pack.model.irr!)} IRR at 7.0×`,
    );
    expect(text).toContain("Sale after 4 years");
    expect(text).toContain("At end of FY2030");
    expect(text).toContain(
      `Market plus 35% ${percent(pack.market.irr!)} ${pack.market.entryMultiple!.toFixed(1)}×`,
    );
    expect(text).toContain(
      `Buyer reaches ${pack.structure!.stakePct.expected.toFixed(1)}% 50% of promoter stake, 25% tender`,
    );
  });

  it("does not round a near miss into a pass", () => {
    const a = companyAssumptions(mayur);
    const { irr } = diligencePack(mayur, a).model;
    const missed = { ...a, hurdleRate: irr! + 0.00004 };
    const { headline } = onePagerVerdict(mayur, diligencePack(mayur, missed));
    const [, hurdle, shown] = headline.match(
      /^Misses the ([\d.]+)% hurdle: ([\d.]+)% IRR/,
    )!;
    expect(Number(shown)).toBeLessThan(Number(hurdle));
  });

  it("states the adjusted EBITDA behind a sample company's entry price", async () => {
    const a = companyAssumptions(demo);
    const { entryEbitda } = diligencePack(demo, a).model;
    const { text } = await readText(await buildOnePager(demo, a));
    expect(text).toContain(`Entry EBITDA is INR ${num(entryEbitda)} Cr`);
  });
});

describe("one-page PDF limits", () => {
  it("stays on one clean page at the edges of the model", async () => {
    const edges: [Partial<Assumptions>, Partial<DealTerms>][] = [
      [{ exitMultiple: 0 }, {}],
      [{ exitMultiple: 100, growthRate: 1, holdYears: 10 }, {}],
      [{ holdYears: 1, leverage: 0 }, { premium: 2 }],
      [{ leverage: 10, interestRate: 1, coverageFloor: 50 }, {}],
      [{ growthRate: -0.99 }, { promoterStakeSold: 0, acceptance: 0 }],
      [{ marginExpansion: -1 }, { premium: -0.5 }],
      [{ marginExpansion: 1, capexRate: 1 }, { acceptance: 0 }],
      [{ entryMultiple: 100, hurdleRate: 2, coverageFloor: 1e9 }, {}],
      [{ hurdleRate: -0.5, cashSweep: 0, amortizationRate: 1 }, {}],
    ];
    let built = 0;
    for (const c of [mayur, gna, demo])
      for (const [change, term] of edges) {
        const a = { ...companyAssumptions(c), ...change },
          label = `${c.id} ${JSON.stringify([change, term])}`;
        const bytes = await buildOnePager(c, a, {
          ...DEFAULT_DEAL_TERMS,
          ...term,
        });
        const { pages, text } = await readText(bytes);
        expect(pages, label).toBe(1);
        expect(text, label).not.toMatch(BROKEN);
        await expectCleanLayout(bytes, label);
        const model = runLbo(c.financials.at(-1)!, c.adjustments, a);
        if (model.irr === null)
          expect(text, label).toContain("This scenario Withheld");
        built++;
      }
    expect(built).toBe(27);
  });

  it("explains a lost investment and a price beyond the solver", () => {
    const verdict = (change: Partial<Assumptions>) =>
      onePagerVerdict(
        demo,
        diligencePack(demo, { ...companyAssumptions(demo), ...change }),
      );
    expect(verdict({ exitMultiple: 0 }).headline).toMatch(
      /^Misses .* loses all of its equity/,
    );
    const rich = verdict({ exitMultiple: 100, growthRate: 0.2, holdYears: 5 });
    expect(rich.headline).toMatch(/^Clears/);
    expect(rich.detail).toContain("above the model's 100× limit");
  });

  it("survives long names, unsupported scripts and unusual amounts", async () => {
    const hostile = (c: Company): Company => ({
      ...c,
      name: `₹ हिन्दी Ltd 株式会社 😀 ${"Precision Engineering and Specialty Castings ".repeat(6)}`,
      ticker: "T".repeat(80),
      sector: "Unbroken".repeat(40),
      description: `Line one\nline two\u0000\u200b ${"Ünïcödé ".repeat(80)}`,
      marketCap: 1e12,
      sources: c.sources.map((s, i) => ({
        ...s,
        title: `${i} ${"अनुलग्नक ₹ filing ".repeat(20)}`,
      })),
    });
    for (const c of [mayur, gna, demo].map(hostile)) {
      const bytes = await buildOnePager(c, companyAssumptions(c));
      const { pages, text } = await readText(bytes);
      expect(pages).toBe(1);
      expect(text).toContain("Rs ? Ltd ?");
      expect(text).toMatch(/more documents are listed in the workspace/);
      expect(text).toContain("Market value INR 1.00e+12 Cr");
      await expectCleanLayout(bytes, c.id);
    }
    const blank = {
      ...mayur,
      name: "\u0000",
      ticker: "",
      sector: "",
      description: "",
      marketCap: 0,
      sources: [],
    };
    const { text } = await readText(
      await buildOnePager(blank, companyAssumptions(blank)),
    );
    expect(text).toContain("Market value not recorded");
    expect(text).toContain("No sources recorded for this year.");
    expect(text).toContain("Market plus 20% Withheld Withheld Withheld");
    expect(text).not.toMatch(BROKEN);
  });

  it("refuses incomplete data and impossible deals", async () => {
    const a = companyAssumptions(mayur);
    const blocked = "Data incomplete: export blocked until evidence checks";
    await expect(
      buildOnePager({ ...mayur, qualityIssues: ["Pending"] }, a),
    ).rejects.toThrow(blocked);
    await expect(
      buildOnePager({ ...mayur, financials: mayur.financials.slice(1) }, a),
    ).rejects.toThrow(blocked);
    await expect(
      buildOnePager(mayur, { ...a, entryMultiple: 0.5 }),
    ).rejects.toThrow("positive sponsor and purchase equity");
  });
});

describe("GET /api/companies/{id}/one-pager", () => {
  afterEach(() => vi.unstubAllEnvs());
  const call = (route: typeof GET, id: string, query = "") =>
    route(new Request(`http://localhost/api/companies/${id}/x${query}`), {
      params: Promise.resolve({ id }),
    });
  const scenario = (value: object) =>
    `?${new URLSearchParams({ scenario: JSON.stringify(value) })}`;

  it("returns a PDF attachment for the requested scenario and terms", async () => {
    vi.stubEnv("DATA_MODE", "");
    const r = await call(
      GET,
      mayur.id,
      `${scenario({ entryMultiple: 9 })}&premium=0.3`,
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/pdf");
    expect(r.headers.get("Cache-Control")).toBe("no-store");
    expect(r.headers.get("Content-Disposition")).toBe(
      'attachment; filename="MAYURUNIQ-one-pager.pdf"',
    );
    const { text, pages } = await readText(
      new Uint8Array(await r.arrayBuffer()),
    );
    expect(pages).toBe(1);
    expect(text).toContain("Standalone accounts");
    expect(text).toContain("IRR at 9.0×");
    expect(text).toContain("Market plus 30%");
  });

  it("refuses exactly what the Excel export refuses", async () => {
    for (const [id, query, status] of [
      ["demo-18", "", 422],
      ["demo-18", scenario({ leverage: 99 }), 422],
      ["missing", "", 404],
      ["demo-01", scenario({ leverage: 99 }), 400],
      ["demo-01", scenario({ unknown: 1 }), 400],
      ["demo-01", "?scenario=garbage", 400],
      ["demo-01", `?scenario=${"x".repeat(3001)}`, 400],
      ["demo-01", scenario({ entryMultiple: 0.1 }), 400],
    ] as const) {
      const [pdf, excel] = [
        await call(GET, id, query),
        await call(exportModel, id, query),
      ];
      expect(pdf.status, `${id}${query.slice(0, 60)}`).toBe(status);
      expect(excel.status).toBe(status);
      expect(await pdf.json()).toEqual(await excel.json());
    }
  });

  it("rejects deal terms outside their range", async () => {
    const r = await call(GET, "demo-01", "?premium=9");
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("premium must be between");
  });
});

it("says why there is no highest price, on the page and in the PDF", () => {
  const a = companyAssumptions(mayur);
  const reason = (overrides: Partial<Assumptions>) => {
    const pack = diligencePack(mayur, { ...a, ...overrides });
    expect(pack.hurdlePrice).toBeNull();
    return noPriceReason(pack);
  };
  // The scenario clears its hurdle; only the solver's 100× cap hides the price.
  expect(reason({ exitMultiple: 100, hurdleRate: 0.05 })).toBe(
    "The highest price is above the model's 100× limit.",
  );
  expect(reason({ growthRate: -0.5 })).toBe("Needs a funded plan first.");
});
