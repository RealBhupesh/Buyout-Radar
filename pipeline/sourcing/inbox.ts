import { createHash } from "node:crypto";
import { compareSourcingSnapshots } from "./compare-snapshots.ts";
import { intakeSourcingPacket } from "./intake.ts";

type Comparison = ReturnType<typeof compareSourcingSnapshots>;
type Intake = ReturnType<typeof intakeSourcingPacket>;
type Side = Pick<Intake, "status" | "diagnostics" | "counts"> & {
  snapshotId: string;
  label: string;
};

export type PreparedSourcingInbox =
  | {
      status: "invalid-inbox";
      issue: "invalid-inbox-shape" | "packet-not-admitted";
      prior: Side | null;
      current: Side | null;
      comparison: null;
      decisions: [];
    }
  | {
      status: "ok" | "review-required";
      issue: string | null;
      prior: Side;
      current: Side;
      comparison: Comparison;
      decisions: readonly unknown[];
    };

const slug = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);

function strictRecord(
  value: unknown,
  required: string[],
  optional: string[] = [],
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  const keys = Reflect.ownKeys(value);
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (
    keys.some(
      (key) =>
        typeof key !== "string" ||
        (!required.includes(key) && !optional.includes(key)),
    ) ||
    required.some((key) => !Object.hasOwn(descriptors, key)) ||
    keys.some((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return !descriptor?.enumerable || !Object.hasOwn(descriptor, "value");
    })
  )
    return null;
  return Object.fromEntries(
    keys.map((key) => [
      key,
      Object.getOwnPropertyDescriptor(value, key)?.value,
    ]),
  ) as Record<string, unknown>;
}

const side = (scopeId: string, label: string, value: Intake): Side => {
  // Bind choices to what was actually admitted/reviewed, not to a reusable
  // human label or raw untrusted input. Excerpts are not in the report.
  const snapshotId = createHash("sha256")
    .update(
      JSON.stringify([
        scopeId,
        label,
        value.status,
        value.report,
        value.counts,
        value.diagnostics,
      ]),
    )
    .digest("hex");
  return {
    snapshotId,
    label,
    status: value.status,
    diagnostics: value.diagnostics,
    counts: value.counts,
  };
};

export function prepareSourcingInbox(
  input: unknown,
  options: { allowedHosts?: readonly string[] } = {},
): PreparedSourcingInbox {
  const invalidShape = () => ({
    status: "invalid-inbox" as const,
    issue: "invalid-inbox-shape" as const,
    prior: null,
    current: null,
    comparison: null,
    decisions: [] as [],
  });
  const envelope = strictRecord(
    input,
    ["schemaVersion", "scopeId", "prior", "current"],
    ["decisions"],
  );
  if (!envelope || envelope.schemaVersion !== 1 || !slug(envelope.scopeId))
    return invalidShape();
  const old = strictRecord(envelope.prior, ["snapshotId", "packet"]);
  const next = strictRecord(envelope.current, ["snapshotId", "packet"]);
  const decisions = Object.hasOwn(envelope, "decisions")
    ? envelope.decisions
    : [];
  if (
    !old ||
    !next ||
    !slug(old.snapshotId) ||
    !slug(next.snapshotId) ||
    old.snapshotId === next.snapshotId ||
    !Array.isArray(decisions) ||
    decisions.length > 200
  )
    return invalidShape();
  // Do not promote operator decisions to trusted application state. The
  // shortlist exporter alone validates and binds them to the current snapshot.
  const oldPacket = intakeSourcingPacket(old.packet, options);
  const newPacket = intakeSourcingPacket(next.packet, options);
  const prior = side(envelope.scopeId, old.snapshotId, oldPacket);
  const current = side(envelope.scopeId, next.snapshotId, newPacket);
  if (
    !oldPacket.report ||
    !newPacket.report ||
    oldPacket.status === "invalid-packet" ||
    newPacket.status === "invalid-packet"
  )
    return {
      status: "invalid-inbox",
      issue: "packet-not-admitted",
      prior,
      current,
      comparison: null,
      decisions: [],
    };
  const comparison = compareSourcingSnapshots(
    {
      snapshotId: prior.snapshotId,
      scopeId: envelope.scopeId,
      intakeStatus: oldPacket.status,
      report: oldPacket.report,
    },
    {
      snapshotId: current.snapshotId,
      scopeId: envelope.scopeId,
      intakeStatus: newPacket.status,
      report: newPacket.report,
    },
  );
  const needsReview =
    comparison.status !== "ok" ||
    oldPacket.status === "partial" ||
    newPacket.status === "partial" ||
    comparison.rows.some(
      (row) => row.status === "review" || row.status === "not-visible-in-slice",
    );
  return {
    status: needsReview ? "review-required" : "ok",
    issue: comparison.issue,
    prior,
    current,
    comparison,
    decisions,
  };
}
