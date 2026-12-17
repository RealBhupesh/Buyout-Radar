/** Resolve one explicitly pinned historical watch inside the offline fixture path.
 * Registry records and expectations arrive from the trusted local operator, not
 * from the artifact being checked. Byte integrity is not source authenticity.
 */
import { createHash } from "node:crypto";
import {
  planSourcingAnalystQueue,
  type DatedSourcingWatch,
} from "./analyst-queue.ts";
import {
  compareSourcingSnapshots,
  type SourcingSnapshot,
} from "./compare-snapshots.ts";

type ArchiveOrigin = "synthetic-fixture" | "operator-artifact";

export type WatchArchiveSlot = {
  scopeId: string;
  snapshotId: string;
} & (
  | { state: "retained"; snapshotJson: string }
  | { state: "revoked"; snapshotJson: null }
);

export interface WatchArchivePin {
  schemaVersion: 1;
  scopeId: string;
  snapshotId: string;
  policyVersion: string;
  artifactSha256: string;
}

/** The v1 exact-byte envelope is compact JSON (UTF-8, no BOM or trailing LF). */
export interface WatchArchiveArtifact {
  schemaVersion: 1;
  origin: ArchiveOrigin;
  policyVersion: string;
  recordedOn: string;
  snapshot: SourcingSnapshot;
}

export interface WatchArchiveRequest {
  current: SourcingSnapshot;
  watch: unknown;
  expected: WatchArchivePin;
  registry: readonly WatchArchiveSlot[];
}

type HeldReason =
  | "invalid-input"
  | "not-offline-fixture"
  | "unbound-request"
  | "authorization-not-known"
  | "invalid-registry"
  | "archive-size-limit"
  | "archive-missing"
  | "archive-ambiguous"
  | "archive-revoked"
  | "archive-pin-mismatch"
  | "invalid-archive"
  | "archive-policy-mismatch"
  | "archive-not-known-at-authorization"
  | "comparison-unavailable"
  | "archive-coverage-limited"
  | "watch-evidence-held";
type Common = {
  schemaVersion: 1;
  authenticity: "not-verified";
  realPilotEligible: false;
  boundary: string;
};
export type WatchArchiveResolution = Common &
  (
    | { status: "held"; reason: HeldReason }
    | {
        status: "bound";
        disposition: "due" | "upcoming";
        mode: "synthetic";
        origin: ArchiveOrigin;
        scopeId: string;
        priorSnapshotId: string;
        currentSnapshotId: string;
        priorAsOf: string;
        asOf: string;
        recordedOn: string;
        policyVersion: string;
        artifactSha256: string;
        dedupeKey: string;
        companyId: string;
        anchorSourceId: string;
        anchorSha256: string;
        authorizedOn: string;
        dueOn: string;
        evidenceStatus: "current-snapshot" | "historical-only";
        notReobservedReason: "aged-out" | "not-found-in-current-window" | null;
      }
  );

const maxRegistryEntries = 32;
const maxArtifactBytes = 1024 * 1024;
const maxRegistryBytes = 4 * maxArtifactBytes;
const common = {
  schemaVersion: 1,
  authenticity: "not-verified",
  realPilotEligible: false,
  boundary:
    "One supplied offline synthetic watch archive only. An exact byte pin is not source authentication or proof of market coverage. Historical-only does not mean withdrawn or newly discovered; this is not a combined queue or a live action.",
} as const;
const hold = (reason: HeldReason): WatchArchiveResolution => ({
  ...common,
  status: "held",
  reason,
});

const id = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 70 &&
  /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);
const sha = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 64 &&
  /^[0-9a-f]{64}$/.test(value);

function utc(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length !== 24 ||
    !/^(?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  )
    return false;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
}

function fields<const K extends readonly string[]>(
  value: unknown,
  keys: K,
): Record<K[number], unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  if (Reflect.ownKeys(value).length !== keys.length) return null;
  const result = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property?.enumerable || !Object.hasOwn(property, "value")) return null;
    result[key] = property.value;
  }
  return result;
}

function exactPin(value: unknown): WatchArchivePin | null {
  const row = fields(value, [
    "schemaVersion",
    "scopeId",
    "snapshotId",
    "policyVersion",
    "artifactSha256",
  ]);
  if (
    !row ||
    row.schemaVersion !== 1 ||
    !id(row.scopeId) ||
    !id(row.snapshotId) ||
    !id(row.policyVersion) ||
    !sha(row.artifactSha256)
  )
    return null;
  return {
    schemaVersion: 1,
    scopeId: row.scopeId,
    snapshotId: row.snapshotId,
    policyVersion: row.policyVersion,
    artifactSha256: row.artifactSha256,
  };
}

