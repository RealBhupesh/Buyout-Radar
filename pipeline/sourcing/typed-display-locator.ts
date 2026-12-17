/** Public coordinates only. This type carries no source URL, title, excerpt or hash. */
export type TypedDisplayLocator =
  | {
      kind: "document-coordinate";
      pageBasis: "unspecified" | "pdf" | "printed";
      page: number;
      table: number | null;
      row: number | null;
      column: number | null;
    }
  | { kind: "html-table-cell"; table: number; row: number; column: number }
  | {
      kind: "html-paragraph";
      container: "article" | "main";
      paragraph: number;
    };

export type FilingDisplayLocatorResult =
  | { status: "ready"; display: string; locator: TypedDisplayLocator }
  | { status: "review-required"; issue: "unsupported-filing-locator" };

const maxDisplayLength = 96;
const positiveOrdinal = "([1-9][0-9]{0,3})";
const documentCoordinate = new RegExp(
  `^(?:(PDF|printed) )?page ${positiveOrdinal}` +
    `(?:,? table ${positiveOrdinal})?` +
    `(?:,? row ${positiveOrdinal})?` +
    `(?:,? column ${positiveOrdinal})?$`,
  "i",
);
const htmlTableCell = new RegExp(
  `^table ${positiveOrdinal} row ${positiveOrdinal} column ${positiveOrdinal}$`,
  "i",
);
const htmlParagraph = new RegExp(
  `^(article|main) paragraph ${positiveOrdinal}$`,
  "i",
);

/**
 * Qualify an exact string as a filing display coordinate. This is a positive
 * structural allowlist, not a secret detector or an authenticity check. The
 * original evidence hash, URL and dates remain in their existing provenance
 * fields. Never fall back to a raw locator when this requires review.
 */
export function validateFilingDisplayLocator(
  value: unknown,
): FilingDisplayLocatorResult {
  const held = (): FilingDisplayLocatorResult => ({
    status: "review-required",
    issue: "unsupported-filing-locator",
  });
  if (
    typeof value !== "string" ||
    value.length > maxDisplayLength ||
    value !== value.trim() ||
    /[^\x20-\x7e]/.test(value)
  )
    return held();

  const doc = documentCoordinate.exec(value);
  if (doc) {
    const [, basis, page, table, row, column] = doc;
    if (column && !row) return held();
    return {
      status: "ready",
      display: value,
      locator: {
        kind: "document-coordinate",
        pageBasis:
          basis?.toLowerCase() === "pdf"
            ? "pdf"
            : basis?.toLowerCase() === "printed"
              ? "printed"
              : "unspecified",
        page: Number(page),
        table: table ? Number(table) : null,
        row: row ? Number(row) : null,
        column: column ? Number(column) : null,
      },
    };
  }
  const cell = htmlTableCell.exec(value);
  if (cell) {
    const [, table, row, column] = cell;
    return {
      status: "ready",
      display: value,
      locator: {
        kind: "html-table-cell",
        table: Number(table),
        row: Number(row),
        column: Number(column),
      },
    };
  }
  const paragraph = htmlParagraph.exec(value);
  if (paragraph) {
    const [, container, number] = paragraph;
    return {
      status: "ready",
      display: value,
      locator: {
        kind: "html-paragraph",
        container: container.toLowerCase() === "article" ? "article" : "main",
        paragraph: Number(number),
      },
    };
  }
  return held();
}
