import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import universe from "../apps/web/data/universe.json";
import precedents from "../apps/web/data/precedents.json";
import { createServer } from "../packages/mcp/src/server";

let client: Client;

beforeAll(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createServer().connect(serverSide);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientSide);
});
afterAll(() => client.close());

type Json = Record<string, any>;
const call = async (name: string, args: Json = {}) =>
  client.callTool({ name, arguments: args });
const json = async (name: string, args: Json = {}) => {
  const r = await call(name, { ...args, response_format: "json" });
  expect(r.isError).toBeFalsy();
  return r.structuredContent as Json;
};
const text = (r: Json) => (r.content as { text: string }[])[0].text;

describe("Buyout Radar MCP server", () => {
  it("advertises six read-only tools and usage instructions", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "radar_get_company",
      "radar_list_companies",
      "radar_list_precedents",
      "radar_model_lbo",
      "radar_screen_funnel",
      "radar_universe_report",
    ]);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
      expect(t.description!.length).toBeGreaterThan(80);
    }
    expect(client.getInstructions()).toMatch(/never fill it with an estimate/);
  });

  it("lists every published company", async () => {
    const data = await json("radar_list_companies");
    expect(data.companies).toHaveLength(universe.length);
    const industrials = await json("radar_list_companies", {
      sector: "Industrials",
    });
    expect(
      industrials.companies.every((c: Json) => c.sector === "Industrials"),
    ).toBe(true);
  });

  it("reproduces the web app's funnel: 9 screened, 1 shortlisted", async () => {
    const data = await json("radar_screen_funnel");
    expect(data.companies).toHaveLength(universe.length);
    expect(data.counts.shortlist).toBe(1);
    const shortlisted = data.companies.filter(
      (c: Json) => c.exit === "shortlist",
    );
    expect(shortlisted.map((c: Json) => c.id)).toEqual([
      "univ-mayur-uniquoters",
    ]);
    const counted = Object.values(data.counts as Record<string, number>);
    expect(counted.reduce((a, b) => a + b, 0)).toBe(universe.length);
  });

  it("applies funnel overrides and rejects an inverted size range", async () => {
    const loose = await json("radar_screen_funnel", { min_market_cap: 0 });
    expect(loose.criteria.minMarketCap).toBe(0);
    expect(loose.counts.size).toBe(0);
    const bad = await call("radar_screen_funnel", {
      min_market_cap: 5000,
      max_market_cap: 1000,
    });
    expect(bad.isError).toBe(true);
    expect(text(bad)).toMatch(/above the maximum/);
  });

  it("returns a company by ticker with page-level citations", async () => {
    const data = await json("radar_get_company", { company: "mayuruniq" });
    expect(data.company.id).toBe("univ-mayur-uniquoters");
    const company = universe.find((c) => c.id === data.company.id)!;
    expect(data.sourceCount).toBe(company.sources.length);
    const cites = data.sources.flatMap((d: Json) => d.cites);
    expect(cites).toHaveLength(company.sources.length);
    expect(cites).toContain("revenue FY2026 p.116");
    expect(data.baseModel.irr).toBeGreaterThan(0);
    const md = await call("radar_get_company", { company: "MAYURUNIQ" });
    expect(text(md)).toMatch(
      /## Sources \(\d+ cited figures in \d+ documents\)/,
    );
  });

  it("explains a held company instead of pretending it is unknown", async () => {
    const r = await call("radar_get_company", {
      company: "univ-igarashi-motors",
    });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/held from publication: ownership/);
    const unknown = await call("radar_get_company", { company: "TCS" });
    expect(text(unknown)).toMatch(/Valid ids: .*univ-gna-axles/);
  });

  it("models an LBO with overrides that change the answer", async () => {
    const base = await json("radar_model_lbo", { company: "MAYURUNIQ" });
    const cheaper = await json("radar_model_lbo", {
      company: "MAYURUNIQ",
      assumptions: { entryMultiple: base.assumptions.entryMultiple - 1 },
      include_projections: true,
    });
    expect(cheaper.result.irr).toBeGreaterThan(base.result.irr);
    expect(cheaper.changed.entryMultiple.to).toBe(
      base.assumptions.entryMultiple - 1,
    );
    expect(cheaper.projections).toHaveLength(base.assumptions.holdYears);
    expect(base.projections).toBeUndefined();
    expect(base.sensitivity.cells).toHaveLength(5);
  });

  it("rejects invalid or unknown assumptions", async () => {
    const unknown = await call("radar_model_lbo", {
      company: "MAYURUNIQ",
      assumptions: { magic: 1 },
    });
    expect(unknown.isError).toBe(true);
    const invalid = await call("radar_model_lbo", {
      company: "MAYURUNIQ",
      assumptions: { holdYears: -3 },
    });
    expect(invalid.isError).toBe(true);
  });

  it("lists precedents without inventing multiples", async () => {
    const data = await json("radar_list_precedents");
    expect(data.deals).toHaveLength(precedents.length);
    expect(data.summary.disclosed).toBe(
      precedents.filter((d) => d.evEbitda !== null).length,
    );
    for (const d of data.deals) expect(d.sourceUrl).toMatch(/^https:\/\//);
  });

  it("reports what was published and held", async () => {
    const data = await json("radar_universe_report");
    expect(data.published).toBe(universe.length);
    expect(data.held.map((h: Json) => h.id)).toContain("univ-igarashi-motors");
  });
});

describe("Buyout Radar MCP server over stdio", () => {
  it(
    "starts with node from any working directory and keeps stdout for the protocol",
    { timeout: 30_000 },
    async () => {
      const bin = fileURLToPath(
        new URL("../packages/mcp/bin.mjs", import.meta.url),
      );
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [bin],
        cwd: tmpdir(),
        stderr: "pipe",
      });
      const stdio = new Client({ name: "stdio-test", version: "1.0.0" });
      try {
        // A stray line on stdout would break the JSON-RPC handshake here.
        await stdio.connect(transport);
        expect(stdio.getServerVersion()?.name).toBe("buyout-radar-mcp-server");
        const r = await stdio.callTool({
          name: "radar_screen_funnel",
          arguments: {},
        });
        expect(text(r)).toMatch(/9 screened → 1 shortlisted/);
      } finally {
        await stdio.close();
      }
    },
  );
});
