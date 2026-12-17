import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import type { SourcingCandidate } from "../packages/engine/src/sourcing.ts";
import {
  planSourcingAnalystQueue,
  type SourcingAnalystPlan,
} from "../pipeline/sourcing/analyst-queue.ts";
import { buildFictionalAnalystQueueFixtures } from "../pipeline/sourcing/analyst-queue-demo.ts";

const repo = fileURLToPath(new URL("../", import.meta.url));
const packet = readFileSync(
  new URL("../docs/examples/sourcing-packet.json", import.meta.url),
);
const packetSha256 =
  "2c3471efd3e22ddc6af94b9af76c21c175cf432f74cfd8f1c9c0f5c672a63444";
const unchangedStdoutSha256 =
  "4fc3174b67ab19fb59fbe64ac9fa8a6b027c45238c773b62182385966428e1e2";
const marker = "ANALYST_QUEUE_RELEASE_NETWORK_ATTEMPT";
const guard =
  "data:text/javascript," +
  encodeURIComponent(`
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function deny() {
  process.stderr.write("${marker}\\n");
  throw new Error("Offline analyst queue release proof.");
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
const sha = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");

function run(
  entry:
    "scripts/run-sourcing-packet.mjs" | "pipeline/sourcing-analyst-queue.ts",
  flags: string[] = [],
  input: Buffer | string = "",
  timezone = "UTC",
) {
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      guard,
      entry,
      ...flags,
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
  expect(result.stderr).not.toContain(marker);
  return result;
}

const defaultPacket = "scripts/run-sourcing-packet.mjs";
const analystQueue = "pipeline/sourcing-analyst-queue.ts";

it("does not change the existing packet wire artifact or turn a queue run into a live request", () => {
  expect(sha(packet)).toBe(packetSha256);
  const base = run(defaultPacket, ["--expect-sha256=" + packetSha256], packet);
  expect(base.status, base.stderr).toBe(3);
  expect(base.stderr).toBe("");
  expect(sha(base.stdout)).toBe(unchangedStdoutSha256);
  const initial = run(analystQueue);
  expect(initial.status, initial.stderr).toBe(0);
  expect(initial.stderr).toBe("");
  const independent = run(
    analystQueue,
    [],
    '{"asOf":"2099-01-01T00:00:00.000Z","allowAlerts":true}',
    "Asia/Kolkata",
  );
  expect(independent.status, independent.stderr).toBe(0);
  expect(independent.stderr).toBe("");
  expect(independent.stdout).toBe(initial.stdout);
  expect(initial.stdout).not.toMatch(
    /https?:\/\/|sourceUrl|"sendAlert"|2099-01-01T00:00:00/i,
  );

  const riskyFlag = run(analystQueue, ["--schedule"]);
  expect(riskyFlag.status).toBe(2);
  expect(riskyFlag.stdout).toBe("");

  const after = run(defaultPacket, ["--expect-sha256=" + packetSha256], packet);
  expect(after.status, after.stderr).toBe(3);
  expect(after.stderr).toBe("");
  expect(after.stdout).toBe(base.stdout);
}, 35_000);

type Plan = Extract<SourcingAnalystPlan, { status: "ok" }>;
type Discovery = Plan["discovery"];

function retained(row: Discovery["selected"][number]) {
  const {
    companyId,
    dedupeKey,
    originalRank,
    score,
    confidence,
    eventOn,
    firstAvailableOn,
  } = row;
  return {
    companyId,
    dedupeKey,
    originalRank,
    score,
    confidence,
    eventOn,
    firstAvailableOn,
  };
}

function retainedFromRank(row: SourcingCandidate, originalRank: number) {
  const { companyId, score, confidence, trigger } = row;
  const { dedupeKey, eventOn, firstAvailableOn } = trigger;
  return {
    companyId,
    dedupeKey,
    originalRank,
    score,
    confidence,
    eventOn,
    firstAvailableOn,
  };
}

type FixtureOutput = {
  mode: "fictional-offline-analyst-queue";
  asOf: string;
  defaultDiscovery: Discovery;
  diversifiedDiscovery: Discovery;
  datedFollowUp: Plan["followUp"];
  eligibleEmptyDiscovery: Discovery & {
    reason: "no-eligible-visible-candidates";
  };
  boundary: string;
};

function assertSeparateLanes(
  data: FixtureOutput,
  original: readonly SourcingCandidate[],
) {
  expect(data.mode).toBe("fictional-offline-analyst-queue");
  expect(data.asOf).toBe("2026-12-18T09:00:00.000Z");
  const {
    defaultDiscovery,
    diversifiedDiscovery,
    datedFollowUp,
    eligibleEmptyDiscovery,
  } = data;
  expect(defaultDiscovery).toMatchObject({
    diversified: false,
    maxPerSector: null,
    displaced: [],
    budget: 5,
  });
  expect(data.boundary).toMatch(
    /follow-up.*not evidence|schedule.*not|no.*alert/i,
  );
  const authoritative = original.map((candidate, index) =>
    retainedFromRank(candidate, index + 1),
  );
  expect(defaultDiscovery.selected.map(retained)).toEqual(
    authoritative.slice(0, 5),
  );

  expect(defaultDiscovery).not.toHaveProperty("comparisonGate");
  expect(diversifiedDiscovery).toMatchObject({
    diversified: true,
    comparisonGate: { status: "matched" },
    budget: 5,
    eligibleCompanies: original.length,
  });
  expect(diversifiedDiscovery.selected.length).toBeGreaterThan(0);
  expect(diversifiedDiscovery.selected.length).toBeLessThanOrEqual(5);
  expect(
    diversifiedDiscovery.selected.some(({ originalRank }) => originalRank > 5),
  ).toBe(true);
  expect(diversifiedDiscovery.displaced.length).toBeGreaterThan(0);
  for (const displayed of diversifiedDiscovery.selected) {
    expect(retained(displayed)).toEqual(
      authoritative[displayed.originalRank - 1],
    );
  }
  for (const row of diversifiedDiscovery.displaced) {
    expect(row.reason).toBe("sector-cap");
    expect(defaultDiscovery.selected[row.originalRank - 1]?.dedupeKey).toBe(
      row.dedupeKey,
    );
    expect(
      diversifiedDiscovery.selected.some(
        ({ dedupeKey }) => dedupeKey === row.dedupeKey,
      ),
    ).toBe(false);
  }

  expect(datedFollowUp).toMatchObject({
    budget: 5,
    upcomingCount: 1,
    nextDueOn: "2026-12-18T09:00:00.001Z",
  });
  expect(datedFollowUp.selected).toHaveLength(1);
  const follow = datedFollowUp.selected[0];
  expect(follow).toMatchObject({
    dueOn: data.asOf,
    evidenceStatus: "historical-only",
    notReobservedReason: expect.stringMatching(
      /aged-out|not-found-in-current-window/,
    ),
    anchorSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(
    authoritative.some(({ dedupeKey }) => dedupeKey === follow.dedupeKey),
  ).toBe(false);
  expect(follow).not.toHaveProperty("score");
  expect(follow).not.toHaveProperty("eventOn");
  expect(follow).not.toHaveProperty("notification");

  expect(eligibleEmptyDiscovery).toMatchObject({
    reason: "no-eligible-visible-candidates",
    visibleCandidates: 0,
    eligibleCompanies: 0,
    selected: [],
    displaced: [],
  });
}

it("keeps discovery opt-in, the dated lane independent, and an empty eligible view empty", () => {
  const result = run(analystQueue);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stderr).toBe("");
  const report = JSON.parse(result.stdout) as FixtureOutput;
  const { standard, optional } = buildFictionalAnalystQueueFixtures();
  assertSeparateLanes(report, standard.current.report.candidates);

  const withoutComparison = planSourcingAnalystQueue({
    ...optional,
    comparison: undefined,
  });
  if (withoutComparison.status !== "ok")
    throw new Error(withoutComparison.issue);
  expect(withoutComparison.discovery).toMatchObject({
    comparisonGate: { status: "unavailable", held: [] },
    selected: [],
    displaced: [],
  });
}, 15_000);
