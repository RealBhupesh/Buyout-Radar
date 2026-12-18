import { McpServer } from "@modelcontextprotocol/server";
import {
  serveStdio,
  StdioServerTransport,
} from "@modelcontextprotocol/server/stdio";
import { z } from "zod/v4";
import pilot from "../../apps/web/data/pilot.json" with { type: "json" };
import demo from "../../docs/examples/demo-manifest.json" with { type: "json" };
import { runResearchWorkflow } from "../../pipeline/research/workflow.ts";
import { registerSourcingTool } from "./sourcing.mjs";

const dataset = z.enum(["demo", "public-filing"]);
const companyId = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const year = z.number().int().min(2022).max(2026);
const metric = z.enum(["revenue", "pat"]);
const text = (max) => z.string().min(1).max(max);
const bounds = { min: 1, max: 10 };
const limit = z.number().int().min(bounds.min).max(bounds.max).optional();
const notice = {
  demo: "Fictional example. This simulated reference is not a public filing or a recommendation.",
  "public-filing":
    "Bundled historical filing excerpt. Independent review pending; no live prices, transaction approval or investment recommendation.",
};
const companyCard = z.strictObject({
  companyId,
  dataset,
  name: text(100),
  ticker: text(24),
  years: z.array(year).max(5),
});
const source = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("demo"),
    documentId: text(80),
    title: text(140),
    referencePage: z.number().int().positive(),
    locator: text(160),
  }),
  z.strictObject({
    kind: z.literal("public-filing"),
    documentId: text(80),
    title: text(140),
    url: z.url().max(500),
    pdfPage: z.number().int().positive(),
    printedPage: text(24),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    checkedAt: z.iso.date(),
  }),
]);
const evidence = z.strictObject({
  status: z.literal("found"),
  companyId,
  dataset,
  year,
  metric,
  value: z.number(),
  unit: z.enum(["INR crore", "INR lakh"]),
  basis: z.enum(["Fictional", "Standalone"]),
  source,
  notice: text(250),
});
const missing = z.strictObject({
  status: z.literal("not_found"),
  notice: z.literal("No matching bundled observation. Do not infer a value."),
});

const filingHosts = new Set([
  "www.shanthigears.com",
  "www.raclgeartech.com",
  "www.mayuruniquoters.com",
]);

function result(schema, data) {
  const output = schema.parse(data);
  return {
    structuredContent: output,
    content: [{ type: "text", text: JSON.stringify(output) }],
  };
}

const cards = [
  {
    companyId: demo.company.id,
    dataset: "demo",
    name: demo.company.name,
    ticker: demo.company.ticker,
    years: demo.company.financials.map(({ year }) => year),
  },
  ...pilot.companies.map((entry) => ({
    companyId: entry.id,
    dataset: "public-filing",
    name: entry.name,
    ticker: entry.ticker,
    years: entry.history.map(({ year }) => year),
  })),
].map((card) => companyCard.parse(card));

function observation(input) {
  if (input.dataset === "demo") {
    if (demo.company.dataKind !== "demo" || demo.company.id !== input.companyId)
      return null;
    const record = demo.company.financials.find(
      (entry) => entry.year === input.year,
    );
    const ref = demo.company.sources.find(
      (entry) =>
        entry.year === input.year &&
        entry.field === input.metric &&
        entry.kind === "demo",
    );
    if (!record || !ref) return null;
    return {
      value: record[input.metric],
      unit: "INR crore",
      basis: "Fictional",
      source: {
        kind: "demo",
        documentId: ref.filingId,
        title: ref.title,
        referencePage: ref.page,
        locator: "docs/examples/demo-manifest.json",
      },
    };
  }

  const entry = pilot.companies.find(
    (candidate) => candidate.id === input.companyId,
  );
  if (
    !entry ||
    entry.basis !== "Standalone" ||
    entry.reviewStatus !== "independent-review-pending" ||
    entry.lboReady
  ) {
    return null;
  }
  const record = entry.history.find((item) => item.year === input.year);
  const doc =
    record && pilot.documents.find((item) => item.id === record.sourceId);
  if (!doc) return null;
  const url = URL.parse(doc.url);
  if (
    !url ||
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    !filingHosts.has(url.hostname)
  )
    return null;
  const { id, title, pdfPage, printedPage, sha256, checkedAt } = doc;
  return {
    value: input.metric === "revenue" ? record.rawRevenue : record.rawPat,
    unit: doc.units,
    basis: "Standalone",
    source: {
      kind: "public-filing",
      documentId: id,
      title,
      url: url.href,
      pdfPage,
      printedPage,
      sha256,
      checkedAt,
    },
  };
}

