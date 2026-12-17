/**
 * Invented saved HTML. No company names, real filings, network or financial judgments.
 * The oracle uses explicit observed financial cells rather than parser-selected labels.
 */
export const FICTIONAL_HOST = "issuer.example.invalid";
export const SOURCE_URL =
  "https://" + FICTIONAL_HOST + "/investors/financial-results.html";
export const KNOWN_PUBLICATION = "2026-11-10T10:15:00.000Z";
export const CAPTURED_ON = "2026-11-12T09:20:00.000Z";

const title = "Fictional Alloy Works – financial results";
export function document(
  content: string,
  head = `<meta property="article:published_time" content="${KNOWN_PUBLICATION}">`,
) {
  return `<!doctype html><html lang="en"><head><title>${title}</title>${head}</head>
    <body><main><h1>${title}</h1>${content}</main></body></html>`;
}

export function obviousTable(
  caption: string,
  periods: string[],
  rows: readonly [string, ...string[]][],
) {
  return `<table><caption>${caption}</caption><thead><tr>
    <th scope="col">Particulars</th>${periods
      .map((label) => `<th scope="col">${label}</th>`)
      .join("")}</tr></thead><tbody>${rows
      .map(
        ([label, ...values]) =>
          `<tr><th scope="row">${label}</th>${values
            .map((value) => `<td>${value}</td>`)
            .join("")}</tr>`,
      )
      .join("")}</tbody></table>`;
}

const STANDALONE_COMPLEX = `<section><h2>Standalone results</h2>
<table><caption>Standalone results (&#8377; in lakhs)</caption><thead>
<tr><th rowspan="2" scope="col">Particulars</th><th colspan="2" scope="colgroup">Quarter ended</th>
<th scope="col">Six months ended</th></tr>
<tr><th scope="col">30 September 2026</th><th scope="col">30.06.2026</th><th scope="col">30 September 2026</th></tr>
</thead><tbody>
<tr><th scope="row">Revenue from operations</th><td>1,250.00</td><td>1,250.00</td><td>2,500.00</td></tr>
<tr><th scope="row">Total income</th><td>1,250.00</td><td>1,300.00</td><td>2,550.00</td></tr>
<tr><th scope="row">Profit before tax</th><td>200.00</td><td>75.00</td><td>275.00</td></tr>
<tr><th scope="row">Profit after tax</th><td>(48.75)</td><td>0.00</td><td>(48.75)</td></tr>
<tr><th scope="row">Other comprehensive income</th><td>999</td><td>999</td><td>999</td></tr>
</tbody></table></section>`;
const CONSOLIDATED_FLAT = `<section><h2>Consolidated results</h2>${obviousTable(
  "Consolidated results (INR in crore)",
  [
    "Quarter ended 2026-09-30",
    "Nine months ended 2025-12-31",
    "Year ended 2026-03-31",
  ],
  [
    ["Revenue from operations", "1,250.00", "3,125.00", "4,250.00"],
    ["Total income", "1,250.00", "3,140.00", "4,270.00"],
    ["Profit after tax", "48.75", "120.00", "200.00"],
  ],
)}</section>`;

