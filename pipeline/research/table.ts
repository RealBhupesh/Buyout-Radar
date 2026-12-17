/**
 * Strict adapter for the reviewed highlights-table shape. A page-wide amount
 * match is insufficient: select an exact metric row and fiscal-year column.
 * Unsupported layouts are a review item, not an invitation to guess.
 */
const rows = {
  revenue: "Revenue (Excluding excise duty)",
  pat: "Profit after Tax (PAT)",
} as const;

export type ResearchMetric = keyof typeof rows;
export type OriginalUnit = "INR crore" | "INR lakh";

export interface FilingCell {
  amount: number;
  unit: OriginalUnit;
  header: string;
  row: string;
}

const integer =
  /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/;
function parseAmount(token: string): number | null {
  const negative = token.startsWith("-") || /^\(.+\)$/.test(token);
  const digits = token.startsWith("-")
    ? token.slice(1)
    : /^\(.+\)$/.test(token)
      ? token.slice(1, -1)
      : token;
  if (digits.length > 22 || !integer.test(digits)) return null;
  const amount = Number(digits.replaceAll(",", ""));
  return Number.isSafeInteger(Math.round(amount * 100))
    ? negative
      ? -amount
      : amount
    : null;
}

function cellYear(column: string): number | null {
  const label = /^(\d{4})[-–](\d{2})$/.exec(column);
  const end = label ? Number(label[1]) + 1 : 0;
  return label && end >= 1900 && end <= 2100 && end % 100 === Number(label[2])
    ? end
    : null;
}

export function readFilingCell(
  text: string,
  year: number,
  metric: ResearchMetric,
): FilingCell | null {
  if (text.length > 100_000) return null;
  // Do not strip or merge columns. The pinned PDF parser supplies tabs.
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  if (
    lines.filter((line) => line === "10 YEAR FINANCIAL HIGHLIGHTS").length !== 1
  )
    return null;
  const heading = lines.indexOf("10 YEAR FINANCIAL HIGHLIGHTS");
  const headerRows = lines
    .map((line, index) => ({
      cells: line.split("\t").map((value) => value.trim()),
      index,
    }))
    .filter(({ cells }) => cells[0] === "Particulars");
  if (headerRows.length !== 1) return null;
  const { cells, index } = headerRows[0];
  if (index <= heading) return null;
  const years = cells.slice(1).map(cellYear);
  if (
    years.length < 2 ||
    years.length > 10 ||
    years.some((value) => value === null) ||
    new Set(years).size !== years.length
  )
    return null;
  const column = years.indexOf(year);
  if (column < 0) return null;

  const units = lines
    .slice(heading + 1, index)
    .flatMap((line): OriginalUnit[] => {
      if (/^\(₹ Crores?\)$/i.test(line)) return ["INR crore"];
      if (/^\(₹ Lakhs?\)$/i.test(line)) return ["INR lakh"];
      return [];
    });
  if (units.length !== 1) return null;
  const body = lines.slice(index + 1);
  const start = body.indexOf("OPERATING RESULTS");
  const end = body.indexOf("SOURCES AND APPLICATION");
  if (start < 0 || end <= start) return null;
  const section = body.slice(start + 1, end);
  const found = section
    .map((line) => line.split("\t").map((value) => value.trim()))
    .filter((parts) => parts[0] === rows[metric]);
  if (found.length !== 1 || found[0].length !== cells.length) return null;

  const amount = parseAmount(found[0][column + 1]);
  if (amount === null || (metric === "revenue" && amount <= 0)) return null;
  return {
    amount,
    unit: units[0],
    header: cells[column + 1],
    row: rows[metric],
  };
}
