import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseCorporateHtml } from "../pipeline/sourcing/corporate-html";

const url = "https://fictional-issuer.example.test/quarterly-results";
const trust = { allowedHosts: ["fictional-issuer.example.test"] };
const disclosure =
  '<meta property="article:published_time" content="2026-10-26">';
const page = (body: string, head = disclosure) =>
  "<html><head><title>Fictional Industrials Results</title>" +
  head +
  "</head><body>" +
  body +
  "</body></html>";
const row = (name: string, ...values: string[]) =>
  "<tr><td>" +
  name +
  "</td>" +
  values.map((value) => "<td>" + value + "</td>").join("") +
  "</tr>";
function table(
  caption: string,
  headers: string[],
  rows: string[],
  id = "results",
) {
  return (
    '<table id="' +
    id +
    '"><caption>' +
    caption +
    "</caption><thead><tr><th>Particulars</th>" +
    headers.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows.join("") +
    "</tbody></table>"
  );
}
const quarter = "Quarter ended 30.09.2026";
const parseTables = (body: string) =>
  parseCorporateHtml(
    { sourceUrl: url, html: page(body), kind: "financial-table" },
    trust,
  );

describe("saved issuer HTML financial facts", () => {
  it("binds amount and metric to precise logical duration and row, even when period-end is shared", () => {
    const html = page(
      '<table id="results"><caption>Standalone results (&#8377; in lakh)</caption>' +
        '<thead><tr><th rowspan="2">Particulars</th><th colspan="2">Quarter ended</th><th>Six months ended</th></tr>' +
        "<tr><th>30.09.2026</th><th>30.06.2026</th><th>30.09.2026</th></tr></thead>" +
        "<tbody>" +
        row("Revenue from operations", "12,799", "13,191", "24,348") +
        row("Profit before tax", "2,021", "(100.25)", "5,800") +
        row("Profit after tax", "1,500", "(88.75)", "4,100") +
        "</tbody></table>",
    );
    const result = parseCorporateHtml(
      { sourceUrl: url, html, kind: "financial-table" },
      trust,
    );
    expect(result.status).toBe("parsed");
    expect(result.source).toMatchObject({
      url,
      publishedOn: "2026-10-26",
      publishedAt: null,
      fetchedOn: null,
      sha256: createHash("sha256").update(html, "utf8").digest("hex"),
    });
    const sameEnd = result.facts.filter(
      (f) =>
        f.metric === "revenue-from-operations" && f.period.end === "2026-09-30",
    );
    expect(
      sameEnd.map((f) => [
        f.period.durationMonths,
        f.amount.raw,
        f.amount.normalizedCrore,
      ]),
    ).toEqual([
      [3, "12,799", 127.99],
      [6, "24,348", 243.48],
    ]);
    const pbt = result.facts.find(
      (f) =>
        f.metric === "profit-before-tax" &&
        f.period.end === "2026-09-30" &&
        f.period.durationMonths === 3,
    )!;
    expect(pbt).toMatchObject({
      basis: "Standalone",
      amount: { raw: "2,021", normalizedCrore: 20.21 },
      locator: {
        kind: "table-cell",
        tableIndex: 1,
        rowIndex: 4,
        columnIndex: 2,
        header: "Quarter ended | 30.09.2026",
        tableId: "results",
      },
    });
    expect(pbt.excerptSha256).toBe(
      createHash("sha256").update(pbt.excerpt, "utf8").digest("hex"),
    );
    expect(pbt.excerptSha256).not.toBe(result.source?.sha256);
    expect(
      result.facts.find(
        (f) =>
          f.metric === "profit-before-tax" && f.period.end === "2026-06-30",
      )?.amount.value,
    ).toBe(-100.25);
  });

  it("cannot bleed a preceding heading into sibling sections or explicit caption basis", () => {
    const result = parseTables(
      "<section><h2>Standalone results</h2>" +
        table(
          "Results (INR crore)",
          [quarter],
          [row("Revenue from operations", "100.00")],
          "standalone",
        ) +
        "</section><section>" +
        table(
          "Consolidated results (₹ in crores)",
          [quarter],
          [row("Revenue from operations", "101.00")],
          "group",
        ) +
        "</section><section>" +
        table(
          "Results (Rs. in crore)",
          [quarter],
          [row("Revenue from operations", "102.00")],
          "unlabelled",
        ) +
        "</section>",
    );
    expect(result.status).toBe("review");
    expect(
      result.facts.map(({ basis, amount }) => [basis, amount.value]),
    ).toEqual([
      ["Standalone", 100],
      ["Consolidated", 101],
      [null, 102],
    ]);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "missing-table-basis" }),
    );
  });

  it("detects conflicts before rounding canonically parsed decimals or mixing units", () => {
    const source =
      table(
        "Standalone (₹ in crore)",
        [quarter],
        [row("Total income", "820000000000.0002")],
      ) +
      table(
        "Standalone (Rs. in crore)",
        [quarter],
        [row("Total income", "820000000000.0003")],
      );
    const result = parseTables(source);
    expect(result.status).toBe("review");
    expect(result.facts).toEqual([]);
    expect(result.warnings).toContainEqual(
      expect.objectContaining({ code: "conflicting-fact" }),
    );
    const same = parseTables(
      table(
        "Standalone (INR crore)",
        [quarter],
        [row("Total income", "127.9900")],
      ) +
        table(
          "Standalone (₹ in lakh)",
          [quarter],
          [row("Total income", "12,799")],
        ),
    );
    expect(same.facts).toHaveLength(1);
    expect(same.warnings).toEqual([]);
  });

  it("withholds untyped columns and missing amounts, without using nearby matching numbers", () => {
    const report = parseTables(
      table(
        "Standalone INR lakh",
        ["Periods ended 30.09.2026", quarter],
        [
          row("Revenue from operations", "12,799", "—"),
          row("Profit before tax", "20", "1,2,3"),
        ],
      ) +
        table(
          "Standalone amounts",
          [quarter],
          [row("Revenue from operations", "12,799")],
          "unspecified-unit",
        ),
    );
    expect(report.facts).toEqual([]);
    expect(report.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining([
        "unsupported-or-ambiguous-period",
        "missing-cell-value",
        "unsupported-cell-value",
        "missing-table-unit",
      ]),
    );
  });
});

