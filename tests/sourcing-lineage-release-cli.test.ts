import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { prepareSourcingInbox } from "../pipeline/sourcing/inbox.ts";
import { exportSourcingShortlist } from "../pipeline/sourcing/shortlist-export.ts";
import {
  inboxReleasePacket,
  releaseSources,
} from "./fixtures/sourcing-inbox-release.ts";

const repo = fileURLToPath(new URL("../", import.meta.url));
const networkAttempt = "LINEAGE_RELEASE_NETWORK_ATTEMPT";
const offline =
  "data:text/javascript," +
  encodeURIComponent(`
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function deny() {
  process.stderr.write("${networkAttempt}\\n");
  throw new Error("No network in the lineage release proof.");
}
globalThis.fetch = deny;
net.Socket.prototype.connect = deny;
net.Server.prototype.listen = deny;
tls.connect = deny;
dgram.createSocket = deny;
for (const method of ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "reverse"]) {
  dns[method] = deny;
  dns.promises[method] = deny;
}
syncBuiltinESMExports();
`);
const sha = (body: string) =>
  createHash("sha256").update(body, "utf8").digest("hex");

function call(
  command:
    "sourcing-collection-replay" | "sourcing-deal-brief" | "sourcing-inbox",
  args: string[] = [],
  input = "",
  timezone = "UTC",
) {
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      offline,
      "pipeline/" + command + ".ts",
      ...args,
    ],
    {
      cwd: repo,
      input,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 512 * 1024,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: "test",
        LANG: "C.UTF-8",
        NO_COLOR: "1",
        TZ: timezone,
      },
    },
  );
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  expect(result.stderr).not.toContain(networkAttempt);
  return result;
}

function fixture() {
  const scopeId = "fictional-lineage-release";
  const event = "changed-kite/changed-kite-event";
  const prepared = prepareSourcingInbox({
    schemaVersion: 1,
    scopeId,
    prior: {
      snapshotId: "release-lineage-prior",
      packet: inboxReleasePacket(false),
    },
    current: {
      snapshotId: "release-lineage-current",
      packet: inboxReleasePacket(true),
    },
  });
  if (!prepared.comparison || prepared.comparison.status !== "ok")
    throw new Error("Synthetic shortlist fixture is not comparable.");
  const currentId = prepared.current.snapshotId;
  const output = exportSourcingShortlist(
    prepared.comparison,
    [{ scopeId, snapshotId: currentId, dedupeKey: event, decision: "watch" }],
    { format: "json" },
  );
  if (output.status !== "ok" || output.rows !== 1)
    throw new Error(
      "Synthetic fixture did not retain exactly one watched event.",
    );
  return { scopeId, event, currentId, shortlist: output.text };
}

