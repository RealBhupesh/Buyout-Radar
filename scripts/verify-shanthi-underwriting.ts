import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  REPORTED_FIELDS,
  SHANTHI,
  underwritingIssues,
} from "../apps/web/lib/shanthi-underwriting";
import { readPdfPages } from "../pipeline/ai/pages";
import { fetchFiling } from "../pipeline/ingest/fetch";

const output = "pipeline/output/pilot";
const download = process.argv.includes("--download");
await mkdir(output, { recursive: true });

async function checkedFile(filename: string, url: string, sha256: string) {
  const path = `${output}/${filename}`;
  const bytes = download
    ? (await fetchFiling(url, ["www.shanthigears.com"])).bytes
    : await readFile(path);
  if (createHash("sha256").update(bytes).digest("hex") !== sha256)
    throw new Error(`${filename} fingerprint differs from the reviewed source`);
  if (download) await writeFile(path, bytes);
  return { path, bytes };
}

function checkTokens(
  text: string,
  values: readonly number[],
  location: string,
) {
  const compact = text.replaceAll(",", "");
  const tokens = new Set(
    Array.from(compact.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d.])/g), (match) =>
      Number(match[0]),
    ),
  );
  for (const value of values)
    if (!tokens.has(Math.abs(value)))
      throw new Error(`${location} does not contain ${value}`);
}

type PageCheck = {
  page: number;
  values: readonly number[];
  location: string;
};

async function textByPdfPage(bytes: Uint8Array, pages: readonly number[]) {
  return new Map(
    (await readPdfPages(bytes, [...new Set(pages)])).map(({ page, text }) => [
      page,
      text,
    ]),
  );
}

let checked = 0;
for (const [key, doc] of Object.entries(SHANTHI.documents)) {
  const { bytes } = await checkedFile(
    `shanthi-20${key.slice(2)}.pdf`,
    doc.url,
    doc.sha256,
  );
  const checks: PageCheck[] = [];
  for (const year of SHANTHI.years.filter((y) => y.document === key)) {
    for (const section of [
      "balance",
      "income",
      "cashFlow",
      "shares",
    ] as const) {
      const page = doc.pages[section].pdf;
      checks.push({
        page,
        values: REPORTED_FIELDS[section].map((field) => year[field]),
        location: `FY${year.year} PDF page ${page}`,
      });
    }
  }
  if (key === "fy26") {
    const extra = SHANTHI.fy26;
    const { pages } = SHANTHI.documents.fy26;
    for (const [page, values] of [
      [pages.highlights.pdf, [extra.issuerEbitda]],
      [pages.investments.pdf, [extra.currentInvestments]],
      [pages.deposits.pdf, [extra.fixedDeposits, extra.restrictedDividendCash]],
      [pages.supplierFinance.pdf, [extra.supplierFinance]],
      [pages.labourCharge.pdf, [extra.labourCharge]],
      [pages.tax.pdf, [Number((extra.statutoryTaxRate * 100).toFixed(3))]],
    ] as const) {
      checks.push({ page, values, location: `FY2026 PDF page ${page}` });
    }
  }
  const texts = await textByPdfPage(
    bytes,
    checks.map(({ page }) => page),
  );
  for (const { page, values, location } of checks) {
    const text = texts.get(page);
    if (text === undefined)
      throw new Error(`${location} missing from the reviewed document`);
    checkTokens(text, values, location);
    checked += values.length;
  }
}

const { ownership, market } = SHANTHI;
const { bytes: ownershipBytes } = await checkedFile(
  "shanthi-ownership-20260331.pdf",
  ownership.url,
  ownership.sha256,
);
const ownershipPages = await textByPdfPage(ownershipBytes, [1, ownership.page]);
checkTokens(
  ownershipPages.get(ownership.page) ?? "",
  [ownership.promoterShares, ownership.holdingCompanyShares],
  "March shareholding PDF page 2",
);
if (
  ownership.pledgedShares !== 0 ||
  !/pledge[d]? or otherwise encumbered\?\s+No\b/i.test(
    ownershipPages.get(1) ?? "",
  )
)
  throw new Error(
    "Promoter pledge disclosure did not match the reviewed document",
  );

const { path } = await checkedFile(
  "shanthi-nse-20260330.zip",
  market.url,
  market.sha256,
);
const [heading, ...rows] = execFileSync("unzip", ["-p", path], {
  encoding: "utf8",
  maxBuffer: 8 * 1024 * 1024,
})
  .trim()
  .split(/\r?\n/);
const fields = heading.split(",");
const cell = (row: string[], key: string) => row[fields.indexOf(key)];
const exchangeRows = rows
  .map((row) => row.split(","))
  .filter(
    (row) =>
      cell(row, "TckrSymb") === market.symbol &&
      cell(row, "ISIN") === market.isin &&
      cell(row, "SctySrs") === market.series &&
      cell(row, "TradDt") === market.date,
  );
if (
  exchangeRows.length !== 1 ||
  Number(cell(exchangeRows[0], "ClsPric")) !== market.close
)
  throw new Error("NSE archive close did not match the reviewed equity row");

const issues = underwritingIssues();
if (issues.length) throw new Error(issues.join(". "));
console.log(
  `${checked} reported figure locations, dated ownership and NSE close checked against five pinned source files.`,
);
console.log(
  "Five years of balance sheet and cash roll-forwards reconcile. Source checks are separate from independent underwriting review.",
);
