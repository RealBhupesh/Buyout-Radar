import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const entry = fileURLToPath(new URL("../server.mjs", import.meta.url));
const offline = fileURLToPath(new URL("./offline.mjs", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const envTag = "synthetic-test-should-not-be-logged";
const sample = {
  dataset: "demo",
  companyId: "demo-01",
  year: 2022,
  metric: "revenue",
};
const isolated = [
  "--permission",
  "--allow-fs-read=" + repoRoot,
  "--import",
  offline,
  entry,
];

test(
  "official MCP client connects to the CLI from a different working directory",
  { timeout: 20_000 },
  async () => {
    const client = new Client({ name: "buyout-tests", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: isolated,
      cwd: repoRoot,
      stderr: "pipe",
      // These are fictional sentinel values. No secret-bearing environment is needed.
      env: {
        DATA_MODE: "supabase",
        SUPABASE_SERVICE_ROLE_KEY: envTag,
        GROQ_API_KEY: envTag,
      },
    });
    let stderr = "";
    transport.stderr?.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((tool) => tool.name).sort(), [
        "get_source",
        "list_companies",
        "list_sourcing_signals",
        "run_research_brief",
      ]);
      for (const tool of tools) {
        assert.equal(tool.annotations.readOnlyHint, true);
        assert.equal(tool.annotations.openWorldHint, false);
        assert.equal(tool.inputSchema.additionalProperties, false);
        assert.ok(tool.outputSchema);
      }

      const call = async (name, args) => {
        const result = await client.callTool({ name, arguments: args });
        assert.notEqual(result.isError, true);
        assert.deepEqual(
          JSON.parse(result.content[0].text),
          result.structuredContent,
        );
        assert.ok(!result.content[0].text.includes(envTag));
        return result.structuredContent;
      };
      const synthetic = await call("list_companies", { dataset: "demo" });
      assert.deepEqual(
        synthetic.companies.map((row) => row.companyId),
        ["demo-01"],
      );
      assert.match(synthetic.notice, /fictional/i);

      const publicList = await call("list_companies", {
        dataset: "public-filing",
        limit: 2,
      });
      assert.equal(publicList.companies.length, 2);
      assert.ok(
        publicList.companies.every((row) => row.companyId.startsWith("pilot-")),
      );

      const fixture = await call("get_source", sample);
      assert.equal(fixture.status, "found");
      assert.equal(fixture.value, 720);
      assert.equal(fixture.source.kind, "demo");
      assert.equal(fixture.source.locator, "docs/examples/demo-manifest.json");
      assert.equal(Object.hasOwn(fixture.source, "url"), false);

      const filing = await call("get_source", {
        dataset: "public-filing",
        companyId: "pilot-shanthi-gears",
        year: 2026,
        metric: "pat",
      });
      assert.equal(filing.status, "found");
      assert.equal(filing.value, 76.66);
      assert.equal(filing.unit, "INR crore");
      assert.equal(filing.source.kind, "public-filing");
      assert.equal(filing.source.pdfPage, 24);
      assert.match(filing.source.sha256, /^[a-f0-9]{64}$/);
      assert.match(filing.notice, /independent review pending/i);

      for (const args of [
        { ...sample, companyId: "not-a-company" },
        { ...sample, companyId: "pilot-shanthi-gears" },
        { ...sample, dataset: "public-filing" },
      ]) {
        assert.deepEqual(await call("get_source", args), {
          status: "not_found",
          notice: "No matching bundled observation. Do not infer a value.",
        });
      }

      const briefInput = {
        companyId: "fixture-foundry",
        years: [2026],
        metrics: ["revenue"],
      };
      const brief = await call("run_research_brief", briefInput);
      assert.equal(brief.status, "answered");
      assert.equal(brief.mode, "synthetic");
      assert.equal(brief.claims[0].amount.raw, 12345.67);
      assert.equal(brief.claims[0].citation.header, "2025-26");
      assert.equal(brief.claims[0].citation.url, null);
      assert.deepEqual(
        brief.trace.map((entry) => entry.stage),
        ["plan", "discover", "inspect", "route"],
      );
      for (const [fixture, flags, code] of [
        ["fixture-foundry", [], 0],
        ["fixture-disagreement", ["--disagreement"], 3],
      ]) {
        let output;
        try {
          output = execFileSync(
            process.execPath,
            [
              "--import",
              "tsx",
              "pipeline/research-brief.ts",
              "--json",
              ...flags,
            ],
            { cwd: repoRoot, encoding: "utf8", timeout: 8000 },
          );
          assert.equal(code, 0);
        } catch (error) {
          assert.equal(error.status, code);
          output = error.stdout;
        }
        assert.deepEqual(
          await call("run_research_brief", {
            companyId: fixture,
            years: [2025, 2026],
            metrics: ["revenue", "pat"],
          }),
          JSON.parse(output),
        );
      }
      const review = await call("run_research_brief", {
        ...briefInput,
        companyId: "fixture-disagreement",
      });
      assert.equal(review.status, "review");
      assert.equal(review.claims[0].reason, "reviewed_amount_disagrees");
      assert.equal(Object.hasOwn(review.claims[0], "amount"), false);
      const abstention = await call("run_research_brief", {
        ...briefInput,
        years: [2024],
      });
      assert.equal(abstention.status, "abstained");
      assert.equal(Object.hasOwn(abstention.claims[0], "amount"), false);

      for (const [name, args] of [
        ["get_source", { ...sample, companyId: "../demo-01" }],
        ["get_source", { ...sample, companyId: "a".repeat(49) }],
        ["get_source", { ...sample, year: "2022" }],
        ["get_source", { ...sample, metric: "irr" }],
        ["get_source", { ...sample, path: "demo-01" }],
        ["list_companies", {}],
        ["list_companies", { dataset: "demo", limit: 11 }],
        [
          "run_research_brief",
          { ...briefInput, companyId: "pilot-shanthi-gears" },
        ],
        ["run_research_brief", { ...briefInput, mode: "filing" }],
        ["run_research_brief", { ...briefInput, years: [2026, 2026] }],
        ["run_research_brief", { ...briefInput, years: [2024, 2025, 2026] }],
      ]) {
        let refused = false;
        try {
          refused =
            (await client.callTool({ name, arguments: args })).isError === true;
        } catch (error) {
          // The SDK may surface invalid-argument rejection as a protocol error.
          assert.match(error.message, /invalid|validation/i);
          refused = true;
        }
        assert.equal(
          refused,
          true,
          "malformed tool arguments must be rejected",
        );
      }
    } finally {
      await client.close();
    }
    assert.equal(stderr, "");
  },
);