it("labels the fixed replay summary separately from operator artifacts and never claims a verified issuer", () => {
  const result = call("sourcing-collection-replay");
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe("");
  expect(result.stdout).not.toMatch(
    /<html|fictional board continued|operator-authenticated/i,
  );
  const summary = JSON.parse(result.stdout);
  expect(summary).toMatchObject({
    mode: "fictional-offline-replay",
    comparison: [
      { id: "fixture-harbor/fixture-packaging-review", status: "changed" },
    ],
  });
  expect(summary.receipts).toHaveLength(2);
  expect(summary.review).toHaveLength(2);
  for (const [index, receipt] of summary.receipts.entries()) {
    expect(receipt.receiptSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(receipt.htmlSha256).not.toBe(receipt.receiptSha256);
    expect(summary.review[index].excerptSha256).not.toBe(receipt.htmlSha256);
    expect(receipt.lineage).toMatchObject({
      schemaVersion: 1,
      origin: "offline-replay",
      status: "offline-review-only",
      purpose: "offline-review",
      reason: "replay-not-authenticated",
      authenticity: "not-verified",
      realPilotEligible: false,
      binding: {
        subject: "source-capture",
        sourceId: receipt.sourceId,
        companyId: receipt.companyId,
        receiptSha256: receipt.receiptSha256,
        excerptSha256: summary.review[index].excerptSha256,
        capturedOn: new Date(receipt.fetchedOn).toISOString(),
        availableOn: new Date(summary.review[index].availableOn).toISOString(),
      },
    });
    expect(JSON.stringify(receipt.lineage)).not.toMatch(
      /https?:\/\/|sourceUrl|<html/i,
    );
  }
  const independent = call(
    "sourcing-collection-replay",
    [],
    '{"origin":"verified-live"}',
    "Asia/Kolkata",
  );
  expect(independent.status, independent.stderr).toBe(0);
  expect(independent.stdout).toBe(result.stdout);
  const target = fixture();
  const relabeledSummary = JSON.stringify({ ...summary, mode: "filing" });
  const filingBrief = call(
    "sourcing-deal-brief",
    [
      "--scope=" + target.scopeId,
      "--snapshot=" + target.currentId,
      "--event=" + target.event,
      "--expect-sha256=" + sha(relabeledSummary),
      "--format=md",
    ],
    relabeledSummary,
  );
  expect(filingBrief.status).toBe(2);
  expect(filingBrief.stdout).toBe("");
  expect(JSON.parse(filingBrief.stderr)).toMatchObject({
    status: "invalid",
    reason: "invalid-shortlist",
  });
  expect(filingBrief.stderr).not.toMatch(
    /issuer\.invalid|receiptSha256|fixture-harbor/,
  );
}, 25_000);

it("labels an operator shortlist separately and withholds artifacts when its mode is relabeled", () => {
  const data = fixture();
  const run = (bytes: string, format: "json" | "md", expected = sha(bytes)) =>
    call(
      "sourcing-deal-brief",
      [
        "--scope=" + data.scopeId,
        "--snapshot=" + data.currentId,
        "--event=" + data.event,
        "--expect-sha256=" + expected,
        "--format=" + format,
      ],
      bytes,
    );
  const operator = run(data.shortlist, "json");
  expect(operator.status, operator.stderr).toBe(0);
  expect(operator.stderr).toBe("");
  const bundle = JSON.parse(operator.stdout);
  expect(bundle).toMatchObject({
    status: "ready",
    lineage: {
      origin: "operator-artifact",
      status: "offline-review-only",
      purpose: "offline-review",
      reason: "operator-artifact-not-authenticated",
      binding: {
        subject: "artifact",
        scopeId: data.scopeId,
        artifactSha256: sha(data.shortlist),
        availableOn: null,
      },
      authenticity: "not-verified",
      realPilotEligible: false,
    },
    brief: {
      mode: "synthetic",
      scopeId: data.scopeId,
      dedupeKey: data.event,
      shortlistSha256: sha(data.shortlist),
      references: expect.arrayContaining([
        expect.objectContaining({
          sourceId: releaseSources.late.sourceId,
          sha256: releaseSources.late.sha256,
        }),
      ]),
    },
  });
  const markdown = run(data.shortlist, "md");
  expect(markdown.status, markdown.stderr).toBe(0);
  expect(markdown.stdout).toBe(bundle.markdown);
  expect(markdown.stdout).toMatch(/fictional example/i);
  expect(markdown.stdout).not.toContain(releaseSources.late.excerpt);

  const filing = JSON.stringify({
    ...JSON.parse(data.shortlist),
    mode: "filing",
  });
  const unchangedPin = run(filing, "md", sha(data.shortlist));
  expect(unchangedPin.status).toBe(2);
  expect(unchangedPin.stdout).toBe("");
  expect(JSON.parse(unchangedPin.stderr)).toMatchObject({
    status: "invalid",
    reason: "shortlist-pin-mismatch",
  });

  const repinned = run(filing, "md");
  expect(repinned.status).toBe(3);
  expect(repinned.stdout).toBe("");
  expect(JSON.parse(repinned.stderr)).toMatchObject({
    status: "review-required",
    reason: "lineage-not-attested",
  });
  expect(repinned.stderr).not.toMatch(
    /https?:\/\/|<html|receiptSha256|current evidence/i,
  );
  expect(repinned.stderr).not.toContain(releaseSources.late.excerpt);

  const refusal = run(filing, "json");
  expect(refusal.status).toBe(3);
  expect(refusal.stderr).toBe("");
  const review = JSON.parse(refusal.stdout);
  expect(review).toMatchObject({
    status: "review-required",
    reason: "lineage-not-attested",
    lineage: {
      status: "held",
      purpose: "real-pilot",
      reason: "independent-verification-unavailable",
      authenticity: "not-verified",
      realPilotEligible: false,
      binding: null,
    },
  });
  expect(review).not.toHaveProperty("brief");
  expect(review).not.toHaveProperty("markdown");
  expect(refusal.stdout).not.toMatch(
    /https?:\/\/|receiptSha256|sourceUrl|<html/i,
  );

  const forged = JSON.stringify({
    ...JSON.parse(filing),
    lineage: { origin: "verified-live", reviewed: true },
  });
  const repinnedForged = run(forged, "md");
  expect(repinnedForged.status).toBe(2);
  expect(repinnedForged.stdout).toBe("");
  expect(repinnedForged.stderr).not.toContain("verified-live");
}, 50_000);

it("allows local filing comparison for review without issuing JSON or CSV filing shortlist artifacts", () => {
  const host = "issuer.invalid";
  const scopeId = "fixture-supplied-filing-review";
  // Keep every byte invented, including the local allowlisted source coordinate.
  // A valid HTTPS locator and exact source pin are not proof of issuer custody.
  const suppliedPacket = (later: boolean) => {
    const packet = inboxReleasePacket(later);
    return {
      ...packet,
      mode: "filing",
      sources: packet.sources.map((source) => ({
        ...source,
        url: "https://" + host + "/fictional/" + source.sourceId,
      })),
      observations: packet.observations.map((row) => ({
        ...row,
        locator: "article paragraph 1",
      })),
    };
  };
  const envelope = {
    schemaVersion: 1,
    scopeId,
    prior: { snapshotId: "fictional-first", packet: suppliedPacket(false) },
    current: { snapshotId: "fictional-second", packet: suppliedPacket(true) },
  };
  const allowed = "--allow-host=" + host;
  const inspect = call("sourcing-inbox", [allowed], JSON.stringify(envelope));
  expect(inspect.status, inspect.stderr).toBe(3);
  expect(inspect.stderr).toBe("");
  const result = JSON.parse(inspect.stdout);
  expect(result.comparison).toMatchObject({ status: "ok", mode: "filing" });
  const selected = result.comparison.rows.find(
    ({ companyId }: { companyId: string }) => companyId === "changed-kite",
  );
  expect(selected).toMatchObject({ status: "changed" });
  const candidate = JSON.stringify({
    ...envelope,
    decisions: [
      {
        dedupeKey: selected.id,
        scopeId,
        snapshotId: result.current.snapshotId,
        decision: "watch",
      },
    ],
  });
  for (const format of ["json", "csv"]) {
    const download = call(
      "sourcing-inbox",
      [allowed, "--expect-sha256=" + sha(candidate), "--shortlist=" + format],
      candidate,
    );
    expect(download.status).toBe(3);
    expect(download.stdout).toBe("");
    expect(JSON.parse(download.stderr)).toEqual({
      status: "review-required",
      issue: "lineage-not-attested",
    });
    expect(download.stderr).not.toMatch(/issuer\.invalid|sourceUrl|<html/i);
    expect(download.stderr).not.toContain(releaseSources.late.excerpt);
  }
}, 25_000);
