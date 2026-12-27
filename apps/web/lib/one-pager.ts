import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type RGB,
} from "pdf-lib";
import {
  validateFinancials,
  type Assumptions,
  type Company,
  type SourceRef,
} from "@buyout/engine";
import { FIELD_LABELS } from "./analyst";
import {
  CASE_NOTES,
  DEFAULT_DEAL_TERMS,
  diligencePack,
  headroomTests,
  type DealTerms,
  type DiligencePack,
} from "./diligence";
import { num } from "./format";
import { assumptionLabel, assumptionValue } from "./scenario";

const WITHHELD = "Withheld";

// Values are bounded in length so no input can push a figure off the page.
const scaled = (v: number, limit: number, format: (v: number) => string) =>
  Math.abs(v) >= limit ? v.toExponential(2) : format(v);
const known = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v);
const pct = (v: number | null, digits = 1) =>
  known(v) ? `${scaled(v * 100, 1e7, (x) => x.toFixed(digits))}%` : WITHHELD;
const signedPct = (v: number | null) =>
  known(v) ? `${v < 0 ? "-" : "+"}${pct(Math.abs(v))}` : WITHHELD;
const times = (v: number | null, digits = 1) =>
  known(v) ? `${scaled(v, 1e6, (x) => x.toFixed(digits))}×` : WITHHELD;
/** A small non-zero amount must not print as zero. */
const amount = (v: number) =>
  v !== 0 && Math.abs(v) < 0.05
    ? "under 0.1"
    : scaled(v, 1e7, (x) => num(x, Math.abs(x) < 10 ? 1 : 0));
const crore = (v: number | null) =>
  known(v) ? `INR ${amount(v)} Cr` : WITHHELD;
/** A rate the analyst typed: 20% stays 20%, 12.5% stays 12.5%. */
const rate = (v: number) => `${Number((v * 100).toFixed(2))}%`;
/** Adds decimals until two different values stop reading as the same one. */
function apart(
  v: number,
  other: number,
  format: (v: number, digits: number) => string,
) {
  let digits = 1;
  while (
    digits < 4 &&
    v !== other &&
    format(v, digits) === format(other, digits)
  )
    digits++;
  return format(v, digits);
}

/** One sentence of judgment and one of price, both read off the model. */
export function onePagerVerdict(company: Company, pack: DiligencePack) {
  const { model, hurdlePrice, assumptions: a } = pack,
    hurdle = rate(a.hurdleRate);
  if (!model.investable || model.irr === null)
    return model.fundingGap > 0
      ? {
          headline: `Not financeable as modeled: the plan runs ${crore(model.fundingGap)} short of cash.`,
          detail:
            "Returns and the highest price are withheld because that funding is not modeled.",
        }
      : {
          headline:
            "Returns withheld: EBITDA does not stay positive through the plan.",
          detail: "No return or highest price can be shown for this scenario.",
        };
  const irr = apart(model.irr, a.hurdleRate, pct);
  const headline =
    model.exitEquity <= 0
      ? `Misses the ${hurdle} hurdle: the sponsor loses all of its equity.`
      : `${model.irr >= a.hurdleRate ? "Clears" : "Misses"} the ${hurdle} hurdle: ${irr} IRR at ${times(a.entryMultiple)} EV / EBITDA.`;
  if (!hurdlePrice) return { headline, detail: noPriceReason(pack) };
  const gap =
    company.marketCap > 0
      ? hurdlePrice.equityValue / company.marketCap - 1
      : null;
  return {
    headline,
    detail: `Highest price that earns ${hurdle}: ${apart(hurdlePrice.entryMultiple, a.entryMultiple, times)} EV / EBITDA, or ${crore(hurdlePrice.equityValue)} of equity${
      gap === null
        ? ""
        : ` (${pct(Math.abs(gap))} ${gap < 0 ? "below" : "above"} recorded market value)`
    }.`,
  };
}
/** Why a scenario has no highest price. The solver stops at 100× EBITDA. */
function noPriceReason({ model, assumptions: a }: DiligencePack) {
  if (!model.investable || model.irr === null)
    return "Needs a funded plan first.";
  return model.irr >= a.hurdleRate
    ? "The highest price is above the model's 100× limit."
    : "No funded price earns this hurdle.";
}

