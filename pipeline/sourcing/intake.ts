import {
  rankSourcingSignals,
  type SourcingKind,
  type SourcingReport,
  type SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";
import {
  validatePacketSource,
  type PacketSource,
} from "./packet-provenance.ts";

type Mode = "synthetic" | "filing";
export interface SourcingPacketOptions {
  /** Operator-provided policy, never accepted from the untrusted packet. */
  allowedHosts?: readonly string[];
}
export interface SourcingPacketIntake {
  status: "ok" | "partial" | "invalid-packet";
  mode: Mode | null;
  report: SourcingReport | null;
  diagnostics: {
    scope: "packet" | "source" | "observation";
    /** Zero-based index within the corresponding input array, not a rank. */
    index: number | null;
    id: string | null;
    reason: string;
  }[];
  counts: {
    sources: number;
    sourceAccepted: number;
    observations: number;
    observationAccepted: number;
  };
}

const maxSources = 100;
const maxObservations = 1000;
const envelopeFields = [
  "schemaVersion",
  "mode",
  "asOf",
  "lookbackDays",
  "sources",
  "observations",
];
const observationFields = [
  "companyId",
  "eventId",
  "kind",
  "eventOn",
  "availableOn",
  "sourceId",
  "locator",
];
const kinds = new Set<SourcingKind>([
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
]);

function record(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const own = Reflect.ownKeys(value);
  const fields = Object.getOwnPropertyDescriptors(value);
  if (
    own.some(
      (key) =>
        typeof key !== "string" ||
        !fields[key]?.enumerable ||
        !Object.hasOwn(fields[key], "value"),
    )
  )
    return null;
  return Object.fromEntries(
    own.map((key) => [key, fields[key as string].value]),
  );
}
function claimedSourceKey(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  // Still detect an ambiguous source ID on an otherwise invalid source record,
  // but never invoke an accessor to recover it.
  return sourceKey(Object.getOwnPropertyDescriptor(value, "sourceId")?.value);
}
function exactFields(
  value: Record<string, unknown>,
  fields: readonly string[],
) {
  return (
    Object.keys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
  );
}
function sourceKey(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 80) return null;
  const candidate = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,69}$/.test(candidate) ? candidate : null;
}
function locatorText(value: unknown): string | null {
  return typeof value === "string" &&
    value.length <= 220 &&
    !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\uD800-\uDFFF]/u.test(value)
    ? value.trim().replace(/\s+/g, " ") || null
    : null;
}
function instant(value: unknown, hasTime: boolean) {
  if (typeof value !== "string" || value.length > 24 || value.trim() !== value)
    return null;
  const m =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\d)(?:T(\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z)?$/.exec(
      value,
    );
  if (!m || (hasTime && !m[2])) return null;
  const iso =
    m[1] + "T" + (m[2] ?? "00:00:00") + "." + (m[3] ?? "").padEnd(3, "0") + "Z";
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString() === iso
    ? iso
    : null;
}
function trustedHosts(value: unknown): string[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) return null;
  const hosts: string[] = [];
  for (const host of value) {
    if (typeof host !== "string" || host.length > 253) return null;
    const canonical = host.toLowerCase();
    if (
      canonical.trim() !== canonical ||
      !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
        canonical,
      )
    )
      return null;
    hosts.push(canonical);
  }
  return [...new Set(hosts)].sort();
}

/**
 * Join a bounded, explicit packet to the deterministic, read-only ranker.
 * Validates exact supplied excerpts, not the truth or completeness of a filing.
 * No fetching or loading occurs here; no excerpt is copied to the returned report.
 */
