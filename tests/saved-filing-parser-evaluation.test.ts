import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseCorporateHtml } from "../pipeline/sourcing/corporate-html.ts";
import {
  AMBIGUOUS_BASIS,
  CAPTURED_ON,
  CONFLICTING_FACTS,
  DUPLICATE_PERIOD_HEADER,
  FICTIONAL_HOST,
  KNOWN_PUBLICATION,
  ONE_VALID_TABLE,
  ORACLE_CELLS,
  PERIOD_AND_SCALE_DOCUMENT,
  RELEASE_PASSAGES,
  SOURCE_URL,
  UNCLEAR_NUMBERS,
  UNCLEAR_PERIODS,
  UNCLEAR_UNITS,
  document,
  obviousTable,
} from "./fixtures/saved-filing-parser-holdout.ts";

const sha256 = (content: string) =>
  createHash("sha256").update(content, "utf8").digest("hex");
const policy = { allowedHosts: [FICTIONAL_HOST] };
const parse = (
  html: string,
  kind: "financial-table" | "press-release" = "financial-table",
) =>
  parseCorporateHtml(
    { sourceUrl: SOURCE_URL, html, kind, fetchedOn: CAPTURED_ON },
    policy,
  );
const stableOrder = <T>(rows: readonly T[]) =>
  [...rows].sort((a, b) => {
    const keyA = JSON.stringify(a),
      keyB = JSON.stringify(b);
    return keyA < keyB ? -1 : keyA > keyB ? 1 : 0;
  });
const factOracleFields = (result: ReturnType<typeof parse>) =>
  result.facts.map((f) => ({
    basis: f.basis,
    metric: f.metric,
    end: f.period.end,
    months: f.period.durationMonths,
    value: f.amount.value,
    normalized: f.amount.normalizedCrore,
    unit: f.amount.unit,
  }));

