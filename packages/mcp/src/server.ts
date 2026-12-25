/**
 * Buyout Radar MCP server. Every tool is read-only and deterministic: the
 * client does the reasoning, the server computes from cited filings.
 */
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import {
  ASSUMPTION_KEYS,
  UNITS,
  getCompany,
  listCompanies,
  listPrecedents,
  modelLbo,
  runFunnel,
  universeReport,
} from "./queries";

const INSTRUCTIONS = `Buyout Radar screens Indian listed small and mid caps as take-private (LBO) candidates, using only figures entered from issuer annual reports and checked against their cited pages.

Start with radar_list_companies or radar_screen_funnel, then radar_get_company for one company's evidence, and radar_model_lbo to test assumptions. radar_list_precedents gives sourced Indian control deals; radar_universe_report says what was collected, published and held, and why.

${UNITS} A null or "n/a" means the value is unknown or no funded deal exists; never fill it with an estimate. When you state a figure to a user, cite the document and page that radar_get_company returns.`;

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const format = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe(
    "'markdown' for readable text, 'json' for complete structured data",
  );

const companyId = z
  .string()
  .min(1)
  .max(80)
  .describe(
    "Company id or NSE ticker, e.g. 'univ-mayur-uniquoters' or 'MAYURUNIQ'. radar_list_companies lists both.",
  );

const sectorFilter = z
  .enum(["Auto components", "Industrials"])
  .optional()
  .describe("Only this sector. Omit for all.");

function respond(
  responseFormat: "markdown" | "json",
  result: { markdown: string; data: Record<string, unknown> },
) {
  return responseFormat === "json"
    ? {
        content: [
          { type: "text" as const, text: JSON.stringify(result.data, null, 2) },
        ],
        structuredContent: result.data,
      }
    : { content: [{ type: "text" as const, text: result.markdown }] };
}

const ASSUMPTION_HELP: Record<string, string> = {
  entryMultiple: "Entry EV / normalized EBITDA, e.g. 9",
  exitMultiple: "Exit EV / EBITDA in the final year",
  leverage: "Acquisition debt / entry EBITDA, e.g. 3.5",
  interestRate: "Annual interest on acquisition debt, e.g. 0.11",
  taxRate: "Cash tax rate, e.g. 0.25",
  cashSweep: "Share of excess cash used to repay debt, 0 to 1",
  holdYears: "Holding period in whole years",
  feesRate: "Transaction fees as a share of entry EV",
  hurdleRate: "Target IRR, e.g. 0.2",
  growthRate: "Annual revenue growth, e.g. 0.08",
  marginExpansion: "Annual EBITDA margin change, e.g. 0.005",
  capexRate: "Capex / revenue",
  depreciationRate: "Depreciation / revenue",
  workingCapitalRate: "Working capital / incremental revenue",
  amortizationRate: "Mandatory debt repayment per year / initial debt",
  coverageFloor: "Minimum interest coverage the debt must keep",
};

const assumptionOverrides = z
  .strictObject(
    Object.fromEntries(
      ASSUMPTION_KEYS.map((k) => [
        k,
        z
          .number()
          .finite()
          .optional()
          .describe(ASSUMPTION_HELP[k] ?? k),
      ]),
    ),
  )
  .default({})
  .describe(
    "Assumptions to change from the company's base case; omitted keys keep their base value. The whole set is validated together.",
  );