// The site's editorial palette, on white for printing.
const hex = (v: number) =>
  rgb((v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255);
const INK = hex(0x22251f),
  MUTED = hex(0x575b52),
  QUIET = hex(0xf1eee5),
  LINE = hex(0xd9d4c7),
  RUST = hex(0x8a412c),
  WHITE = rgb(1, 1, 1);
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 40,
  WIDTH = A4[0] - MARGIN * 2,
  GUTTER = 22,
  HALF = (WIDTH - GUTTER) / 2;

const REPLACEMENTS: Record<string, string> = {
  "₹": "Rs ",
  "−": "-",
  "‐": "-",
  "‑": "-",
  "\u00a0": " ",
};
/** Keeps what the built-in fonts can draw; anything else becomes a plain substitute. */
function encodable(value: string, supported: Set<number>) {
  const has = (c: string) => supported.has(c.codePointAt(0)!);
  let out = "";
  for (const char of value.replace(/\s+/g, " ")) {
    if (REPLACEMENTS[char] !== undefined) out += REPLACEMENTS[char];
    else if (/\p{Cc}|\p{Cf}/u.test(char)) continue;
    else if (has(char)) out += char;
    else {
      const plain = [...char.normalize("NFKD")].filter(has).join("");
      // A mark that belongs to the previous letter adds nothing on its own.
      out += plain || (/\p{M}/u.test(char) || out.endsWith("?") ? "" : "?");
    }
  }
  return out.replace(/ +/g, " ").trim();
}

const widths = new WeakMap<PDFFont, Map<string, number>>();
/**
 * Width as drawn. The library's own measure subtracts kerning that it does not
 * apply when drawing, which would let long lines run past the margin.
 */
function measure(font: PDFFont, value: string, size: number) {
  const known = widths.get(font) ?? new Map<string, number>();
  widths.set(font, known);
  let total = 0;
  for (const char of value) {
    let width = known.get(char);
    if (width === undefined) {
      width = font.widthOfTextAtSize(char, 1);
      known.set(char, width);
    }
    total += width;
  }
  return total * size;
}

function shorten(font: PDFFont, value: string, size: number, max: number) {
  if (measure(font, value, size) <= max) return value;
  let low = 0,
    high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (measure(font, `${value.slice(0, mid).trimEnd()}…`, size) <= max)
      low = mid;
    else high = mid - 1;
  }
  return `${value.slice(0, low).trimEnd()}…`;
}

/** Greedy wrap. Overlong words are broken; the last allowed line is shortened. */
function wrap(
  font: PDFFont,
  value: string,
  size: number,
  max: number,
  limit = Infinity,
) {
  const fits = (s: string) => measure(font, s, size) <= max;
  const words = value.split(" ").flatMap((word) => {
    const parts: string[] = [];
    let part = "";
    for (const char of word) {
      if (part && !fits(part + char)) {
        parts.push(part);
        part = "";
      }
      part += char;
    }
    return [...parts, part];
  });
  const lines: string[] = [];
  let line = "";
  for (const [i, word] of words.entries()) {
    const next = line ? `${line} ${word}` : word;
    if (!line || fits(next)) line = next;
    else if (lines.length + 1 >= limit)
      return [
        ...lines,
        // Always over width, so the reader sees that text was cut.
        shorten(font, `${line} ${words.slice(i).join(" ")}`, size, max),
      ];
    else {
      lines.push(line);
      line = word;
    }
  }
  return line ? [...lines, line] : lines;
}

/** Latest-year citations: document title, then each page with its figures. */
function latestSources(company: Company, year: number) {
  const documents = new Map<string, Map<number, string[]>>();
  const seen = new Set<SourceRef["field"]>();
  for (const s of company.sources) {
    // The first reference is the one the workspace shows.
    if (s.year !== year || seen.has(s.field)) continue;
    seen.add(s.field);
    const pages = documents.get(s.title) ?? new Map<number, string[]>();
    documents.set(s.title, pages);
    pages.set(s.page, [...(pages.get(s.page) ?? []), FIELD_LABELS[s.field]]);
  }
  return [...documents].map(([title, pages]) => ({
    title,
    detail: [...pages]
      .sort(([a], [b]) => a - b)
      .map(([page, fields]) => `p. ${page}: ${fields.join(", ")}`)
      .join("; "),
  }));
}

export interface OnePagerOptions {
  /** Reporting basis, when the dataset guarantees one. */
  basis?: "Standalone";
  generatedAt?: Date;
}

/**
 * A single A4 page for one company and one scenario. Every figure is a company
 * record or an engine result; missing results are named, never filled in.
 */