function decodeWatch(value: unknown): DatedSourcingWatch | null {
  const watch = fields(value, [
    "scopeId",
    "snapshotId",
    "dedupeKey",
    "decision",
    "authorizedOn",
    "dueOn",
    "anchor",
  ]);
  const source = fields(watch?.anchor, ["sourceId", "sha256", "locator"]);
  if (
    !watch ||
    !source ||
    watch.decision !== "watch" ||
    !id(watch.scopeId) ||
    !id(watch.snapshotId) ||
    typeof watch.dedupeKey !== "string" ||
    watch.dedupeKey.length > 141 ||
    !utc(watch.authorizedOn) ||
    !utc(watch.dueOn) ||
    watch.dueOn < watch.authorizedOn ||
    !id(source.sourceId) ||
    !sha(source.sha256) ||
    typeof source.locator !== "string" ||
    source.locator.length > 220 ||
    source.locator.length === 0 ||
    source.locator !== source.locator.trim() ||
    /[\p{Cc}\p{Cf}\p{Cs}]/u.test(source.locator)
  )
    return null;
  const key = watch.dedupeKey.split("/");
  if (key.length !== 2 || !id(key[0]) || !id(key[1])) return null;
  return {
    scopeId: watch.scopeId,
    snapshotId: watch.snapshotId,
    dedupeKey: watch.dedupeKey,
    decision: watch.decision,
    authorizedOn: watch.authorizedOn,
    dueOn: watch.dueOn,
    anchor: {
      sourceId: source.sourceId,
      sha256: source.sha256,
      locator: source.locator,
    },
  };
}

function selectSlot(
  registry: unknown,
  pin: WatchArchivePin,
): { bytes: string } | { reason: HeldReason } {
  if (!Array.isArray(registry) || registry.length > maxRegistryEntries)
    return { reason: "invalid-registry" };
  let total = 0;
  let count = 0;
  let matched: string | null = null;
  for (let index = 0; index < registry.length; index++) {
    const property = Object.getOwnPropertyDescriptor(registry, String(index));
    const row = fields(
      property?.enumerable && Object.hasOwn(property, "value")
        ? property.value
        : null,
      ["scopeId", "snapshotId", "state", "snapshotJson"],
    );
    if (!row || !id(row.scopeId) || !id(row.snapshotId))
      return { reason: "invalid-registry" };
    if (row.state === "retained" && typeof row.snapshotJson === "string") {
      if (row.snapshotJson.length > maxArtifactBytes)
        return { reason: "archive-size-limit" };
      if (row.snapshotJson.length === 0 || /[\p{Cs}]/u.test(row.snapshotJson))
        return { reason: "invalid-registry" };
      const length = Buffer.byteLength(row.snapshotJson, "utf8");
      total += length;
      if (length > maxArtifactBytes || total > maxRegistryBytes)
        return { reason: "archive-size-limit" };
    } else if (row.state !== "revoked" || row.snapshotJson !== null) {
      return { reason: "invalid-registry" };
    }
    if (row.scopeId === pin.scopeId && row.snapshotId === pin.snapshotId) {
      count++;
      matched = row.snapshotJson as string | null;
    }
  }
  if (count > 1) return { reason: "archive-ambiguous" };
  if (count === 0) return { reason: "archive-missing" };
  if (matched === null) return { reason: "archive-revoked" };
  return { bytes: matched };
}

function decodeArtifact(bytes: string): WatchArchiveArtifact | null {
  try {
    const value: unknown = JSON.parse(bytes);
    // This v1 archive format is compact JSON, not arbitrary submitted JSON.
    // The round-trip rejects duplicate property names and alternate forms; it
    // is not a substitute for the exact byte digest checked before parsing.
    if (JSON.stringify(value) !== bytes) return null;
    const envelope = fields(value, [
      "schemaVersion",
      "origin",
      "policyVersion",
      "recordedOn",
      "snapshot",
    ]);
    const snapshot = fields(envelope?.snapshot, [
      "snapshotId",
      "scopeId",
      "intakeStatus",
      "report",
    ]);
    if (
      !envelope ||
      envelope.schemaVersion !== 1 ||
      (envelope.origin !== "synthetic-fixture" &&
        envelope.origin !== "operator-artifact") ||
      !id(envelope.policyVersion) ||
      !utc(envelope.recordedOn) ||
      !snapshot ||
      !id(snapshot.snapshotId) ||
      !id(snapshot.scopeId) ||
      (snapshot.intakeStatus !== "ok" && snapshot.intakeStatus !== "partial") ||
      !snapshot.report ||
      typeof snapshot.report !== "object" ||
      Array.isArray(snapshot.report)
    )
      return null;
    return {
      schemaVersion: 1,
      origin: envelope.origin,
      policyVersion: envelope.policyVersion,
      recordedOn: envelope.recordedOn,
      snapshot: envelope.snapshot as SourcingSnapshot,
    };
  } catch {
    return null;
  }
}