export function createServer(): McpServer {
  const server = new McpServer(
    { name: "buyout-radar-mcp-server", version: "1.0.0" },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    "radar_list_companies",
    {
      title: "List universe companies",
      description: `List every published company in the sourced universe with market value, latest revenue, normalized EBITDA, base-case IRR, screening fit (0–100), verdict and the funnel stage it leaves at.

Use first to get company ids. Examples: "Which companies are in the universe?", "Show the industrials".`,
      inputSchema: z.strictObject({
        sector: sectorFilter,
        response_format: format,
      }),
      annotations: READ_ONLY,
    },
    async ({ sector, response_format }) =>
      respond(response_format, listCompanies(sector)),
  );

  server.registerTool(
    "radar_get_company",
    {
      title: "Get company evidence and base case",
      description: `One company in full: description, ownership and pledge, five years of reported financials, accounting adjustments, open issues, the base take-private model (entry, funding, IRR, MOIC, value bridge), the highest price that still earns the hurdle IRR, and every source document with the field, year and page each figure was taken from.

Use when the user asks about a specific company or wants figures with citations. Example: "Why is Mayur Uniquoters shortlisted?"`,
      inputSchema: z.strictObject({
        company: companyId,
        response_format: format,
      }),
      annotations: READ_ONLY,
    },
    async ({ company, response_format }) =>
      respond(response_format, getCompany(company)),
  );

  server.registerTool(
    "radar_screen_funnel",
    {
      title: "Run the sourcing funnel",
      description: `Screen the universe through six tests in order — data complete, size, quality, debt, price, control — and report where each company leaves and why. Override any threshold to see how the shortlist changes; omitted thresholds keep the defaults (₹1,000–20,000 Cr, fit ≥ 60, net debt ≤ 2× EBITDA, hurdle price ≤ 10% below market, promoters ≥ 40%).

Example: "What gets through if I accept a 25% discount to market?" -> max_discount_to_market=0.25`,
      inputSchema: z.strictObject({
        min_market_cap: z.number().min(0).optional().describe("₹ Cr"),
        max_market_cap: z.number().min(0).optional().describe("₹ Cr"),
        min_fit_score: z.number().min(0).max(100).optional(),
        max_net_debt_to_ebitda: z.number().min(0).max(20).optional(),
        max_discount_to_market: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .describe("How far below market the hurdle price may sit; 0.1 = 10%"),
        min_promoter_pct: z
          .number()
          .min(0)
          .max(100)
          .optional()
          .describe("Percent of shares the promoter group must hold"),
        response_format: format,
      }),
      annotations: READ_ONLY,
    },
    async ({ response_format, ...t }) => {
      const overrides = Object.fromEntries(
        Object.entries({
          minMarketCap: t.min_market_cap,
          maxMarketCap: t.max_market_cap,
          minFitScore: t.min_fit_score,
          maxNetDebtToEbitda: t.max_net_debt_to_ebitda,
          maxDiscountToMarket: t.max_discount_to_market,
          minPromoterPct: t.min_promoter_pct,
        }).filter(([, v]) => v !== undefined),
      );
      return respond(response_format, runFunnel(overrides));
    },
  );

  server.registerTool(
    "radar_model_lbo",
    {
      title: "Model a take-private LBO",
      description: `Run the LBO engine on one company's latest reported year with your assumption changes. Returns entry value and premium to market, funding, exit, IRR, MOIC, whether it meets the hurdle, the highest price that earns the hurdle, and a 5×5 IRR grid over entry and exit multiples. Set include_projections for the year-by-year cash flows.

Example: "What IRR does Shivalik make at 8× entry, 10% growth?" -> assumptions={entryMultiple: 8, growthRate: 0.1}. Companies with open data issues cannot be modelled.`,
      inputSchema: z.strictObject({
        company: companyId,
        assumptions: assumptionOverrides,
        include_projections: z.boolean().default(false),
        response_format: format,
      }),
      annotations: READ_ONLY,
    },
    async ({ company, assumptions, include_projections, response_format }) => {
      const overrides = Object.fromEntries(
        Object.entries(assumptions).filter(([, v]) => v !== undefined),
      );
      return respond(
        response_format,
        modelLbo(company, overrides, include_projections),
      );
    },
  );

  server.registerTool(
    "radar_list_precedents",
    {
      title: "List precedent control deals",
      description: `Indian control transactions in industrials and auto components (2018–2025): target, acquirer, date, stake, price per share, equity value, EV/EBITDA and open offer, each with its primary source link. Values the source does not state are null; none is estimated.

Use to anchor a price or premium discussion. Example: "What have acquirers paid for auto-component companies?"`,
      inputSchema: z.strictObject({
        sector: sectorFilter,
        response_format: format,
      }),
      annotations: READ_ONLY,
    },
    async ({ sector, response_format }) =>
      respond(response_format, listPrecedents(sector)),
  );

  server.registerTool(
    "radar_universe_report",
    {
      title: "Universe build report",
      description: `How the universe was built: date, verification method, companies attempted, published, held and failed, with the reason each was held, and how many cited figures each published company has.

Use when asked about coverage, data quality, or why a company is missing.`,
      inputSchema: z.strictObject({ response_format: format }),
      annotations: READ_ONLY,
    },
    async ({ response_format }) => respond(response_format, universeReport()),
  );

  return server;
}
