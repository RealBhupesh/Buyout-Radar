import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validatePacketSource } from "../pipeline/sourcing/packet-provenance.ts";
import { validateFilingDisplayLocator } from "../pipeline/sourcing/typed-display-locator.ts";

describe("typed filing display coordinates", () => {
  it("preserves exact safe display text and distinguishes printed, PDF and unspecified pages", () => {
    const labels = [
      ["Page 24", "unspecified"],
      ["PDF page 24", "pdf"],
      ["Printed page 24", "printed"],
    ] as const;
    for (const [display, pageBasis] of labels)
      expect(validateFilingDisplayLocator(display)).toEqual({
        status: "ready",
        display,
        locator: {
          kind: "document-coordinate",
          pageBasis,
          page: 24,
          table: null,
          row: null,
          column: null,
        },
      });

    const display = "PDF page 24, table 2, row 10, column 3";
    expect(validateFilingDisplayLocator(display)).toEqual({
      status: "ready",
      display,
      locator: {
        kind: "document-coordinate",
        pageBasis: "pdf",
        page: 24,
        table: 2,
        row: 10,
        column: 3,
      },
    });
    expect(validateFilingDisplayLocator("page 24 row 10")).toMatchObject({
      status: "ready",
      locator: { page: 24, table: null, row: 10, column: null },
    });
    expect(validateFilingDisplayLocator("page 9999")).toMatchObject({
      status: "ready",
      locator: { page: 9999 },
    });
  });

  it("retains the exact parser-generated paragraph and logical table cell coordinates", () => {
    for (const container of ["article", "main"] as const) {
      const display = `${container} paragraph 3`;
      expect(validateFilingDisplayLocator(display)).toEqual({
        status: "ready",
        display,
        locator: { kind: "html-paragraph", container, paragraph: 3 },
      });
    }
    const display = "table 5 row 16 column 2";
    expect(validateFilingDisplayLocator(display)).toEqual({
      status: "ready",
      display,
      locator: { kind: "html-table-cell", table: 5, row: 16, column: 2 },
    });
  });

  it("keeps non-coordinates in review without returning any raw label", () => {
    for (const input of [
      "Annual report notes, page 24",
      "Page 24, overview notes",
      "Page 24, table 2, column 3",
      "Printed page F-24",
      "Page 0",
      "Page 0024",
      "Page 10000",
      "Page 24\n",
      "Table 1 row 2",
      "Article section 2",
      "https://exchange.example.invalid/reports/fy2026.pdf?view=print",
      "fy2026.pdf#page=24",
      "source document from reviews@example.invalid",
      "Detailed review " + "note ".repeat(25),
      null,
      { kind: "document-coordinate", page: 24 },
    ])
      expect(validateFilingDisplayLocator(input)).toEqual({
        status: "review-required",
        issue: "unsupported-filing-locator",
      });
  });

  it("does not turn reviewed provenance into a display coordinate or rewrite its source hash", () => {
    const excerpt = "Fictional archive notice for the reviewed period.";
    const sha256 = createHash("sha256").update(excerpt).digest("hex");
    const url = "https://exchange.example.invalid/reports/fy2026.pdf#page=24";
    const qualified = validatePacketSource(
      {
        sourceId: "fixture-filing",
        kind: "primary",
        title: "Fixture filing",
        url,
        excerpt,
        sha256,
        publishedOn: "2027-02-16T09:00:00.000Z",
      },
      { mode: "filing", allowedHosts: ["exchange.example.invalid"] },
    );
    expect(qualified).toMatchObject({
      ok: true,
      source: { url, sha256, excerpt },
    });
    expect(validateFilingDisplayLocator(url)).toEqual({
      status: "review-required",
      issue: "unsupported-filing-locator",
    });
    expect(validateFilingDisplayLocator("PDF page 24")).toEqual({
      status: "ready",
      display: "PDF page 24",
      locator: {
        kind: "document-coordinate",
        pageBasis: "pdf",
        page: 24,
        table: null,
        row: null,
        column: null,
      },
    });
    expect(qualified).toMatchObject({
      ok: true,
      source: { url, sha256, excerpt },
    });
  });
});