export async function buildOnePager(
  source: Company,
  a: Assumptions,
  terms: DealTerms = DEFAULT_DEAL_TERMS,
  { basis, generatedAt = new Date() }: OnePagerOptions = {},
): Promise<Uint8Array> {
  if (
    source.qualityIssues.length ||
    validateFinancials(source.financials).length
  )
    throw new Error(
      "Data incomplete: export blocked until evidence checks pass",
    );
  const company = {
    ...source,
    financials: [...source.financials]
      .sort((x, y) => x.year - y.year)
      .slice(-5),
  };
  const pack = diligencePack(company, a, terms);
  const { model, hurdlePrice, market, structure } = pack;
  const base = company.financials.at(-1)!,
    demo = company.dataKind === "demo",
    funded = model.investable && model.irr !== null,
    hurdle = rate(a.hurdleRate);

  const pdf = await PDFDocument.create();
  const [regular, bold] = await Promise.all(
    [StandardFonts.Helvetica, StandardFonts.HelveticaBold].map((f) =>
      pdf.embedFont(f),
    ),
  );
  const supported = new Set(regular.getCharacterSet());
  const clean = (value: string) => encodable(value, supported);
  const name = clean(company.name) || "Unnamed company";
  pdf.setTitle(`${name}: one-page buyout summary`);
  pdf.setSubject(
    demo ? "Fictional sample data" : "Model output, not a recommendation",
  );
  pdf.setCreator("Buyout Radar");
  pdf.setProducer("Buyout Radar");
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);
  pdf.setLanguage("en-IN");

  const page = pdf.addPage(A4);
  let y = A4[1] - 34;
  type Style = {
    size?: number;
    font?: PDFFont;
    color?: RGB;
    right?: boolean;
    max?: number;
    /** Figures shrink as far as needed; a cut number would mislead. */
    figure?: boolean;
  };
  /** Draws at a baseline. With `max`, text shrinks a little, then is shortened. */
  const text = (
    value: string,
    x: number,
    baseline: number,
    { size = 8.5, font = regular, color = INK, right, max, figure }: Style = {},
  ) => {
    let s = clean(value);
    if (max !== undefined) {
      const natural = measure(font, s, size);
      if (natural > max)
        size = Math.max(figure ? 0 : size * 0.7, (size * max) / natural);
      if (!figure) s = shorten(font, s, size, max);
    }
    page.drawText(s, {
      x: right ? x - measure(font, s, size) : x,
      y: baseline,
      size,
      font,
      color,
    });
  };
  const rule = (x: number, at: number, width: number, thickness = 0.6) =>
    page.drawLine({
      start: { x, y: at },
      end: { x: x + width, y: at },
      thickness,
      color: LINE,
    });
  const heading = (
    title: string,
    x: number,
    top: number,
    width: number,
    note = "",
  ) => {
    text(title, x, top - 10, { size: 10.5, font: bold });
    if (note)
      text(note, x + width, top - 10, {
        size: 7,
        color: MUTED,
        right: true,
        max: width - measure(bold, title, 10.5) - 10,
      });
    rule(x, top - 15, width);
    return top - 15;
  };
  /** First column is left aligned, the rest right aligned at even spacing. */
  const table = (
    x: number,
    top: number,
    width: number,
    first: number,
    head: string[],
    rows: { cells: string[]; strong?: boolean; note?: string }[],
    rowHeight = 14,
  ) => {
    const step = (width - first) / (head.length - 1);
    const draw = (cells: string[], baseline: number, style: Style) =>
      cells.forEach((cell, i) =>
        i === 0
          ? text(cell, x, baseline, { ...style, max: first - 4 })
          : text(cell, x + first + step * i, baseline, {
              ...style,
              right: true,
              figure: true,
              max: step - 4,
            }),
      );
    draw(head, top - 10, { size: 7, color: MUTED });
    let at = top - 14;
    for (const row of rows) {
      const height = rowHeight + (row.note ? 8 : 0),
        baseline = at - (rowHeight + 6) / 2;
      draw(row.cells, baseline, { font: row.strong ? bold : regular });
      if (row.note)
        text(row.note, x, baseline - 9, {
          size: 6.5,
          color: MUTED,
          max: width,
        });
      at -= height;
      rule(x, at, width, 0.35);
    }
    return at;
  };

  // Masthead
  text("BUYOUT RADAR", MARGIN, y, { size: 7.5, font: bold });
  text("One-page buyout summary", MARGIN + WIDTH, y, {
    size: 7.5,
    color: MUTED,
    right: true,
  });
  y -= 10;
  if (demo) {
    page.drawRectangle({
      x: MARGIN,
      y: y - 18,
      width: WIDTH,
      height: 18,
      color: RUST,
    });
    text(
      "FICTIONAL SAMPLE DATA. This company, its figures and its documents do not exist.",
      MARGIN + 9,
      y - 12,
      { size: 8.5, font: bold, color: WHITE, max: WIDTH - 18 },
    );
    y -= 24;
  } else rule(MARGIN, y, WIDTH);

  // Company
  let nameSize = 22;
  while (nameSize > 16 && measure(bold, name, nameSize) > WIDTH) nameSize -= 1;
  for (const line of wrap(bold, name, nameSize, WIDTH, 2)) {
    y -= nameSize + 2;
    text(line, MARGIN, y, { size: nameSize, font: bold });
  }
  y -= 15;
  text(
    [
      // Shortened first, so a long label never pushes out the market value.
      shorten(bold, clean(company.ticker), 8.5, 90),
      shorten(bold, clean(company.sector), 8.5, 130),
      `FY${base.year} annual figures`,
      demo
        ? "Fictional company"
        : basis
          ? `${basis} accounts`
          : "Published financials",
      `Market value ${company.marketCap > 0 ? crore(company.marketCap) : "not recorded"}`,
    ].join("  ·  "),
    MARGIN,
    y,
    { size: 8.5, font: bold, color: MUTED, figure: true, max: WIDTH },
  );
  y -= 4;
  for (const line of wrap(regular, clean(company.description), 8.5, WIDTH, 2)) {
    y -= 11;
    text(line, MARGIN, y, { size: 8.5, color: MUTED });
  }

  // Verdict
  const verdict = onePagerVerdict(company, pack);
  const headline = wrap(bold, clean(verdict.headline), 12, WIDTH - 24, 2),
    detail = wrap(regular, clean(verdict.detail), 9, WIDTH - 24, 2);
  const verdictHeight = 15 + headline.length * 15 + detail.length * 12;
  y -= 11;
  page.drawRectangle({
    x: MARGIN,
    y: y - verdictHeight,
    width: WIDTH,
    height: verdictHeight,
    color: QUIET,
  });
  page.drawRectangle({
    x: MARGIN,
    y: y - verdictHeight,
    width: 3,
    height: verdictHeight,
    color: funded ? INK : RUST,
  });
  let line = y - 5;
  for (const s of headline) {
    line -= 15;
    text(s, MARGIN + 14, line, { size: 12, font: bold });
  }
  for (const s of detail) {
    line -= 12;
    text(s, MARGIN + 14, line - 1, { size: 9 });
  }
  y -= verdictHeight + 12;

  // Key returns
  const exitYear = `FY${base.year + a.holdYears}`;
  const tiles = [
    [
      "IRR",
      funded ? apart(model.irr!, a.hurdleRate, pct) : WITHHELD,
      `Hurdle ${hurdle}`,
    ],
    [
      "MOIC",
      times(model.moic),
      `Sale after ${assumptionValue("holdYears", a.holdYears)}`,
    ],
    ["Entry EV / EBITDA", times(a.entryMultiple), `EV ${crore(model.entryEV)}`],
    ["Exit EV / EBITDA", times(a.exitMultiple), `At end of ${exitYear}`],
    [
      "Sponsor equity",
      crore(model.sponsorEquity),
      `Total uses ${crore(model.totalUses)}`,
    ],
    ["New debt", crore(model.initialDebt), `Limit ${times(a.leverage)} EBITDA`],
  ];
  const tile = WIDTH / tiles.length;
  tiles.forEach(([label, value, note], i) => {
    const x = MARGIN + tile * i + (i ? 9 : 0),
      max = tile - (i ? 14 : 5);
    if (i)
      page.drawLine({
        start: { x: MARGIN + tile * i, y },
        end: { x: MARGIN + tile * i, y: y - 38 },
        thickness: 0.6,
        color: LINE,
      });
    text(label, x, y - 7, { size: 7, color: MUTED, max });
    text(value, x, y - 23, {
      size: 13,
      font: bold,
      color: value === WITHHELD ? RUST : INK,
      figure: true,
      max,
    });
    text(note, x, y - 35, { size: 7, color: MUTED, max });
  });
  y -= 51;

  // Price and cases
  const right = MARGIN + HALF + GUTTER;
  let left = heading("What to pay", MARGIN, y, HALF, "Equity in INR crore");
  const versusMarket = (v: number | null) =>
    company.marketCap > 0 ? signedPct(v) : WITHHELD;
  left = table(
    MARGIN,
    left,
    HALF,
    84,
    ["Price", "IRR", "EV/EBITDA", "Equity", "vs market"],
    [
      {
        cells: [
          "This scenario",
          pct(model.irr),
          times(a.entryMultiple),
          amount(model.purchaseEquity),
          versusMarket(market.impliedPremium),
        ],
      },
      {
        cells: [
          `Market ${terms.premium < 0 ? "less" : "plus"} ${rate(Math.abs(terms.premium))}`,
          pct(market.irr),
          times(market.entryMultiple),
          market.entryMultiple === null
            ? WITHHELD
            : amount(company.marketCap * (1 + terms.premium)),
          versusMarket(terms.premium),
        ],
      },
      {
        strong: hurdlePrice !== null,
        cells: [
          `Highest for ${hurdle}`,
          ...(hurdlePrice
            ? [
                pct(hurdlePrice.targetIrr),
                times(hurdlePrice.entryMultiple),
                amount(hurdlePrice.equityValue),
                versusMarket(hurdlePrice.equityValue / company.marketCap - 1),
              ]
            : Array<string>(4).fill(WITHHELD)),
        ],
        note: hurdlePrice ? undefined : noPriceReason(pack),
      },
    ],
    18,
  );
  let other = heading(
    "Downside, base and upside",
    right,
    y,
    HALF,
    "Not forecasts",
  );
  other = table(
    right,
    other,
    HALF,
    HALF - 108,
    ["Change to the scenario", "IRR", "MOIC"],
    pack.cases.map((c) => ({
      cells: [c.name, pct(c.irr), times(c.moic)],
      strong: c.name === "Base",
      note:
        c.irr !== null
          ? CASE_NOTES[c.name]
          : `${CASE_NOTES[c.name]}. ${
              c.error
                ? "Cannot be modeled"
                : c.fundingGap
                  ? `Short by ${crore(c.fundingGap)}`
                  : "EBITDA turns negative"
            }.`,
    })),
    14,
  );
  y = Math.min(left, other) - 17;

  // Headroom and control
  left = heading(
    "How far earnings can fall",
    MARGIN,
    y,
    HALF,
    "EBITDA below plan, every year",
  );
  const facts = (
    x: number,
    top: number,
    rows: { label: string; value: string; note: string }[],
  ) => {
    let at = top;
    for (const row of rows) {
      text(row.label, x, at - 10.5, { max: 58 });
      text(row.value, x + 60, at - 10.5, { font: bold, figure: true, max: 54 });
      text(row.note, x + 118, at - 10.5, {
        size: 7,
        color: MUTED,
        max: HALF - 118,
      });
      at -= 15.5;
      rule(x, at, HALF, 0.35);
    }
    return at;
  };
  left = facts(MARGIN, left, headroomTests(pack));
  other = heading(
    "Ownership and control",
    right,
    y,
    HALF,
    "Percent of all shares",
  );
  const share = (v: number) => `${v.toFixed(1)}%`;
  other = facts(right, other, [
    {
      label: "Promoters",
      value: share(company.promoterPct),
      note: `${share(company.pledgedPct)} of their shares are pledged`,
    },
    {
      label: "Buyer reaches",
      value: structure ? share(structure.stakePct.expected) : WITHHELD,
      note: `${rate(terms.promoterStakeSold)} of promoter stake, ${rate(terms.acceptance)} tender`,
    },
    {
      label: "Open offer",
      value: !structure
        ? WITHHELD
        : structure.openOffer.required
          ? share(structure.openOffer.sizePct)
          : "None",
      note: !structure
        ? "No usable market value"
        : structure.openOffer.required
          ? `Up to ${crore(structure.openOffer.maximumCost)}`
          : "No promoter shares bought",
    },
  ]);
  y = Math.min(left, other) - 17;

  // History
  y = heading("Five-year history", MARGIN, y, WIDTH, "INR crore");
  const reported = (pick: (f: (typeof company.financials)[number]) => number) =>
    company.financials.map((f) => scaled(pick(f), 1e8, (v) => num(v, 1)));
  y = table(
    MARGIN,
    y,
    WIDTH,
    130,
    ["Financial year", ...company.financials.map((f) => `FY${f.year}`)],
    [
      { cells: ["Revenue", ...reported((f) => f.revenue)] },
      { cells: ["Reported EBITDA", ...reported((f) => f.ebitda)] },
      {
        cells: [
          "EBITDA margin",
          ...company.financials.map((f) => pct(f.ebitda / f.revenue)),
        ],
      },
      { cells: ["Profit after tax", ...reported((f) => f.pat)] },
      {
        cells: [
          "Net debt (negative is net cash)",
          ...reported((f) => f.debt - f.cash),
        ],
      },
    ],
    15,
  );
  if (model.entryEbitda !== base.ebitda) {
    y -= 9;
    text(
      `Entry EBITDA is ${crore(model.entryEbitda)} after accepted one-off adjustments to the reported FY${base.year} figure.`,
      MARGIN,
      y,
      { size: 7, color: MUTED, max: WIDTH },
    );
  }
  y -= 17;

  // Assumptions
  y = heading(
    "Assumptions used",
    MARGIN,
    y,
    WIDTH,
    "Illustrative terms, not financing offers",
  );
  const keys = Object.keys(a) as (keyof Assumptions)[],
    columns = 4,
    column = (WIDTH - 14 * (columns - 1)) / columns,
    perColumn = Math.ceil(keys.length / columns);
  keys.forEach((key, i) => {
    const x = MARGIN + Math.floor(i / perColumn) * (column + 14),
      baseline = y - 12 - (i % perColumn) * 13;
    text(assumptionLabel(key), x, baseline, {
      size: 7.5,
      color: MUTED,
      max: column - 38,
    });
    text(assumptionValue(key, a[key]), x + column, baseline, {
      size: 7.5,
      font: bold,
      right: true,
      figure: true,
      max: 38,
    });
  });
  y -= perColumn * 13 + 13;

  // Sources take exactly the height left above the footer
  const footer = 30;
  y = heading(
    `Sources for FY${base.year}`,
    MARGIN,
    y,
    WIDTH,
    "Earlier years are cited in the workspace",
  );
  const SMALL = 7.5,
    LEADING = 10;
  const room = Math.max(1, Math.floor((y - 3 - (footer + 26)) / LEADING));
  const documents = latestSources(company, base.year);
  const listed =
    documents.length > room
      ? documents.slice(0, Math.max(0, room - 1))
      : documents;
  const titleWidth = 150,
    detailWidth = WIDTH - titleWidth - 10;
  // Every document keeps one line; spare lines go to entries in order.
  let spare = room - listed.length - (listed.length < documents.length ? 1 : 0);
  y -= 2;
  for (const d of listed) {
    const full = wrap(regular, clean(d.detail), SMALL, detailWidth);
    const titles = wrap(bold, clean(d.title), SMALL, titleWidth);
    const lines = Math.min(
      1 + spare,
      Math.max(full.length, Math.min(titles.length, 2)),
    );
    spare -= lines - 1;
    const shownTitle = wrap(bold, clean(d.title), SMALL, titleWidth, lines),
      shown = wrap(regular, clean(d.detail), SMALL, detailWidth, lines);
    for (let i = 0; i < lines; i++) {
      y -= LEADING;
      if (shownTitle[i])
        text(shownTitle[i], MARGIN, y, { size: SMALL, font: bold });
      if (shown[i])
        text(shown[i], MARGIN + titleWidth + 10, y, {
          size: SMALL,
          color: MUTED,
        });
    }
  }
  const hidden = documents.length - listed.length;
  if (hidden)
    text(
      `${hidden} more ${hidden === 1 ? "document is" : "documents are"} listed in the workspace.`,
      MARGIN,
      y - LEADING,
      { size: SMALL, color: MUTED },
    );
  if (!documents.length)
    text("No sources recorded for this year.", MARGIN, y - LEADING, {
      size: SMALL,
      color: RUST,
    });

  // Footer
  rule(MARGIN, footer + 22, WIDTH);
  text(
    `Model output, not an offer, valuation or recommendation.${demo ? " All data on this page is fictional." : ""}`,
    MARGIN,
    footer + 11,
    { size: 7.5, font: bold, color: demo ? RUST : INK },
  );
  text(
    "Returns assume 100% ownership and depend on the assumptions above. Check every figure against its source before relying on it.",
    MARGIN,
    footer,
    { size: 7, color: MUTED },
  );
  text(
    `Generated ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(generatedAt)}`,
    MARGIN + WIDTH,
    footer + 11,
    { size: 7, color: MUTED, right: true },
  );

  return pdf.save();
}
