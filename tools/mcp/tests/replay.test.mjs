import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import pilot from "../../../apps/web/data/pilot.json" with { type: "json" };
import { runResearchWorkflow } from "../../../pipeline/research/workflow.ts";

const checkout = fileURLToPath(new URL("../../../", import.meta.url));
const entry = fileURLToPath(new URL("../server.mjs", import.meta.url));
const offline = fileURLToPath(new URL("./offline.mjs", import.meta.url));
const fixtureHash =
  "e912fd63296eb7a25ad5b0bfd6da75f84e12d45b97f0ba05c0be651372daac4b";
const full = {
  companyId: "fixture-foundry",
  years: [2025, 2026],
  metrics: ["revenue", "pat"],
};

async function withClient(run) {
  const client = new Client({ name: "fixture-replay", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    // Start outside the repo and deny fs writes, child processes and network.
    cwd: tmpdir(),
    args: [
      "--permission",
      "--allow-fs-read=" + checkout,
      "--import",
      offline,
      entry,
    ],
  });
  try {
    await client.connect(transport);
    await run(client);
  } finally {
    await client.close();
  }
}

async function call(client, name, args) {
  const response = await client.callTool({ name, arguments: args });
  assert.notEqual(response.isError, true);
  assert.deepEqual(
    JSON.parse(response.content[0].text),
    response.structuredContent,
  );
  return response.structuredContent;
}

test(
  "bundled trace replay matches the canonical workflow for every outcome",
  { timeout: 15_000 },
  () =>
    withClient(async (client) => {
      for (const [input, status] of [
        [full, "answered"],
        [{ ...full, companyId: "fixture-disagreement" }, "review"],
        [{ ...full, years: [2024, 2025] }, "partial"],
        [{ ...full, years: [2024] }, "abstained"],
        [full, "answered"],
      ]) {
        const canonical = await runResearchWorkflow({
          ...input,
          mode: "synthetic",
          basis: "Standalone",
        });
        const result = await call(client, "run_research_brief", input);
        assert.equal(result.status, status);
        assert.deepEqual(result, canonical);
        assert.ok(result.claims.length <= 4);
        assert.ok(result.trace.length <= 4);
        assert.match(result.boundary, /synthetic/i);
        for (const claim of result.claims) {
          assert.equal(
            Object.hasOwn(claim, "amount"),
            claim.status === "verified",
          );
          if (claim.citation) {
            assert.equal(claim.citation.kind, "synthetic");
            assert.equal(claim.citation.url, null);
            assert.equal(claim.citation.sha256, fixtureHash);
            assert.equal(
              claim.citation.header,
              claim.year === 2026 ? "2025-26" : "2024-25",
            );
          }
        }
      }
    }),
);

test(
  "public filing provenance keeps the source hash and raw unit; invalid arguments don't contaminate later calls",
  { timeout: 15_000 },
  () =>
    withClient(async (client) => {
      const args = {
        dataset: "public-filing",
        companyId: "pilot-racl-geartech",
        year: 2024,
        metric: "revenue",
      };
      const history = pilot.companies
        .find((company) => company.id === args.companyId)
        .history.find((row) => row.year === args.year);
      const source = pilot.documents.find((doc) => doc.id === history.sourceId);
      const initial = await call(client, "get_source", args);
      assert.equal(initial.dataset, "public-filing");
      assert.equal(initial.basis, "Standalone");
      assert.equal(initial.value, history.rawRevenue);
      assert.equal(initial.unit, "INR lakh");
      assert.match(initial.notice, /independent review pending/i);
      assert.deepEqual(initial.source, {
        kind: "public-filing",
        documentId: source.id,
        title: source.title,
        url: source.url,
        pdfPage: source.pdfPage,
        printedPage: source.printedPage,
        sha256: source.sha256,
        checkedAt: source.checkedAt,
      });
      assert.equal(Object.hasOwn(initial, "amount"), false);
      assert.equal(Object.hasOwn(initial, "model"), false);

      const sentinel = "synthetic-ignored-value-".repeat(32);
      for (const invalid of [
        { ...args, year: sentinel },
        { ...args, unexpected: sentinel },
        { ...args, companyId: sentinel },
      ]) {
        let detail;
        try {
          const response = await client.callTool({
            name: "get_source",
            arguments: invalid,
          });
          assert.equal(response.isError, true);
          assert.equal(Object.hasOwn(response, "structuredContent"), false);
          detail = JSON.stringify(response.content);
        } catch (error) {
          if (error instanceof assert.AssertionError) throw error;
          detail = error.message;
        }
        assert.match(detail, /invalid|validation/i);
        assert.ok(Buffer.byteLength(detail, "utf8") < 1024);
        assert.ok(!detail.includes(sentinel));
      }
      assert.deepEqual(await call(client, "get_source", args), initial);
    }),
);
