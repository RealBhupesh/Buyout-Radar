import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import {
  earlierCutoff,
  inboxReleasePacket,
  laterCutoff,
  releaseSources,
} from "./fixtures/sourcing-inbox-release";

const repo = fileURLToPath(new URL("../", import.meta.url));
const priorId = "release-prior";
const currentId = "release-current";
const scopeId = "release-smoke";
function input() {
  return {
    schemaVersion: 1,
    scopeId,
    prior: { snapshotId: priorId, packet: inboxReleasePacket(false) },
    current: { snapshotId: currentId, packet: inboxReleasePacket(true) },
  };
}

function invoke(body: unknown, flags: string[] = []) {
  const asBytes = typeof body === "string" ? body : JSON.stringify(body);
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "pipeline/sourcing-inbox.ts", ...flags],
    {
      cwd: repo,
      input: asBytes,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SystemRoot: process.env.SystemRoot,
        LANG: "C.UTF-8",
        NODE_ENV: "test",
        NEXT_TELEMETRY_DISABLED: "1",
      },
    },
  );
  if (result.error) throw result.error;
  return result;
}

type SnapshotRow = {
  companyId: string;
  id: string;
  status: string;
};
type Report = {
  status: string;
  inboxSha256: string;
  providedPinMatched: boolean;
  comparison: {
    status: string;
    rows: SnapshotRow[];
    prior: { snapshotId: string };
    current: { snapshotId: string };
  };
};

it("replays two local packets and exports only current watched evidence", () => {
  const pair = input();
  const data = JSON.stringify(pair);
  const pin = createHash("sha256").update(data).digest("hex");
  const result = invoke(data, ["--expect-sha256=" + pin]);
  // A conflicted event is still included in the review ledger, not a rank.
  expect(result.status).toBe(3);
  expect(result.stderr).toBe("");
  const report = JSON.parse(result.stdout) as Report;
  expect(report).toMatchObject({
    status: "review-required",
    inboxSha256: pin,
    providedPinMatched: true,
    comparison: { status: "ok" },
  });
  expect(
    Object.fromEntries(
      report.comparison.rows.map((row) => [row.companyId, row.status]),
    ),
  ).toEqual({
    "stable-elm": "unchanged",
    "changed-kite": "changed",
    "late-pine": "new",
    "contested-oak": "review",
    "missing-ash": "not-reobserved",
  });
  function watch(companyId: string, snapshotId: string) {
    const row = report.comparison.rows.find(
      (item) => item.companyId === companyId,
    );
    if (!row) throw new Error("Missing expected fixture: " + companyId);
    return { dedupeKey: row.id, scopeId, decision: "watch", snapshotId };
  }
  const previousReceipt = report.comparison.prior.snapshotId;
  const currentReceipt = report.comparison.current.snapshotId;
  expect(previousReceipt).toMatch(/^[a-f0-9]{64}$/);
  expect(currentReceipt).toMatch(/^[a-f0-9]{64}$/);
  expect(currentReceipt).not.toBe(previousReceipt);
  expect(currentReceipt).not.toBe(currentId);
  const withDecisions = {
    ...pair,
    decisions: [
      watch("changed-kite", currentReceipt),
      watch("contested-oak", currentReceipt),
      watch("stable-elm", previousReceipt),
      watch("late-pine", currentId),
    ],
  };
  const json = invoke(withDecisions, ["--shortlist=json"]);
  expect(json.status).toBe(3);
  expect(json.stderr).toBe("");
  const shortlist = JSON.parse(json.stdout);
  expect(shortlist).toMatchObject({
    format: "buyout-radar-sourcing-shortlist",
    version: 1,
    mode: "synthetic",
    scopeId,
    prior: { snapshotId: previousReceipt },
    current: { snapshotId: currentReceipt },
    rows: [
      {
        companyId: "changed-kite",
        comparisonStatus: "changed",
        analystDecision: "watch",
        evidenceStatus: "current-snapshot",
        before: {
          sources: [
            {
              sourceId: releaseSources.early.sourceId,
              sha256: releaseSources.early.sha256,
            },
          ],
        },
      },
    ],
  });
  expect(shortlist.rows).toHaveLength(1);
  expect(Date.parse(shortlist.prior.asOf)).toBe(Date.parse(earlierCutoff));
  expect(Date.parse(shortlist.current.asOf)).toBe(Date.parse(laterCutoff));
  expect(shortlist.rows[0].after.sources).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        sourceId: releaseSources.late.sourceId,
        sha256: releaseSources.late.sha256,
      }),
    ]),
  );
  for (const source of Object.values(releaseSources)) {
    expect(json.stdout).not.toContain(source.excerpt);
  }

  const csv = invoke(withDecisions, ["--shortlist=csv"]);
  expect(csv.status).toBe(3);
  expect(csv.stderr).toBe("");
  expect(csv.stdout).toContain("changed-kite");
  expect(csv.stdout).toContain(releaseSources.late.sha256);
  expect(csv.stdout).not.toMatch(
    /contested-oak|stable-elm|late-pine|Kite issuer fixture/,
  );
}, 30_000);

it("distinguishes an admitted empty pair from rejected input and never prints a rejected export", () => {
  const pair = input();
  pair.prior.packet.observations = [];
  pair.current.packet.observations = [];
  const empty = invoke(pair);
  expect(empty.status).toBe(0);
  expect(JSON.parse(empty.stdout)).toMatchObject({
    status: "ok",
    comparison: { status: "ok", rows: [] },
  });

  const refused = invoke("{not valid JSON", ["--shortlist=csv"]);
  expect(refused.status).toBe(2);
  expect(refused.stdout).toBe("");
  expect(JSON.parse(refused.stderr)).toMatchObject({
    status: "invalid-inbox",
    issue: "invalid-utf8-json",
    comparison: null,
  });

  const reversed = invoke(
    { ...pair, prior: pair.current, current: pair.prior },
    ["--shortlist=json"],
  );
  expect(reversed.status).toBe(2);
  expect(reversed.stdout).toBe("");
  expect(JSON.parse(reversed.stderr)).toMatchObject({
    status: "invalid-inbox",
    issue: "cutoff-not-increasing",
    comparison: null,
  });

  const badPin = invoke(pair, ["--expect-sha256=" + "0".repeat(64)]);
  expect(badPin.status).toBe(2);
  expect(JSON.parse(badPin.stdout)).toMatchObject({
    status: "invalid-inbox",
    issue: "inbox-pin-mismatch",
    comparison: null,
  });
}, 30_000);