export const PERIOD_AND_SCALE_DOCUMENT = document(
  STANDALONE_COMPLEX + CONSOLIDATED_FLAT,
);
export const ORACLE_CELLS = [
  {
    basis: "Standalone",
    metric: "revenue-from-operations",
    end: "2026-09-30",
    months: 3,
    value: 1_250,
    normalized: 12.5,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "revenue-from-operations",
    end: "2026-06-30",
    months: 3,
    value: 1_250,
    normalized: 12.5,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "revenue-from-operations",
    end: "2026-09-30",
    months: 6,
    value: 2_500,
    normalized: 25,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "total-income",
    end: "2026-09-30",
    months: 3,
    value: 1_250,
    normalized: 12.5,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "total-income",
    end: "2026-06-30",
    months: 3,
    value: 1_300,
    normalized: 13,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "total-income",
    end: "2026-09-30",
    months: 6,
    value: 2_550,
    normalized: 25.5,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-before-tax",
    end: "2026-09-30",
    months: 3,
    value: 200,
    normalized: 2,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-before-tax",
    end: "2026-06-30",
    months: 3,
    value: 75,
    normalized: 0.75,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-before-tax",
    end: "2026-09-30",
    months: 6,
    value: 275,
    normalized: 2.75,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-after-tax",
    end: "2026-09-30",
    months: 3,
    value: -48.75,
    normalized: -0.4875,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-after-tax",
    end: "2026-06-30",
    months: 3,
    value: 0,
    normalized: 0,
    unit: "INR lakh",
  },
  {
    basis: "Standalone",
    metric: "profit-after-tax",
    end: "2026-09-30",
    months: 6,
    value: -48.75,
    normalized: -0.4875,
    unit: "INR lakh",
  },
  {
    basis: "Consolidated",
    metric: "revenue-from-operations",
    end: "2026-09-30",
    months: 3,
    value: 1_250,
    normalized: 1_250,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "revenue-from-operations",
    end: "2025-12-31",
    months: 9,
    value: 3_125,
    normalized: 3_125,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "revenue-from-operations",
    end: "2026-03-31",
    months: 12,
    value: 4_250,
    normalized: 4_250,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "total-income",
    end: "2026-09-30",
    months: 3,
    value: 1_250,
    normalized: 1_250,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "total-income",
    end: "2025-12-31",
    months: 9,
    value: 3_140,
    normalized: 3_140,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "total-income",
    end: "2026-03-31",
    months: 12,
    value: 4_270,
    normalized: 4_270,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "profit-after-tax",
    end: "2026-09-30",
    months: 3,
    value: 48.75,
    normalized: 48.75,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "profit-after-tax",
    end: "2025-12-31",
    months: 9,
    value: 120,
    normalized: 120,
    unit: "INR crore",
  },
  {
    basis: "Consolidated",
    metric: "profit-after-tax",
    end: "2026-03-31",
    months: 12,
    value: 200,
    normalized: 200,
    unit: "INR crore",
  },
] as const;

export const ONE_VALID_TABLE = obviousTable(
  "Standalone financial results (INR in lakhs)",
  ["Quarter ended 2026-09-30"],
  [["Revenue from operations", "250.00"]],
);

export const CONFLICTING_FACTS = document(
  ONE_VALID_TABLE +
    obviousTable(
      "Standalone financial results (INR in crore)",
      ["Quarter ended 2026-09-30"],
      [
        ["Revenue from operations", "2.75"],
        ["Profit before tax", "0.10"],
      ],
    ),
);

export const DUPLICATE_PERIOD_HEADER = document(
  obviousTable(
    "Standalone financial results (INR in crore)",
    ["Quarter ended 2026-09-30", "Quarter ended 2026-09-30"],
    [["Revenue from operations", "19.00", "19.00"]],
  ),
);

export const UNCLEAR_PERIODS = document(
  obviousTable(
    "Standalone financial results (INR in lakh)",
    [
      "Quarter ended 2026-09-30",
      "Quarter ended 31.02.2026",
      "Quarter ended",
      "30 June 2026",
    ],
    [["Profit before tax", "15.50", "993.11", "993.12", "993.13"]],
  ),
);

export const UNCLEAR_NUMBERS = document(
  obviousTable(
    "Standalone financial results (INR in lakh)",
    [
      "Quarter ended 2026-09-30",
      "Quarter ended 2026-06-30",
      "Quarter ended 2026-03-31",
    ],
    [
      ["Revenue from operations", "—", "not available", "1,2,34.00"],
      ["Profit before tax", "(12.50)", "0.00", "6.00"],
      ["Profit", "21111", "21112", "21113"],
    ],
  ),
);

export const UNCLEAR_UNITS = document(
  obviousTable(
    "Standalone financial results",
    ["Quarter ended 2026-09-30"],
    [["Revenue from operations", "675.00"]],
  ) +
    obviousTable(
      "Standalone financial results (USD in millions)",
      ["Quarter ended 2026-09-30"],
      [["Revenue from operations", "676.00"]],
    ),
);

export const AMBIGUOUS_BASIS = document(
  obviousTable(
    "Financial results (INR in crore)",
    ["Quarter ended 2026-09-30"],
    [["Revenue from operations", "17.33"]],
  ),
);

export const RELEASE_PASSAGES = document(`<article>
  <p>The earlier strategic review did not result in a divestiture.
   The board does not currently intend to pursue a transaction.</p>
  <p>These statements describe the fictional issuer only and do not confirm any sale.</p>
  <time itemprop="dateModified" datetime="2026-11-11T09:05:00Z">Updated</time>
</article>`);