describe("saved press passages and dated provenance", () => {
  const body =
    "<main><article><h1>Fictional notice</h1><p>The <strong>board</strong> met &amp; published selected results.</p></article></main>";
  it("returns normalized exact excerpt and location without inferring a fact or event", () => {
    const result = parseCorporateHtml(
      { sourceUrl: url, html: page(body), kind: "press-release" },
      trust,
    );
    expect(result.status).toBe("parsed");
    expect(result.facts).toEqual([]);
    expect(result.passages).toMatchObject([
      {
        excerpt: "The board met & published selected results.",
        locator: {
          kind: "passage",
          container: "article",
          paragraphIndex: 1,
          heading: "Fictional notice",
        },
      },
    ]);
    expect(result.passages[0].excerptSha256).toBe(
      createHash("sha256")
        .update(result.passages[0].excerpt, "utf8")
        .digest("hex"),
    );
  });
  it("does not lift a modified or fetched date into publication", () => {
    const html = page(
      body,
      '<meta property="article:modified_time" content="2026-10-29T11:00:00Z">',
    );
    const result = parseCorporateHtml(
      {
        sourceUrl: url,
        html,
        kind: "press-release",
        fetchedOn: "2026-10-30T12:00:00Z",
      },
      trust,
    );
    expect(result.status).toBe("review");
    expect(result.source).toMatchObject({
      publishedOn: null,
      publishedAt: null,
      fetchedOn: "2026-10-30T12:00:00.000Z",
    });
    expect(result.warnings).toContainEqual({
      code: "missing-publication-date",
      locator: null,
    });
  });
  it("retains equivalent offset timestamps without inventing one civil publication date", () => {
    const html = page(
      body,
      '<meta property="article:published_time" content="2026-11-10T00:10:00+05:30">' +
        '<meta property="article:published_time" content="2026-11-09T18:40:00Z">',
    );
    const result = parseCorporateHtml(
      { sourceUrl: url, html, kind: "press-release" },
      trust,
    );
    expect(result.source).toMatchObject({
      publishedAt: "2026-11-09T18:40:00.000Z",
      publishedOn: null,
    });
    expect(result.warnings).toContainEqual({
      code: "ambiguous-publication-civil-date",
      locator: null,
    });
  });
  it("keeps paragraphs in nested templates and non-rendered subtrees out of excerpts", () => {
    const input = page(
      "<main><article><template><template><p>Inner template only.</p></template><p>Outer template only.</p></template>" +
        '<p aria-hidden="true">Do not quote.</p><p>Visible notice.</p></article></main>',
    );
    const result = parseCorporateHtml(
      { sourceUrl: url, html: input, kind: "press-release" },
      trust,
    );
    expect(result.passages.map((p) => p.excerpt)).toEqual(["Visible notice."]);
  });
});
