import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { intakeSourcingPacket } from "../pipeline/sourcing/intake.ts";
import type { SourcingSnapshot } from "../pipeline/sourcing/compare-snapshots.ts";
import type { DatedSourcingWatch } from "../pipeline/sourcing/analyst-queue.ts";
import {
  resolvePinnedWatchArchive,
  type WatchArchiveArtifact,
  type WatchArchivePin,
  type WatchArchiveSlot,
} from "../pipeline/sourcing/watch-archive.ts";

const bytes = readFileSync(
  new URL("../docs/examples/sourcing-packet.json", import.meta.url),
);
const packet = JSON.parse(bytes.toString("utf8"));
const scopeId = "release-watch-archive";
const policyVersion = "watch-review-v1";
const asOf = "2026-12-18T09:00:00.000Z";
const afterCutoff = "2026-12-18T09:00:00.001Z";

// Out-of-band test manifest, established from the known repository fixture.
// Incoming artifact content and watch claims do not provide these pins.
const sealed = [
  {
    snapshotId: "release-archive-a",
    companyId: "sim-kestrel",
    priorAsOf: "2026-12-16T14:00:00.000Z",
    recordedOn: "2026-12-16T14:30:00.000Z",
    origin: "synthetic-fixture",
    dueOn: asOf,
    artifactSha256:
      "f3022deded18a90fbe7189f745d8afec10ff32dba74602927993dcac7ebc3800",
  },
  {
    snapshotId: "release-archive-b",
    companyId: "sim-cedar",
    priorAsOf: "2026-12-17T09:00:00.000Z",
    recordedOn: "2026-12-17T09:30:00.000Z",
    origin: "operator-artifact",
    dueOn: afterCutoff,
    artifactSha256:
      "54d58dce5b77758d5d67e274cf73eb59b74e39e791e25daabc86715a11883c27",
  },
] as const;

const sha = (input: Buffer | string) =>
  createHash("sha256").update(input).digest("hex");
function snapshot(
  snapshotId: string,
  cutoff: string,
  companyId?: string,
): SourcingSnapshot {
  const result = intakeSourcingPacket({
    ...packet,
    asOf: cutoff,
    observations: companyId
      ? packet.observations.filter(
          (row: { companyId: string }) => row.companyId === companyId,
        )
      : [],
  });
  if (result.status !== "ok" || !result.report)
    throw new Error("The release snapshot could not be prepared.");
  return { scopeId, snapshotId, intakeStatus: "ok", report: result.report };
}

function localFixture(entry: (typeof sealed)[number]) {
  const prior = snapshot(entry.snapshotId, entry.priorAsOf, entry.companyId);
  const envelope: WatchArchiveArtifact = {
    schemaVersion: 1,
    origin: entry.origin,
    policyVersion,
    recordedOn: entry.recordedOn,
    snapshot: prior,
  };
  const snapshotJson = JSON.stringify(envelope);
  const expected: WatchArchivePin = {
    schemaVersion: 1,
    scopeId,
    snapshotId: entry.snapshotId,
    policyVersion,
    artifactSha256: entry.artifactSha256,
  };
  expect(sha(snapshotJson)).toBe(expected.artifactSha256);
  const slot: WatchArchiveSlot = {
    state: "retained",
    scopeId,
    snapshotId: entry.snapshotId,
    snapshotJson,
  };
  const trigger = prior.report.candidates[0].trigger;
  const { sourceId, sha256, locator } = trigger.evidence[0];
  const watch: DatedSourcingWatch = {
    scopeId,
    snapshotId: entry.snapshotId,
    dedupeKey: trigger.dedupeKey,
    decision: "watch",
    authorizedOn: "2026-12-17T10:00:00.000Z",
    dueOn: entry.dueOn,
    anchor: { sourceId, sha256, locator },
  };
  return { expected, slot, watch };
}

it("resolves separately sealed offline watches and advances due state without refreshing evidence", () => {
  expect(sha(bytes)).toBe(
    "2c3471efd3e22ddc6af94b9af76c21c175cf432f74cfd8f1c9c0f5c672a63444",
  );
  const network = vi.fn(() => {
    throw new Error("No network in archive acceptance.");
  });
  vi.stubGlobal("fetch", network);
  try {
    const a = localFixture(sealed[0]);
    const b = localFixture(sealed[1]);
    const registry = [b.slot, a.slot];
    const current = snapshot("release-current", asOf);
    const first = resolvePinnedWatchArchive({
      current,
      watch: a.watch,
      expected: a.expected,
      registry,
    });
    const second = resolvePinnedWatchArchive({
      current,
      watch: b.watch,
      expected: b.expected,
      registry,
    });
    const common = {
      status: "bound",
      currentSnapshotId: current.snapshotId,
      asOf,
      mode: "synthetic",
      authenticity: "not-verified",
      realPilotEligible: false,
      evidenceStatus: "historical-only",
      notReobservedReason: "not-found-in-current-window",
    };
    expect(first).toMatchObject({
      ...common,
      origin: "synthetic-fixture",
      disposition: "due",
      dueOn: asOf,
      priorSnapshotId: a.expected.snapshotId,
      artifactSha256: a.expected.artifactSha256,
    });
    expect(second).toMatchObject({
      ...common,
      origin: "operator-artifact",
      disposition: "upcoming",
      dueOn: afterCutoff,
      priorSnapshotId: b.expected.snapshotId,
      artifactSha256: b.expected.artifactSha256,
    });

    const advanced = resolvePinnedWatchArchive({
      current: snapshot("release-current-advanced", afterCutoff),
      watch: b.watch,
      expected: b.expected,
      registry,
    });
    expect(advanced).toMatchObject({
      ...common,
      currentSnapshotId: "release-current-advanced",
      asOf: afterCutoff,
      disposition: "due",
      dueOn: afterCutoff,
      priorSnapshotId: sealed[1].snapshotId,
      anchorSha256: b.watch.anchor.sha256,
      artifactSha256: sealed[1].artifactSha256,
    });
    for (const outcome of [first, second, advanced]) {
      const projection = JSON.stringify(outcome);
      expect(projection).not.toMatch(
        /https?:\/\/|"locator"|"report"|"candidates"|"selected"|"discovery"/i,
      );
      expect(projection).not.toContain(packet.sources[0].excerpt);
      expect(projection).not.toContain('"notification"');
    }
    const missing = resolvePinnedWatchArchive({
      current,
      watch: a.watch,
      expected: a.expected,
      registry: [b.slot],
    });
    expect(missing).toMatchObject({
      status: "held",
      reason: "archive-missing",
      authenticity: "not-verified",
      realPilotEligible: false,
    });
    expect(JSON.stringify(missing)).not.toContain(a.watch.dedupeKey);
    expect(JSON.stringify(missing)).not.toContain(a.expected.artifactSha256);
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