const discovery = z.strictObject({
  dataset,
  companies: z.array(companyCard).max(bounds.max),
  notice: text(250),
});
const response = z.discriminatedUnion("status", [evidence, missing]);
const briefInput = z.strictObject({
  companyId: z.enum(["fixture-foundry", "fixture-disagreement"]),
  years: z
    .array(year)
    .min(1)
    .max(2)
    .refine((items) => new Set(items).size === items.length),
  metrics: z
    .array(metric)
    .min(1)
    .max(2)
    .refine((items) => new Set(items).size === items.length),
});
const syntheticCitation = z.strictObject({
  sourceId: text(100),
  kind: z.literal("synthetic"),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  pdfPage: z.number().int().positive(),
  printedPage: text(50),
  url: z.null(),
  header: text(80),
  row: text(140),
});
const briefOutput = z.strictObject({
  mode: z.literal("synthetic"),
  status: z.enum(["answered", "partial", "abstained", "review"]),
  claims: z
    .array(
      z.strictObject({
        year,
        metric,
        status: z.enum(["verified", "abstained", "review"]),
        reason: text(100),
        amount: z
          .strictObject({
            raw: z.number(),
            unit: z.enum(["INR lakh", "INR crore"]),
            crore: z.number(),
          })
          .optional(),
        citation: syntheticCitation.optional(),
      }),
    )
    .max(4),
  trace: z
    .array(
      z.strictObject({
        stage: z.enum(["plan", "discover", "inspect", "route"]),
        outcome: text(100),
        count: z.number().int().min(0).max(4).optional(),
      }),
    )
    .max(4),
  boundary: text(250),
});
const annotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

function createServer() {
  const server = new McpServer({ name: "buyout-radar", version: "1.0.0" });
  server.registerTool(
    "list_companies",
    {
      description:
        "List IDs and years from exactly one local dataset. Demo and public filing data are distinct.",
      inputSchema: z.strictObject({ dataset, limit }),
      outputSchema: discovery,
      annotations,
    },
    async (input) =>
      result(discovery, {
        dataset: input.dataset,
        companies: cards
          .filter((card) => card.dataset === input.dataset)
          .slice(0, input.limit ?? bounds.max),
        notice: notice[input.dataset],
      }),
  );
  server.registerTool(
    "get_source",
    {
      description:
        "Return one bundled historical revenue or profit-after-tax observation and its provenance. Never fetch the filing.",
      inputSchema: z.strictObject({ dataset, companyId, year, metric }),
      outputSchema: response,
      annotations,
    },
    async (input) => {
      const found = observation(input);
      return found
        ? result(response, {
            status: "found",
            ...input,
            ...found,
            notice: notice[input.dataset],
          })
        : result(response, {
            status: "not_found",
            notice: "No matching bundled observation. Do not infer a value.",
          });
    },
  );
  server.registerTool(
    "run_research_brief",
    {
      description:
        "Trace exact FY revenue/PAT cells from one fictional example. Withhold unproven or conflicting amounts. No public PDF parsing or provider calls.",
      inputSchema: briefInput,
      outputSchema: briefOutput,
      annotations,
    },
    async (input) =>
      result(
        briefOutput,
        await runResearchWorkflow({
          ...input,
          mode: "synthetic",
          basis: "Standalone",
        }),
      ),
  );
  registerSourcingTool(server);
  return server;
}

// stdin/stdout only; no HTTP listener, filesystem arguments, runtime provider,
// environment lookups, write operations or logs on the protocol stream.
serveStdio(createServer, {
  transport: new StdioServerTransport(process.stdin, process.stdout, {
    maxBufferSize: 64 * 1024,
  }),
});