describe("independent synthetic saved-filing fact holdout", () => {
  it("matches every labeled cell of two source tables, separating quarter, six months, nine months and year", () => {
    const report = parse(PERIOD_AND_SCALE_DOCUMENT);
    expect(report.status).toBe("parsed");
    expect(report.source).toMatchObject({
      url: SOURCE_URL,
      publishedOn: "2026-11-10",
      publishedAt: KNOWN_PUBLICATION,
      fetchedOn: CAPTURED_ON,
      sha256: sha256(PERIOD_AND_SCALE_DOCUMENT),
    });
    expect(stableOrder(factOracleFields(report))).toEqual(
      stableOrder(ORACLE_CELLS),
    );

    const revenue = report.facts.filter(
      (fact) =>
        fact.basis === "Standalone" &&
        fact.metric === "revenue-from-operations",
    );
    const quarter = revenue.find(
      (fact) =>
        fact.period.end === "2026-09-30" && fact.period.durationMonths === 3,
    )!;
    const previousQuarter = revenue.find(
      (fact) => fact.period.end === "2026-06-30",
    )!;
    const halfYear = revenue.find((fact) => fact.period.durationMonths === 6)!;
    expect(quarter.amount.raw).toBe("1,250.00");
    expect(previousQuarter.amount.raw).toBe(quarter.amount.raw);
    expect(quarter.locator).toMatchObject({
      kind: "table-cell",
      tableIndex: 1,
      rowIndex: 3,
      columnIndex: 2,
    });
    expect(previousQuarter.locator.columnIndex).toBe(3);
    expect(halfYear.locator.columnIndex).toBe(4);
    expect(quarter.locator.header).toContain("Quarter ended");
    expect(halfYear.locator.header).toContain("Six months ended");
    for (const fact of report.facts) {
      expect(fact.excerpt).toContain(fact.amount.raw);
      expect(fact.excerptSha256).toBe(sha256(fact.excerpt));
    }
  });

  it("uses exact scope and locator, not the repeated numeral, to distinguish facts and units", () => {
    const { facts } = parse(PERIOD_AND_SCALE_DOCUMENT);
    const clones = facts.filter((f) => f.amount.raw === "1,250.00");
    expect(clones).toHaveLength(5);
    expect(
      new Set(
        clones.map((f) =>
          [
            f.locator.tableIndex,
            f.locator.rowIndex,
            f.locator.columnIndex,
          ].join("/"),
        ),
      ).size,
    ).toBe(clones.length);
    expect(new Set(clones.map((f) => f.amount.normalizedCrore))).toEqual(
      new Set([12.5, 1_250]),
    );
    expect(clones.some((f) => f.metric === "total-income")).toBe(true);
    const negatives = facts.filter((f) => f.amount.raw === "(48.75)");
    expect(negatives.map((f) => f.amount.normalizedCrore)).toEqual([
      -0.4875, -0.4875,
    ]);
    expect(
      facts.some(
        (f) => f.amount.raw === "0.00" && f.amount.normalizedCrore === 0,
      ),
    ).toBe(true);
    expect(facts.some((f) => f.amount.value === 999)).toBe(false);
  });

  it("withholds the entire contradictory same-period fact while leaving an independent row auditable", () => {
    const report = parse(CONFLICTING_FACTS);
    expect(report.status).toBe("review");
    expect(report.warnings.map((w) => w.code)).toContain("conflicting-fact");
    expect(
      report.facts.some((fact) => fact.metric === "revenue-from-operations"),
    ).toBe(false);
    expect(factOracleFields(report)).toEqual([
      {
        basis: "Standalone",
        metric: "profit-before-tax",
        end: "2026-09-30",
        months: 3,
        value: 0.1,
        normalized: 0.1,
        unit: "INR crore",
      },
    ]);
    expect(report.facts[0].locator.tableIndex).toBe(2);
  });

  it("chooses a stable single citation for truly duplicate headings with equal same-scope values", () => {
    const first = parse(DUPLICATE_PERIOD_HEADER);
    expect(first.facts).toHaveLength(1);
    expect(first.facts[0]).toMatchObject({
      amount: { value: 19 },
      locator: { tableIndex: 1, rowIndex: 2, columnIndex: 2 },
    });
    expect(first.warnings.map((w) => w.code)).not.toContain("conflicting-fact");
    expect(JSON.stringify(parse(DUPLICATE_PERIOD_HEADER))).toBe(
      JSON.stringify(first),
    );

    const conflicting = parse(
      document(
        obviousTable(
          "Standalone financial results (INR in crore)",
          ["Quarter ended 2026-09-30", "Quarter ended 2026-09-30"],
          [["Revenue from operations", "19.00", "19.01"]],
        ),
      ),
    );
    expect(conflicting.facts).toEqual([]);
    expect(conflicting.warnings.map((w) => w.code)).toContain(
      "conflicting-fact",
    );
  });

  it("does not mistake exactly equivalent lakh and crore representations for a contradiction", () => {
    const comparison = document(
      obviousTable(
        "Standalone results (INR in lakhs)",
        ["Year ended 2026-03-31"],
        [["Profit after tax", "1,234.50"]],
      ) +
        obviousTable(
          "Standalone results (INR in crore)",
          ["Year ended 2026-03-31"],
          [["Profit after tax", "12.3450"]],
        ),
    );
    const report = parse(comparison);
    expect(report.warnings.map((w) => w.code)).not.toContain(
      "conflicting-fact",
    );
    expect(report.facts).toHaveLength(1);
    expect(report.facts[0]).toMatchObject({
      amount: {
        raw: "1,234.50",
        value: 1234.5,
        normalizedCrore: 12.345,
        unit: "INR lakh",
      },
      period: { end: "2026-03-31", durationMonths: 12 },
      locator: { tableIndex: 1 },
    });
  });

  it("does not round distinct disclosed decimals into a false duplicate", () => {
    const report = parse(
      document(
        obviousTable(
          "Standalone financial results (INR in crore)",
          ["Quarter ended 2026-09-30", "Quarter ended 2026-09-30"],
          [
            [
              "Revenue from operations",
              "820000000000.0002",
              "820000000000.0003",
            ],
          ],
        ),
      ),
    );
    expect(report.status).toBe("review");
    expect(report.facts).toEqual([]);
    expect(
      report.warnings.some(
        (w) =>
          w.code === "conflicting-fact" || w.code === "unsupported-cell-value",
      ),
    ).toBe(true);
  });

  it("never associates a heading from a separate earlier section with a filing table's basis", () => {
    const periods = ["Quarter ended 2026-09-30"];
    const report = parse(
      document(
        "<section><h2>Standalone results</h2>" +
          ONE_VALID_TABLE +
          "</section>" +
          "<section>" +
          obviousTable(
            "Consolidated financial results (INR in crore)",
            periods,
            [["Revenue from operations", "32.50"]],
          ) +
          "</section>" +
          "<section>" +
          obviousTable("Financial results (INR in crore)", periods, [
            ["Profit after tax", "17.50"],
          ]) +
          "</section>",
      ),
    );
    expect(report.facts.map((f) => [f.locator.tableIndex, f.basis])).toEqual([
      [1, "Standalone"],
      [2, "Consolidated"],
      [3, null],
    ]);
    expect(report.status).toBe("review");
    expect(report.warnings.map((w) => w.code)).toContain("missing-table-basis");
  });

  it("uses a basis heading scoped to the actual unlabeled table", () => {
    const report = parse(
      document(
        "<section><h2>Standalone financial results</h2>" +
          obviousTable(
            "Results (INR in crore)",
            ["Quarter ended 2026-09-30"],
            [["Revenue from operations", "3.75"]],
          ) +
          "</section>",
      ),
    );
    expect(report.status).toBe("parsed");
    expect(report.facts[0]).toMatchObject({
      basis: "Standalone",
      amount: { value: 3.75 },
    });
  });

  it("does not infer reporting periods from a missing duration, impossible date, or incomplete header", () => {
    const report = parse(UNCLEAR_PERIODS);
    expect(report.status).toBe("review");
    expect(report.warnings.length).toBeGreaterThan(0);
    expect(report.facts).toHaveLength(1);
    expect(report.facts[0]).toMatchObject({
      metric: "profit-before-tax",
      period: { end: "2026-09-30", durationMonths: 3 },
      amount: { value: 15.5 },
    });
  });

  it("does not silently treat a dash, unavailable value, or invalid grouping as a numeric fact", () => {
    const report = parse(UNCLEAR_NUMBERS);
    expect(report.facts).toHaveLength(3);
    expect(report.facts.every((f) => f.metric === "profit-before-tax")).toBe(
      true,
    );
    expect(
      report.facts.map((f) => f.amount.value).sort((a, b) => a - b),
    ).toEqual([-12.5, 0, 6]);
    expect(report.warnings.length).toBeGreaterThan(0);
  });

  it("does not invent an INR unit or a reporting basis", () => {
    const noSupportedUnit = parse(UNCLEAR_UNITS);
    expect(noSupportedUnit.status).toBe("review");
    expect(noSupportedUnit.facts).toEqual([]);
    expect(noSupportedUnit.warnings.length).toBeGreaterThan(0);
    const noBasis = parse(AMBIGUOUS_BASIS);
    expect(noBasis.facts).toHaveLength(1);
    expect(noBasis.facts[0]).toMatchObject({
      basis: null,
      amount: { unit: "INR crore", value: 17.33 },
    });
  });

  it("keeps exact, date-only, and unavailable publication times distinct from capture and period", () => {
    const taggedExact = parse(
      document(
        `<time itemprop="datePublished" datetime="${KNOWN_PUBLICATION}">Published on 10 November 2026</time>` +
          ONE_VALID_TABLE,
        "",
      ),
    );
    expect(taggedExact.source).toMatchObject({
      publishedOn: "2026-11-10",
      publishedAt: KNOWN_PUBLICATION,
      fetchedOn: CAPTURED_ON,
    });

    const dateOnly = parse(
      document(
        ONE_VALID_TABLE,
        '<meta property="article:published_time" content="2026-11-10">',
      ),
    );
    expect(dateOnly.source).toMatchObject({
      publishedOn: "2026-11-10",
      publishedAt: null,
      fetchedOn: CAPTURED_ON,
    });
    expect(dateOnly.warnings.map((w) => w.code)).not.toContain(
      "missing-publication-date",
    );

    const noPublication = parse(
      document(
        ONE_VALID_TABLE +
          '<time itemprop="dateModified" datetime="2026-11-11T09:05:00Z">Updated</time>',
        "",
      ),
    );
    expect(noPublication.status).toBe("review");
    expect(noPublication.source).toMatchObject({
      publishedOn: null,
      publishedAt: null,
      fetchedOn: CAPTURED_ON,
    });
    expect(noPublication.warnings.map((w) => w.code)).toContain(
      "missing-publication-date",
    );
    expect(noPublication.facts[0].period.end).toBe("2026-09-30");
  });

  it("preserves the issuer's explicit civil date and normalizes its instant across UTC midnight", () => {
    const report = parse(
      document(
        ONE_VALID_TABLE,
        '<meta property="article:published_time" content="2026-11-10T00:10:00+05:30">',
      ),
    );
    expect(report.source).toMatchObject({
      publishedOn: "2026-11-10",
      publishedAt: "2026-11-09T18:40:00.000Z",
      fetchedOn: CAPTURED_ON,
    });
    expect(report.status).toBe("parsed");
  });

  it("retains a shared exact instant even when equivalent UTC and local offsets expose different civil dates", () => {
    const report = parse(
      document(
        '<time itemprop="datePublished" datetime="2026-11-10T00:10:00+05:30">Published</time>' +
          ONE_VALID_TABLE,
        '<meta property="article:published_time" content="2026-11-09T18:40:00Z">',
      ),
    );
    expect(report.status).toBe("review");
    expect(report.source).toMatchObject({
      publishedOn: null,
      publishedAt: "2026-11-09T18:40:00.000Z",
    });
    expect(report.warnings.map((w) => w.code)).toContain(
      "ambiguous-publication-civil-date",
    );
  });

  it("does not call chronology proven when the recorded capture predates exact publication", () => {
    const report = parseCorporateHtml(
      {
        html: document(ONE_VALID_TABLE),
        sourceUrl: SOURCE_URL,
        kind: "financial-table",
        fetchedOn: "2026-11-09T09:20:00Z",
      },
      policy,
    );
    expect(report.status).toBe("review");
    expect(report.warnings.map((w) => w.code)).toContain(
      "fetch-before-publication",
    );
  });

  it("does not pick an instant from disagreeing publication evidence", () => {
    const report = parse(
      document(
        '<time itemprop="datePublished" datetime="2026-11-11T09:05:00Z">Published</time>' +
          ONE_VALID_TABLE,
      ),
    );
    expect(report.status).toBe("review");
    expect(report.source).toMatchObject({
      publishedOn: null,
      publishedAt: null,
      fetchedOn: CAPTURED_ON,
    });
    expect(report.warnings.some((w) => w.code.includes("publication"))).toBe(
      true,
    );
  });

  it("retains the complete negation of a press passage rather than classifying a sale or numeric fact", () => {
    const report = parse(RELEASE_PASSAGES, "press-release");
    expect(report.status).toBe("parsed");
    expect(report.source).toMatchObject({
      publishedAt: KNOWN_PUBLICATION,
      fetchedOn: CAPTURED_ON,
    });
    expect(report.facts).toEqual([]);
    expect(report.passages).toHaveLength(2);
    const quoted = JSON.stringify(report.passages);
    expect(quoted).toContain("did not result in a divestiture");
    expect(quoted).toContain(
      "does not currently intend to pursue a transaction",
    );
    expect(quoted).not.toContain('"eventId"');
    expect(quoted).not.toContain('"kind":"divestiture"');
    expect(quoted).not.toContain("dateModified");
  });
});
