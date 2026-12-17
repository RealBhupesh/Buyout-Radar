import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing.ts";
import type { DatedSourcingWatch } from "../pipeline/sourcing/analyst-queue.ts";
import type { SourcingSnapshot } from "../pipeline/sourcing/compare-snapshots.ts";
import {
  resolvePinnedWatchArchive,
  type WatchArchiveArtifact,
  type WatchArchivePin,
  type WatchArchiveRequest,
  type WatchArchiveSlot,
} from "../pipeline/sourcing/watch-archive.ts";

const scopeId = "fictional-watch-archive";
const policyVersion = "watch-policy-v1";
const asOf = "2026-12-18T09:00:00.000Z";
const oneMillisecondLater = "2026-12-18T09:00:00.001Z";

function signal(
  companyId: string,
  time = "2026-11-14",
  eventId = "notice",
): SourcingSignal {
  return {
    companyId,
    eventId,
    kind: "strategic-review",
    eventOn: time + "T08:00:00.000Z",
    publishedOn: time + "T09:00:00.000Z",
    availableOn: time + "T10:00:00.000Z",
    evidence: {
      kind: "primary",
      sourceId: companyId + "-bulletin",
      title: "Fictional archive-only title",
      locator: "archive witness 3, heading 2",
      sha256: createHash("sha256")
        .update("Fictional witness " + companyId)
        .digest("hex"),
      url: null,
    },
  };
}

function snapshot(
  snapshotId: string,
  cutoff: string,
  signals: SourcingSignal[],
  options: {
    lookbackDays?: number;
    intakeStatus?: "ok" | "partial";
    scopeId?: string;
  } = {},
): SourcingSnapshot {
  return {
    snapshotId,
    scopeId: options.scopeId ?? scopeId,
    intakeStatus: options.intakeStatus ?? "ok",
    report: rankSourcingSignals(cutoff, signals, {
      mode: "synthetic",
      lookbackDays: options.lookbackDays ?? 30,
    }),
  };
}

function deriveSlot(
  archive: WatchArchiveArtifact,
  options: {
    snapshotJson?: string;
    policyVersion?: string;
    scopeId?: string;
    snapshotId?: string;
  } = {},
): { slot: WatchArchiveSlot; expected: WatchArchivePin } {
  const snapshotJson = options.snapshotJson ?? JSON.stringify(archive);
  const scopeId = options.scopeId ?? archive.snapshot.scopeId;
  const snapshotId = options.snapshotId ?? archive.snapshot.snapshotId;
  return {
    slot: { state: "retained", scopeId, snapshotId, snapshotJson },
    expected: {
      schemaVersion: 1,
      scopeId,
      snapshotId,
      policyVersion: options.policyVersion ?? archive.policyVersion,
      artifactSha256: createHash("sha256")
        .update(snapshotJson, "utf8")
        .digest("hex"),
    },
  };
}

function fixture(
  options: {
    priorId?: string;
    priorCutoff?: string;
    recordedOn?: string;
    source?: SourcingSignal;
    currentSignals?: SourcingSignal[];
    dueOn?: string;
    currentOptions?: Parameters<typeof snapshot>[3];
    priorOptions?: Parameters<typeof snapshot>[3];
    artifactPolicy?: string;
    origin?: WatchArchiveArtifact["origin"];
  } = {},
) {
  const source = options.source ?? signal("fictional-myrtle");
  const old = snapshot(
    options.priorId ?? "archive-a",
    options.priorCutoff ?? "2026-12-01T09:00:00.000Z",
    [source],
    options.priorOptions,
  );
  const current = snapshot(
    "archive-current",
    asOf,
    options.currentSignals ?? [],
    options.currentOptions,
  );
  const { sourceId, sha256, locator } = source.evidence;
  const watch: DatedSourcingWatch = {
    scopeId,
    snapshotId: old.snapshotId,
    dedupeKey: source.companyId + "/" + source.eventId,
    decision: "watch",
    authorizedOn: "2026-12-03T09:00:00.000Z",
    dueOn: options.dueOn ?? asOf,
    anchor: { sourceId, sha256, locator },
  };
  const archive: WatchArchiveArtifact = {
    schemaVersion: 1,
    origin: options.origin ?? "synthetic-fixture",
    policyVersion: options.artifactPolicy ?? policyVersion,
    recordedOn: options.recordedOn ?? "2026-12-02T09:00:00.000Z",
    snapshot: old,
  };
  const { slot, expected } = deriveSlot(archive, { policyVersion });
  return {
    archive,
    source,
    slot,
    input: { current, watch, expected, registry: [slot] },
  };
}

