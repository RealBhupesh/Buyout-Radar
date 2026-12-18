/** Offline provenance, not an issuer attestation, signature, or trust grant. */
export type EvidenceLineagePurpose = "offline-review" | "real-pilot";
export type EvidenceLineageOrigin =
  "synthetic-fixture" | "offline-replay" | "operator-artifact" | "unknown";
interface EvidenceLineageBase {
  schemaVersion: 1;
  scopeId: string;
  /** Exact locally held artifact pin, not a signature or proof of origin. */
  artifactSha256: string;
  /** Only when independently supplied by the trusted local producer. */
  availableOn: string | null;
}
export interface ArtifactLineage extends EvidenceLineageBase {
  subject: "artifact";
  origin: "synthetic-fixture" | "operator-artifact";
}
interface SourceCaptureLineageBase extends EvidenceLineageBase {
  subject: "source-capture";
  sourceId: string;
  companyId: string;
  sourceUrl: string | null;
  availableOn: string;
  excerptSha256: string | null;
  policySha256: string | null;
  receiptSha256: string | null;
  capturedOn: string | null;
}
export interface OfflineReplayLineage extends SourceCaptureLineageBase {
  origin: "offline-replay";
  sourceUrl: string;
  policySha256: string;
  receiptSha256: string;
  capturedOn: string;
}
export interface OperatorSourceArtifactLineage extends SourceCaptureLineageBase {
  origin: "operator-artifact";
}
export type EvidenceLineageRecord =
  ArtifactLineage | OfflineReplayLineage | OperatorSourceArtifactLineage;

export interface EvidenceLineageContext {
  purpose: EvidenceLineagePurpose;
  /** Exact review cutoff; no wall clock is consulted. */
  asOf: string;
  /** Construct only from trusted local producer values; never copy from the claim. */
  expected: EvidenceLineageRecord;
}

type HeldReason =
  | "independent-verification-unavailable"
  | "invalid-expectation"
  | "lineage-missing"
  | "invalid-lineage"
  | "lineage-binding-mismatch"
  | "after-cutoff";

type ReviewReason =
  | "fixture-not-source-evidence"
  | "replay-not-authenticated"
  | "operator-artifact-not-authenticated";

interface AssessmentBase {
  schemaVersion: 1;
  purpose: EvidenceLineagePurpose | null;
  asOf: string | null;
  origin: EvidenceLineageOrigin;
  authenticity: "not-verified";
  realPilotEligible: false;
  boundary: string;
}
type VisibleBinding =
  | ArtifactLineage
  | Omit<OfflineReplayLineage, "sourceUrl">
  | Omit<OperatorSourceArtifactLineage, "sourceUrl">;
export type EvidenceLineageAssessment =
  | (AssessmentBase & {
      status: "offline-review-only";
      reason: ReviewReason;
      binding: VisibleBinding;
    })
  | (AssessmentBase & { status: "held"; reason: HeldReason; binding: null });

const boundary =
  "Local lineage metadata and exact pins only. Matching hashes and custody fields do not authenticate an issuer, document, asserted attestation, or event. Real pilot and live acquisition are not authorized.";
const shared = [
  "schemaVersion",
  "subject",
  "origin",
  "scopeId",
  "artifactSha256",
  "availableOn",
];
const captureFields = [
  ...shared,
  "sourceId",
  "companyId",
  "sourceUrl",
  "excerptSha256",
  "policySha256",
  "receiptSha256",
  "capturedOn",
];

function own(value: unknown, name: string): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const d = Object.getOwnPropertyDescriptor(value, name);
  return d?.enumerable && Object.hasOwn(d, "value") ? d.value : undefined;
}

function record(
  value: unknown,
  fields: readonly string[],
): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (
    (proto !== Object.prototype && proto !== null) ||
    Reflect.ownKeys(value).length !== fields.length
  )
    return null;
  const data: [string, unknown][] = [];
  for (const name of fields) {
    const found = own(value, name);
    if (found === undefined) return null;
    data.push([name, found]);
  }
  return Object.fromEntries(data);
}

function id(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 70 &&
    value.trim() === value &&
    /^[a-z0-9][a-z0-9-]{0,69}$/.test(value)
  );
}

function digest(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 64 &&
    /^[a-f0-9]{64}$/.test(value)
  );
}

function utc(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 24 || value.trim() !== value)
    return null;
  const m =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(
      value,
    );
  if (!m) return null;
  const canonical = m[1] + "." + (m[2] ?? "").padEnd(3, "0") + "Z";
  const checked = new Date(canonical);
  return Number.isFinite(checked.getTime()) &&
    checked.toISOString() === canonical
    ? canonical
    : null;
}

function fixedUrl(value: unknown): value is string {
  // Exact bound metadata only. No network, DNS, proof of identity, or URL output.
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    /[^\x21-\x7e]|\\/.test(value)
  )
    return false;
  const literal = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)$/.exec(value);
  if (
    !literal ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
      literal[1],
    )
  )
    return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.href === value &&
      parsed.hostname === literal[1] &&
      parsed.pathname === literal[2]
    );
  } catch {
    return false;
  }
}