export function intakeSourcingPacket(
  input: unknown,
  options: SourcingPacketOptions = {},
): SourcingPacketIntake {
  const packet = record(input);
  const mode =
    packet?.mode === "synthetic" || packet?.mode === "filing"
      ? packet.mode
      : null;
  const diagnostics: SourcingPacketIntake["diagnostics"] = [];
  const counts = {
    sources: Array.isArray(packet?.sources) ? packet.sources.length : 0,
    sourceAccepted: 0,
    observations: Array.isArray(packet?.observations)
      ? packet.observations.length
      : 0,
    observationAccepted: 0,
  };
  const invalid = (reason: string): SourcingPacketIntake => ({
    status: "invalid-packet",
    mode,
    report: null,
    counts,
    diagnostics: [{ scope: "packet", index: null, id: null, reason }],
  });

  if (
    !packet ||
    !exactFields(packet, envelopeFields) ||
    !mode ||
    packet.schemaVersion !== 1
  )
    return invalid("invalid-envelope");
  const policy = record(options);
  const allowedHosts = policy && trustedHosts(policy.allowedHosts);
  if (!allowedHosts) return invalid("invalid-host-policy");
  if (mode === "filing" && !allowedHosts.length)
    return invalid("filing-host-policy-required");
  if (
    !Array.isArray(packet.sources) ||
    !Array.isArray(packet.observations) ||
    counts.sources > maxSources ||
    counts.observations > maxObservations
  )
    return invalid("packet-row-limit");
  const asOf = instant(packet.asOf, false);
  const lookbackDays = packet.lookbackDays;
  if (
    !asOf ||
    typeof lookbackDays !== "number" ||
    !Number.isInteger(lookbackDays) ||
    lookbackDays < 1 ||
    lookbackDays > 366
  )
    return invalid("invalid-cutoff-or-lookback");

  // Never pick one of multiple source definitions. Even a bad second row with
  // the same canonical key makes a sourceId-only reference ambiguous.
  const frequency = new Map<string, number>();
  for (const inputSource of packet.sources) {
    const key = claimedSourceKey(inputSource);
    if (key) frequency.set(key, (frequency.get(key) ?? 0) + 1);
  }

  const accepted = new Map<string, PacketSource>();
  for (const [index, inputSource] of packet.sources.entries()) {
    const raw = record(inputSource);
    const key = claimedSourceKey(inputSource);
    const reject = (reason: string) =>
      diagnostics.push({ scope: "source", index, id: key, reason });
    if (key && frequency.get(key)! > 1) {
      reject("duplicate-source-id");
      continue;
    }
    const checked = validatePacketSource(inputSource, { mode, allowedHosts });
    if (!checked.ok) {
      reject(checked.reason);
      continue;
    }
    const publishedOn = instant(raw?.publishedOn, mode === "filing");
    if (!publishedOn) {
      reject("invalid-source-publication-time");
      continue;
    }
    accepted.set(checked.source.sourceId, { ...checked.source, publishedOn });
  }
  counts.sourceAccepted = accepted.size;

  const prepared: { signal: SourcingSignal; index: number }[] = [];
  const held = new Set<string>();
  const eventKey = (companyId: string, eventId: string) =>
    companyId + "/" + eventId;
  for (const [index, inputObservation] of packet.observations.entries()) {
    const row = record(inputObservation);
    const eventId = sourceKey(row?.eventId);
    const companyId = sourceKey(row?.companyId);
    const availableOn = instant(row?.availableOn, mode === "filing");
    const reject = (reason: string) => {
      diagnostics.push({ scope: "observation", index, id: eventId, reason });
      // A known-but-unusable sibling can mask a conflicting assertion.
      // Do not use a future or unreadably timed rejection as historical evidence.
      if (companyId && eventId && availableOn && availableOn <= asOf)
        held.add(eventKey(companyId, eventId));
    };
    if (!row || !exactFields(row, observationFields)) {
      reject("invalid-observation-shape");
      continue;
    }
    const sourceId = sourceKey(row.sourceId);
    const locator = locatorText(row.locator);
    const kind = row.kind as SourcingKind;
    if (!companyId || !eventId || !sourceId || !locator || !kinds.has(kind)) {
      reject("invalid-observation-fields");
      continue;
    }
    const source = accepted.get(sourceId);
    if (!source) {
      reject(
        frequency.has(sourceId)
          ? "unusable-source-reference"
          : "missing-source-reference",
      );
      continue;
    }
    const eventOn = instant(row.eventOn, false);
    if (!eventOn || !availableOn) {
      reject("invalid-observation-time");
      continue;
    }
    if (eventOn > source.publishedOn || source.publishedOn > availableOn) {
      reject("invalid-observation-chronology");
      continue;
    }
    const {
      sourceId: canonicalId,
      title,
      kind: sourceKind,
      sha256,
      url,
      publishedOn,
    } = source;
    prepared.push({
      index,
      signal: {
        companyId,
        eventId,
        kind,
        eventOn,
        publishedOn,
        availableOn,
        evidence: {
          sourceId: canonicalId,
          kind: sourceKind,
          title,
          sha256,
          locator,
          url,
        },
      },
    });
  }
  const signals: SourcingSignal[] = [];
  for (const { index, signal } of prepared) {
    if (
      signal.availableOn <= asOf &&
      held.has(eventKey(signal.companyId, signal.eventId))
    ) {
      diagnostics.push({
        scope: "observation",
        index,
        id: signal.eventId,
        reason: "event-has-unusable-witness",
      });
    } else {
      signals.push(signal);
    }
  }
  // Source diagnostics precede observations, then follow each input's index.
  diagnostics.sort((a, b) =>
    a.scope === b.scope
      ? (a.index ?? -1) - (b.index ?? -1)
      : a.scope === "source"
        ? -1
        : 1,
  );
  const report = rankSourcingSignals(asOf, signals, { mode, lookbackDays });
  if (report.status !== "ok") return invalid("ranking-rejected-packet");
  counts.observationAccepted = signals.length - report.counts.invalid;
  if (report.counts.invalid)
    diagnostics.push({
      scope: "packet",
      index: null,
      id: null,
      reason: "ranking-rejected-observation",
    });
  return {
    status: diagnostics.length ? "partial" : "ok",
    mode,
    report,
    diagnostics,
    counts,
  };
}
