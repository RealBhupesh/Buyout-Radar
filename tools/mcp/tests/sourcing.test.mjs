import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import fixture from "../../../packages/engine/fixtures/sourcing-demo.json" with { type: "json" };
import { rankSourcingSignals } from "../../../packages/engine/src/sourcing.ts";
import { registerSourcingTool } from "../sourcing.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const offline = fileURLToPath(new URL("./offline.mjs", import.meta.url));
const server = fileURLToPath(new URL("../server.mjs", import.meta.url));

test(
  "synthetic sourcing over stdio preserves exact canonical freshness and evidence",
  { timeout: 15_000 },
  async () => {
    const client = new Client({ name: "sourcing-proof", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      cwd: tmpdir(),
      args: [
        "--permission",
        "--allow-fs-read=" + root,
        "--import",
        offline,
        server,
      ],
      env: { DATA_MODE: "supabase", SOURCING_AS_OF: "2099-01-01" },
    });
    const invoke = (args) =>
      client.callTool({ name: "list_sourcing_signals", arguments: args });
    async function list(limit) {
      const result = await invoke({ limit });
      assert.notEqual(result.isError, true);
      assert.deepEqual(
        JSON.parse(result.content[0].text),
        result.structuredContent,
      );
      return result.structuredContent;
    }
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      const descriptor = tools.find(
        (tool) => tool.name === "list_sourcing_signals",
      );
      assert.equal(descriptor?.annotations.readOnlyHint, true);
      assert.equal(descriptor.annotations.openWorldHint, false);
      assert.equal(descriptor.inputSchema.additionalProperties, false);
      assert.deepEqual(Object.keys(descriptor.inputSchema.properties), [
        "limit",
      ]);

      for (const limit of [1, 10]) {
        const result = await list(limit);
        const expected = rankSourcingSignals(fixture.asOf, fixture.signals, {
          mode: "synthetic",
          lookbackDays: fixture.lookbackDays,
          limit,
        });
        assert.deepEqual(result, expected);
        assert.equal(result.status, "ok");
        assert.equal(result.mode, "synthetic");
        assert.equal(Date.parse(result.asOf), Date.parse(fixture.asOf));
        assert.ok(
          result.candidates.length > 0 && result.candidates.length <= limit,
        );
        assert.match(result.boundary, /synthetic|fictional/i);
        assert.equal(result.counts.future, 1);
        assert.equal(result.counts.stale, 1);
        assert.equal(result.counts.duplicate, 1);
        assert.equal(result.candidates[0].companyId, "sim-kestrel");
        assert.equal(result.candidates[0].trigger.evidenceCount, 1);
        assert.deepEqual(
          result.review.map((review) => review.companyId),
          ["sim-quarry"],
        );
        assert.ok(!JSON.stringify(result).includes("sim-redwood"));
        assert.ok(!JSON.stringify(result).includes("sim-avocet"));
        if (limit === 10) {
          assert.equal(
            result.candidates.find((entry) => entry.companyId === "sim-harbor")
              .confidence,
            "secondary-source-only",
          );
        }
        for (const candidate of result.candidates) {
          assert.ok(candidate.whyNow.length);
          assert.ok(candidate.triggers.length);
          for (const trigger of candidate.triggers) {
            for (const source of trigger.evidence) {
              assert.equal(source.url, null);
              assert.equal(
                source.sha256,
                createHash("sha256")
                  .update(fixture.sourceExcerpts[source.sourceId], "utf8")
                  .digest("hex"),
              );
              assert.ok(
                Date.parse(trigger.eventOn) <= Date.parse(source.publishedOn),
              );
              assert.ok(
                Date.parse(source.publishedOn) <=
                  Date.parse(source.availableOn),
              );
              assert.ok(
                Date.parse(source.availableOn) <= Date.parse(result.asOf),
              );
            }
            assert.ok(
              Date.parse(trigger.eventOn) >=
                Date.parse(result.asOf) - fixture.lookbackDays * 86_400_000,
            );
          }
        }
      }

      const before = await list(1);
      for (const args of [
        { limit: 11 },
        { limit: 1.1 },
        { limit: "2" },
        { limit: 1, asOf: "2099-01-01" },
        { limit: 1, path: "caller-supplied" },
        { limit: 1, mode: "filing" },
        { limit: 1, signals: [] },
      ]) {
        let errorDetail;
        try {
          const result = await invoke(args);
          assert.equal(result.isError, true);
          assert.equal(Object.hasOwn(result, "structuredContent"), false);
          errorDetail = JSON.stringify(result.content);
        } catch (error) {
          if (error instanceof assert.AssertionError) throw error;
          errorDetail = error.message;
        }
        assert.match(errorDetail, /invalid|validation/i);
        assert.ok(Buffer.byteLength(errorDetail) < 1024);
        assert.ok(!errorDetail.includes("caller-supplied"));
      }
      assert.deepEqual(await list(1), before);
    } finally {
      await client.close();
    }
  },
);

test("a changed bundled excerpt returns an error, never the unverifiable ranking", async () => {
  const key = "kestrel-board-notice";
  const original = fixture.sourceExcerpts[key];
  const marker = " mocked discrepancy";
  let handler;
  registerSourcingTool({
    registerTool: (_name, _spec, fn) => {
      handler = fn;
    },
  });
  try {
    fixture.sourceExcerpts[key] += marker;
    const result = await handler({ limit: 1 });
    assert.deepEqual(result, {
      isError: true,
      content: [
        {
          type: "text",
          text: "Bundled sourcing evidence did not match its pinned fingerprint.",
        },
      ],
    });
  } finally {
    fixture.sourceExcerpts[key] = original;
  }
});

test("relabelling a single fixture witness cannot create a second ranked opportunity", async () => {
  const pinned = fixture.signals[0];
  assert.equal(pinned.companyId, "sim-kestrel");
  const relabelled = { ...pinned, eventId: "different-event-label" };
  let handler;
  registerSourcingTool({
    registerTool: (_name, _spec, fn) => {
      handler = fn;
    },
  });
  try {
    fixture.signals.push(relabelled);
    const result = await handler({ limit: 10 });
    assert.notEqual(result.isError, true);
    const report = result.structuredContent;
    assert.ok(
      !report.candidates.some((item) => item.companyId === pinned.companyId),
    );
    const conflicted = report.review.filter(
      (item) => item.companyId === pinned.companyId,
    );
    assert.equal(conflicted.length, 2);
    for (const item of conflicted) {
      assert.equal(item.reason, "conflicting-evidence-alias");
      assert.deepEqual(
        new Set(item.observations.map((row) => row.eventId)),
        new Set([pinned.eventId, relabelled.eventId]),
      );
    }
  } finally {
    fixture.signals.pop();
  }
});