function lineage(value: unknown): EvidenceLineageRecord | null {
  const subject = own(value, "subject");
  if (subject !== "artifact" && subject !== "source-capture") return null;
  const r = record(value, subject === "artifact" ? shared : captureFields);
  if (
    !r ||
    r.schemaVersion !== 1 ||
    !id(r.scopeId) ||
    !digest(r.artifactSha256)
  )
    return null;
  const availableOn = r.availableOn === null ? null : utc(r.availableOn);
  if (r.availableOn !== null && !availableOn) return null;
  if (subject === "artifact") {
    if (r.origin !== "synthetic-fixture" && r.origin !== "operator-artifact")
      return null;
    return {
      schemaVersion: 1,
      subject,
      origin: r.origin,
      scopeId: r.scopeId,
      artifactSha256: r.artifactSha256,
      availableOn,
    };
  }
  if (
    !availableOn ||
    !id(r.sourceId) ||
    !id(r.companyId) ||
    (r.sourceUrl !== null && !fixedUrl(r.sourceUrl)) ||
    (r.excerptSha256 !== null && !digest(r.excerptSha256)) ||
    (r.policySha256 !== null && !digest(r.policySha256)) ||
    (r.receiptSha256 !== null && !digest(r.receiptSha256))
  )
    return null;

  const capturedOn = r.capturedOn === null ? null : utc(r.capturedOn);
  if (
    (r.capturedOn !== null && !capturedOn) ||
    (capturedOn && capturedOn > availableOn)
  )
    return null;
  const core: SourceCaptureLineageBase = {
    schemaVersion: 1 as const,
    subject,
    scopeId: r.scopeId,
    sourceId: r.sourceId,
    companyId: r.companyId,
    sourceUrl: r.sourceUrl,
    artifactSha256: r.artifactSha256,
    excerptSha256: r.excerptSha256,
    policySha256: r.policySha256,
    receiptSha256: r.receiptSha256,
    capturedOn,
    availableOn,
  };
  if (r.origin === "offline-replay") {
    if (!r.sourceUrl || !r.policySha256 || !r.receiptSha256 || !capturedOn)
      return null;
    return {
      ...core,
      origin: r.origin,
      sourceUrl: r.sourceUrl,
      policySha256: r.policySha256,
      receiptSha256: r.receiptSha256,
      capturedOn,
    };
  }
  if (r.origin !== "operator-artifact") return null;
  return { ...core, origin: r.origin };
}

function redacted(record: EvidenceLineageRecord): VisibleBinding {
  if (record.subject === "artifact") return record;
  const { sourceUrl: _privateCoordinate, ...safe } = record;
  return safe;
}

/**
 * Assess exact, versioned local custody metadata against an independent expected
 * tuple. Matching declarations are eligible for OFFLINE review only. This lane
 * deliberately has no implementation hook for independent signature verification.
 */
export function assessEvidenceLineage(
  claim: unknown,
  context: EvidenceLineageContext,
): EvidenceLineageAssessment {
  const requested = own(context, "purpose");
  const purpose: EvidenceLineagePurpose | null =
    requested === "offline-review" || requested === "real-pilot"
      ? requested
      : null;
  const asOf = utc(own(context, "asOf"));
  const base: AssessmentBase = {
    schemaVersion: 1 as const,
    purpose,
    asOf,
    origin: "unknown" as const,
    authenticity: "not-verified" as const,
    realPilotEligible: false as const,
    boundary,
  };
  const held = (reason: HeldReason): EvidenceLineageAssessment => ({
    ...base,
    status: "held",
    reason,
    binding: null,
  });

  // Even deliberately asserted, signed-looking, or malformed claims cannot
  // enter a real pilot. Do not read the claim or expected signer fields here.
  if (purpose === "real-pilot")
    return held("independent-verification-unavailable");

  const request = record(context, ["purpose", "asOf", "expected"]);
  if (!request || purpose !== "offline-review" || !asOf)
    return held("invalid-expectation");
  const expected = lineage(request.expected);
  if (!expected) return held("invalid-expectation");
  if (claim === null || claim === undefined) return held("lineage-missing");
  const exact = lineage(claim);
  if (!exact) return held("invalid-lineage");
  // Both structures have already been projected into identical field order;
  // this binds origin, subject, source coordinates, pins, and custody times.
  if (JSON.stringify(exact) !== JSON.stringify(expected))
    return held("lineage-binding-mismatch");
  if (exact.availableOn && exact.availableOn > asOf)
    return held("after-cutoff");

  const reason: ReviewReason =
    exact.origin === "synthetic-fixture"
      ? "fixture-not-source-evidence"
      : exact.origin === "offline-replay"
        ? "replay-not-authenticated"
        : "operator-artifact-not-authenticated";
  return {
    ...base,
    status: "offline-review-only",
    reason,
    origin: exact.origin,
    binding: redacted(exact),
  };
}