export function resolvePinnedWatchArchive(
  input: WatchArchiveRequest,
): WatchArchiveResolution {
  const pin = exactPin(input?.expected);
  const watch = decodeWatch(input?.watch);
  const current = input?.current;
  if (
    !pin ||
    !watch ||
    !current ||
    !id(current.scopeId) ||
    !id(current.snapshotId)
  )
    return hold("invalid-input");
  const asOf = current.report?.asOf;
  if (!utc(asOf)) return hold("invalid-input");
  if (current.report.mode !== "synthetic") return hold("not-offline-fixture");
  if (
    pin.scopeId !== current.scopeId ||
    watch.scopeId !== current.scopeId ||
    watch.snapshotId !== pin.snapshotId ||
    pin.snapshotId === current.snapshotId
  )
    return hold("unbound-request");
  if (watch.authorizedOn > asOf) return hold("authorization-not-known");

  const selected = selectSlot(input.registry, pin);
  if ("reason" in selected) return hold(selected.reason);
  if (
    createHash("sha256").update(selected.bytes, "utf8").digest("hex") !==
    pin.artifactSha256
  )
    return hold("archive-pin-mismatch");
  const artifact = decodeArtifact(selected.bytes);
  if (!artifact) return hold("invalid-archive");
  if (artifact.policyVersion !== pin.policyVersion)
    return hold("archive-policy-mismatch");

  const prior = artifact.snapshot;
  if (prior.scopeId !== pin.scopeId || prior.snapshotId !== pin.snapshotId)
    return hold("unbound-request");
  const priorAsOf = prior.report?.asOf;
  if (!utc(priorAsOf)) return hold("invalid-archive");
  if (prior.report.mode !== "synthetic") return hold("not-offline-fixture");
  if (
    priorAsOf > artifact.recordedOn ||
    artifact.recordedOn > watch.authorizedOn
  )
    return hold("archive-not-known-at-authorization");

  const comparison = compareSourcingSnapshots(prior, current);
  if (comparison.status !== "ok") return hold("comparison-unavailable");
  if (
    comparison.prior?.coverage !== "complete" ||
    comparison.current?.coverage !== "complete"
  )
    return hold("archive-coverage-limited");
  const compared = comparison.rows.find(({ id }) => id === watch.dedupeKey);
  const witness = compared?.before?.trigger.evidence.find(
    (entry) =>
      entry.sourceId === watch.anchor.sourceId &&
      entry.sha256 === watch.anchor.sha256 &&
      entry.locator === watch.anchor.locator,
  );
  if (!compared || !witness) return hold("watch-evidence-held");
  const queued = planSourcingAnalystQueue({
    current,
    comparison,
    watches: [watch],
    discoveryBudget: 0,
    followUpBudget: 1,
  });
  if (queued.status !== "ok" || queued.followUp.held.length)
    return hold("watch-evidence-held");
  const due = queued.followUp.selected[0];
  if (
    !due &&
    (queued.followUp.upcomingCount !== 1 ||
      queued.followUp.nextDueOn !== watch.dueOn)
  )
    return hold("watch-evidence-held");
  const notReobservedReason =
    compared.status === "not-reobserved" &&
    (compared.reason === "aged-out" ||
      compared.reason === "not-found-in-current-window")
      ? compared.reason
      : null;
  return {
    ...common,
    status: "bound",
    mode: "synthetic",
    origin: artifact.origin,
    disposition: due ? "due" : "upcoming",
    scopeId: current.scopeId,
    priorSnapshotId: prior.snapshotId,
    currentSnapshotId: current.snapshotId,
    priorAsOf,
    asOf,
    recordedOn: artifact.recordedOn,
    policyVersion: pin.policyVersion,
    artifactSha256: pin.artifactSha256,
    dedupeKey: compared.id,
    companyId: compared.companyId,
    anchorSourceId: witness.sourceId,
    anchorSha256: witness.sha256,
    authorizedOn: watch.authorizedOn,
    dueOn: watch.dueOn,
    evidenceStatus: notReobservedReason
      ? "historical-only"
      : "current-snapshot",
    notReobservedReason,
  };
}