function expectHeld(input: WatchArchiveRequest, reason: string) {
  const result = resolvePinnedWatchArchive(input);
  expect(result).toMatchObject({
    schemaVersion: 1,
    status: "held",
    reason,
    authenticity: "not-verified",
    realPilotEligible: false,
  });
  expect(Object.keys(result).sort()).toEqual([
    "authenticity",
    "boundary",
    "realPilotEligible",
    "reason",
    "schemaVersion",
    "status",
  ]);
}

describe("per-watch pinned archive resolution", () => {
  it("binds each watch to its own fixed historical snapshot without building a combined queue", () => {
    const a = fixture();
    const b = fixture({
      priorId: "archive-b",
      priorCutoff: "2026-11-27T09:00:00.000Z",
      source: signal("fictional-nutmeg", "2026-11-16"),
      recordedOn: "2026-11-28T09:00:00.000Z",
      origin: "operator-artifact",
    });
    const registry = [b.slot, a.slot];
    const first = resolvePinnedWatchArchive({ ...a.input, registry });
    const second = resolvePinnedWatchArchive({ ...b.input, registry });
    expect(first).toMatchObject({
      status: "bound",
      disposition: "due",
      mode: "synthetic",
      origin: "synthetic-fixture",
      priorSnapshotId: "archive-a",
      currentSnapshotId: "archive-current",
      evidenceStatus: "historical-only",
      notReobservedReason: "aged-out",
      dedupeKey: "fictional-myrtle/notice",
      dueOn: asOf,
      artifactSha256: a.input.expected.artifactSha256,
      anchorSha256: a.source.evidence.sha256,
      authenticity: "not-verified",
      realPilotEligible: false,
    });
    expect(second).toMatchObject({
      status: "bound",
      disposition: "due",
      origin: "operator-artifact",
      priorSnapshotId: "archive-b",
      dedupeKey: "fictional-nutmeg/notice",
      evidenceStatus: "historical-only",
      notReobservedReason: "aged-out",
    });
    expect(JSON.stringify(first)).toBe(
      JSON.stringify(
        resolvePinnedWatchArchive({
          ...a.input,
          registry: [...registry].reverse(),
        }),
      ),
    );
    for (const result of [first, second]) {
      const projected = JSON.stringify(result);
      expect(projected).not.toContain("Fictional archive-only title");
      expect(projected).not.toContain("archive witness 3");
      expect(projected).not.toContain('"url"');
      expect(projected).not.toContain('"selected"');
      expect(projected).not.toContain('"discovery"');
    }
    expectHeld(
      { ...a.input, registry, expected: b.input.expected },
      "unbound-request",
    );
    expectHeld({ ...a.input, registry: [b.slot] }, "archive-missing");
  });

  it("keeps exactly +1ms upcoming and never upgrades a not-reobserved witness", () => {
    const live = signal("fictional-still-retained", "2026-11-25");
    const data = fixture({
      source: live,
      currentSignals: [live],
      dueOn: oneMillisecondLater,
    });
    expect(resolvePinnedWatchArchive(data.input)).toMatchObject({
      status: "bound",
      disposition: "upcoming",
      evidenceStatus: "current-snapshot",
      dueOn: oneMillisecondLater,
      notReobservedReason: null,
    });
    const absent = fixture({ source: live, dueOn: oneMillisecondLater });
    expect(resolvePinnedWatchArchive(absent.input)).toMatchObject({
      status: "bound",
      disposition: "upcoming",
      evidenceStatus: "historical-only",
      notReobservedReason: "not-found-in-current-window",
    });
  });

  it("does not approximate with a nearby archive or pick among duplicate entries", () => {
    const { input, slot } = fixture();
    const tombstone: WatchArchiveSlot = {
      state: "revoked",
      scopeId: slot.scopeId,
      snapshotId: slot.snapshotId,
      snapshotJson: null,
    };
    expectHeld({ ...input, registry: [] }, "archive-missing");
    expectHeld({ ...input, registry: [tombstone] }, "archive-revoked");
    expectHeld({ ...input, registry: [slot, slot] }, "archive-ambiguous");
    expectHeld({ ...input, registry: [slot, tombstone] }, "archive-ambiguous");
    expectHeld({ ...input, registry: [tombstone, slot] }, "archive-ambiguous");
    expectHeld(
      { ...input, registry: [{ ...slot, scopeId: "another-scope" }] },
      "archive-missing",
    );
  });

  it("binds exact UTF-8 bytes, version, scope and policy before interpreting content", () => {
    const { input, archive } = fixture();
    const body = JSON.stringify(archive);
    const reformatted = deriveSlot(archive, { snapshotJson: body + "\n" });
    expectHeld(
      { ...input, registry: [reformatted.slot] },
      "archive-pin-mismatch",
    );
    expectHeld(
      {
        ...input,
        registry: [reformatted.slot],
        expected: reformatted.expected,
      },
      "invalid-archive",
    );
    const duplicateEnvelopeField = deriveSlot(archive, {
      snapshotJson: '{"schemaVersion":1,' + body.slice(1),
    });
    expectHeld(
      {
        ...input,
        registry: [duplicateEnvelopeField.slot],
        expected: duplicateEnvelopeField.expected,
      },
      "invalid-archive",
    );
    const changedPolicy = fixture({ artifactPolicy: "watch-policy-v2" });
    expectHeld(changedPolicy.input, "archive-policy-mismatch");
    expectHeld(
      { ...input, expected: { ...input.expected, schemaVersion: 2 as 1 } },
      "invalid-input",
    );
    const alternateScope = deriveSlot(
      {
        ...archive,
        snapshot: { ...archive.snapshot, scopeId: "alternate-scope" },
      },
      { scopeId },
    );
    expectHeld(
      {
        ...input,
        registry: [alternateScope.slot],
        expected: alternateScope.expected,
      },
      "unbound-request",
    );
  });

  it("requires explicit recorded custody and authorization known by the cutoff", () => {
    const early = fixture({ recordedOn: "2026-12-01T08:59:59.999Z" });
    expectHeld(early.input, "archive-not-known-at-authorization");
    const late = fixture({ recordedOn: "2026-12-03T09:00:00.001Z" });
    expectHeld(late.input, "archive-not-known-at-authorization");
    const exact = fixture({ recordedOn: "2026-12-03T09:00:00.000Z" });
    expect(resolvePinnedWatchArchive(exact.input)).toMatchObject({
      status: "bound",
    });
    expectHeld(
      {
        ...exact.input,
        watch: {
          ...exact.input.watch,
          authorizedOn: oneMillisecondLater,
          dueOn: oneMillisecondLater,
        },
      },
      "authorization-not-known",
    );
  });

  it("withholds partial makeshift snapshots, lookback changes and archived alias ambiguity", () => {
    expectHeld(
      fixture({ priorOptions: { intakeStatus: "partial" } }).input,
      "archive-coverage-limited",
    );
    expectHeld(
      fixture({ currentOptions: { intakeStatus: "partial" } }).input,
      "archive-coverage-limited",
    );
    expectHeld(
      fixture({ currentOptions: { lookbackDays: 42 } }).input,
      "comparison-unavailable",
    );
    const archive = signal("fictional-olive");
    const renamed = {
      ...signal(archive.companyId, "2026-12-17", "different-id"),
      evidence: archive.evidence,
    };
    expectHeld(
      fixture({ source: archive, currentSignals: [renamed] }).input,
      "watch-evidence-held",
    );
    const { input } = fixture();
    expectHeld(
      {
        ...input,
        watch: {
          ...input.watch,
          anchor: { ...input.watch.anchor, locator: "another location" },
        },
      },
      "watch-evidence-held",
    );
  });

  it("bounds the registry in UTF-8 bytes and does not expose held raw data or real modes", () => {
    const { input, slot } = fixture();
    expectHeld(
      { ...input, registry: Array(33).fill(slot) },
      "invalid-registry",
    );
    const tooLarge: WatchArchiveSlot = {
      ...slot,
      state: "retained",
      snapshotJson: "é".repeat(530_000),
    };
    expectHeld({ ...input, registry: [tooLarge] }, "archive-size-limit");
    const boundedIndividually: WatchArchiveSlot = {
      ...slot,
      state: "retained",
      snapshotJson: "é".repeat(450_000),
    };
    const total = Array.from({ length: 5 }, (_, n) => ({
      ...boundedIndividually,
      snapshotId: "bounded-" + n,
    }));
    expectHeld({ ...input, registry: total }, "archive-size-limit");
    expectHeld(
      {
        ...input,
        current: {
          ...input.current,
          report: { ...input.current.report, mode: "filing" },
        },
      },
      "not-offline-fixture",
    );
  });
});