test(
  "2025-era hosts can initialize, discover and call a tool",
  { timeout: 8_000 },
  async () => {
    const child = spawn(process.execPath, isolated, {
      cwd: repoRoot,
      stdio: "pipe",
    });
    const exit = once(child, "exit");
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    const send = (message) =>
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    async function request(id, method, params) {
      send({ id, method, params });
      const line = await lines.next();
      assert.equal(line.done, false);
      const message = JSON.parse(line.value);
      assert.equal(message.id, id);
      assert.equal(Object.hasOwn(message, "error"), false);
      return message.result;
    }
    try {
      const initialized = await request(1, "initialize", {
        protocolVersion: "2025-11-25",
        clientInfo: { name: "compatibility-smoke", version: "1.0.0" },
        capabilities: {},
      });
      assert.equal(initialized.protocolVersion, "2025-11-25");
      assert.equal(initialized.serverInfo.name, "buyout-radar");
      assert.ok(initialized.capabilities.tools);
      send({ method: "notifications/initialized" });
      const discovered = await request(2, "tools/list", {});
      assert.ok(discovered.tools.some((tool) => tool.name === "get_source"));
      const result = await request(3, "tools/call", {
        name: "get_source",
        arguments: sample,
      });
      assert.equal(result.structuredContent.source.kind, "demo");
      assert.equal(result.structuredContent.value, 720);
    } finally {
      child.stdin.end();
      assert.deepEqual(await exit, [0, null]);
    }
  },
);
