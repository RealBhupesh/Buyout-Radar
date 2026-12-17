import { createHash } from "node:crypto";
import type { ResearchWorkflowReport } from "./workflow.ts";

type Claim = ResearchWorkflowReport["claims"][number];
type Metric = Claim["metric"];

export interface EvidenceSnapshot {
  schemaVersion: 1;
  /** Copy from the trusted request that produced this report. */
  scope: {
    companyId: string;
    mode: "synthetic" | "filing";
    basis: "Standalone" | "Consolidated";
  };
  report: ResearchWorkflowReport;
}

export type ReviewCode =
  | "invalid_prior_pin"
  | "invalid_prior_snapshot"
  | "prior_snapshot_hash_mismatch"
  | "invalid_current_snapshot"
  | "prior_citation_fiscal_year_mismatch"
  | "prior_citation_pdf_page_mismatch"
  | "prior_citation_cell_reused"
  | "scope_changed"
  | "report_status_changed"
  | "fiscal_year_scope_changed"
  | "claim_missing"
  | "claim_added"
  | "verification_status_changed"
  | "verification_reason_changed"
  | "current_claim_unverified"
  | "current_source_hash_mismatch"
  | "source_hash_changed"
  | "source_locator_changed"
  | "citation_fiscal_year_mismatch"
  | "citation_pdf_page_mismatch"
  | "citation_cell_reused"
  | "amount_changed";

interface EvidenceChange {
  code: ReviewCode;
  metric?: Metric;
  year?: number;
  fields?: string[];
  priorYears?: number[];
  currentYears?: number[];
  priorStatus?: string;
  currentStatus?: string;
  priorReason?: Claim["reason"];
  currentReason?: Claim["reason"];
}

export interface EvidenceComparison {
  status: "unchanged" | "review_required";
  humanReviewRequired: boolean;
  priorSnapshotSha256: string | null;
  currentSnapshotSha256: string | null;
  issues: EvidenceChange[];
}

const maxBytes = 128_000;
const hash = /^[a-f0-9]{64}$/;
const statuses = ["verified", "abstained", "review"] as const;
const scopeKeys = ["companyId", "mode", "basis"] as const;
const locatorKeys = [
  "sourceId",
  "kind",
  "url",
  "pdfPage",
  "printedPage",
  "header",
  "row",
] as const;

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function boundedJson(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxBytes &&
    Buffer.byteLength(value, "utf8") <= maxBytes
  );
}

function text(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" && value.length > 0 && value.length <= maxLength
  );
}

function number(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function fiscalHeaderYear(header: string): number | null {
  const match = /^(\d{4})[-–](\d{2})$/.exec(header);
  const end = match ? Number(match[1]) + 1 : 0;
  return match && end % 100 === Number(match[2]) ? end : null;
}

function validCitation(
  value: unknown,
  mode: EvidenceSnapshot["scope"]["mode"],
): boolean {
  if (
    !object(value) ||
    !text(value.sourceId, 100) ||
    typeof value.sha256 !== "string" ||
    !hash.test(value.sha256) ||
    !number(value.pdfPage) ||
    !Number.isSafeInteger(value.pdfPage) ||
    value.pdfPage < 1 ||
    !text(value.printedPage, 60) ||
    !text(value.header, 12) ||
    fiscalHeaderYear(value.header) === null ||
    !text(value.row, 200)
  )
    return false;
  if (mode === "synthetic")
    return value.kind === "synthetic" && value.url === null;
  if (value.kind !== "official-filing" || !text(value.url, 2048)) return false;
  try {
    const url = new URL(value.url);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** The parsed URL is recorded metadata, never resolved or read here. */
function citationPdfPageMismatch(citation: Claim["citation"]): boolean {
  if (citation?.kind !== "official-filing" || !citation.url) return false;
  const fragment = new URL(citation.url).hash;
  // An empty fragment names only the document. Any explicit target must
  // match the recorded physical PDF page, not the printed page label.
  return fragment !== "" && fragment !== `#page=${citation.pdfPage}`;
}

function validClaim(
  value: unknown,
  mode: EvidenceSnapshot["scope"]["mode"],
): value is Claim {
  if (
    !object(value) ||
    (value.metric !== "pat" && value.metric !== "revenue") ||
    !number(value.year) ||
    !Number.isSafeInteger(value.year) ||
    value.year < 1900 ||
    value.year > 2100 ||
    !statuses.some((status) => status === value.status) ||
    !text(value.reason, 100) ||
    !/^[a-z][a-z_]+$/.test(value.reason) ||
    (value.citation !== undefined && !validCitation(value.citation, mode))
  )
    return false;
  if (value.status !== "verified") {
    return (
      value.amount === undefined && value.reason !== "matched_reviewed_cell"
    );
  }
  return (
    value.reason === "matched_reviewed_cell" &&
    value.citation !== undefined &&
    object(value.amount) &&
    number(value.amount.raw) &&
    number(value.amount.crore) &&
    (value.amount.unit === "INR crore" || value.amount.unit === "INR lakh") &&
    value.amount.crore ===
      value.amount.raw / (value.amount.unit === "INR lakh" ? 100 : 1)
  );
}

const identity = (claim: Claim) => claim.metric + ":" + claim.year;

function parseSnapshot(json: string): EvidenceSnapshot | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (
    !object(value) ||
    value.schemaVersion !== 1 ||
    !object(value.scope) ||
    !object(value.report)
  )
    return null;
  const { scope, report } = value;
  if (
    !text(scope.companyId, 70) ||
    !/^[a-z0-9][a-z0-9-]{0,69}$/.test(scope.companyId) ||
    (scope.mode !== "synthetic" && scope.mode !== "filing") ||
    (scope.basis !== "Standalone" && scope.basis !== "Consolidated") ||
    report.mode !== scope.mode ||
    !text(report.boundary, 1000) ||
    !Array.isArray(report.trace) ||
    report.trace.length < 1 ||
    report.trace.length > 8 ||
    !Array.isArray(report.claims) ||
    report.claims.length < 1 ||
    report.claims.length > 10
  )
    return null;
  const mode = scope.mode;
  if (!report.claims.every((claim: unknown) => validClaim(claim, mode)))
    return null;
  const claims = report.claims as Claim[];
  const verified = claims.filter((claim) => claim.status === "verified").length;
  const expectedStatus = claims.some((claim) => claim.status === "review")
    ? "review"
    : verified === claims.length
      ? "answered"
      : verified > 0
        ? "partial"
        : "abstained";
  if (
    new Set(claims.map(identity)).size !== claims.length ||
    report.status !== expectedStatus
  )
    return null;
  return value as unknown as EvidenceSnapshot;
}

function exactHash(json: string): string {
  return createHash("sha256").update(json, "utf8").digest("hex");
}

function makeResult(
  issues: EvidenceChange[],
  priorSnapshotSha256: string | null = null,
  currentSnapshotSha256: string | null = null,
): EvidenceComparison {
  return {
    status: issues.length ? "review_required" : "unchanged",
    humanReviewRequired: issues.length > 0,
    priorSnapshotSha256,
    currentSnapshotSha256,
    issues,
  };
}

const claimKey = (claim: Claim) => ({ metric: claim.metric, year: claim.year });

function reusedVerifiedCells(claims: readonly Claim[]): Claim[] {
  const byCell = new Map<string, Claim[]>();
  for (const claim of claims) {
    const citation = claim.citation;
    if (claim.status !== "verified" || !citation) continue;
    // Revenue and PAT are separate reported cells. Use immutable bytes, not
    // the document ID or link, so an alias cannot conceal cell reuse. Fiscal
    // columns keep observations for different years separate.
    const cell = JSON.stringify([
      citation.sha256,
      citation.pdfPage,
      citation.row.trim().replace(/\s+/g, " ").toLowerCase(),
      fiscalHeaderYear(citation.header),
    ]);
    const owners = byCell.get(cell) ?? [];
    owners.push(claim);
    byCell.set(cell, owners);
  }
  return [...byCell.values()]
    .filter((owners) => owners.length > 1)
    .flat()
    .sort((a, b) => identity(a).localeCompare(identity(b)));
}

/**
 * Pure comparison: exact JSON bytes are pinned separately, never rewritten.
 * It cannot tell whether an issuer changed a PDF that has not been rechecked.
 */
export function compareResearchEvidence(input: unknown): EvidenceComparison {
  if (
    !object(input) ||
    typeof input.priorSha256 !== "string" ||
    !hash.test(input.priorSha256)
  )
    return makeResult([{ code: "invalid_prior_pin" }]);
  if (!boundedJson(input.priorJson))
    return makeResult([{ code: "invalid_prior_snapshot" }]);
  const priorHash = exactHash(input.priorJson);
  if (priorHash !== input.priorSha256)
    return makeResult([{ code: "prior_snapshot_hash_mismatch" }], priorHash);

  const baseline = parseSnapshot(input.priorJson);
  if (!baseline)
    return makeResult([{ code: "invalid_prior_snapshot" }], priorHash);
  const priorBadYear = baseline.report.claims.find(
    (claim) =>
      claim.citation && fiscalHeaderYear(claim.citation.header) !== claim.year,
  );
  if (priorBadYear)
    return makeResult(
      [
        {
          code: "prior_citation_fiscal_year_mismatch",
          ...claimKey(priorBadYear),
        },
      ],
      priorHash,
    );

  const priorBadPage = baseline.report.claims.find((claim) =>
    citationPdfPageMismatch(claim.citation),
  );
  if (priorBadPage)
    return makeResult(
      [
        {
          code: "prior_citation_pdf_page_mismatch",
          ...claimKey(priorBadPage),
        },
      ],
      priorHash,
    );

  const priorReused = reusedVerifiedCells(baseline.report.claims);
  if (priorReused.length)
    return makeResult(
      priorReused.map((claim) => ({
        code: "prior_citation_cell_reused",
        ...claimKey(claim),
      })),
      priorHash,
    );

  if (!boundedJson(input.currentJson))
    return makeResult([{ code: "invalid_current_snapshot" }], priorHash);
  const currentHash = exactHash(input.currentJson);
  const candidate = parseSnapshot(input.currentJson);
  if (!candidate)
    return makeResult(
      [{ code: "invalid_current_snapshot" }],
      priorHash,
      currentHash,
    );
  const scope = scopeKeys.filter(
    (key) => baseline.scope[key] !== candidate.scope[key],
  );
  if (scope.length)
    return makeResult(
      [{ code: "scope_changed", fields: scope }],
      priorHash,
      currentHash,
    );

  const issues: EvidenceChange[] = [];
  if (baseline.report.status !== candidate.report.status)
    issues.push({
      code: "report_status_changed",
      priorStatus: baseline.report.status,
      currentStatus: candidate.report.status,
    });
  for (const metric of ["revenue", "pat"] as const) {
    const getYears = (claims: Claim[]) =>
      claims
        .filter((item) => item.metric === metric)
        .map((item) => item.year)
        .sort((a, b) => a - b);
    const priorYears = getYears(baseline.report.claims);
    const currentYears = getYears(candidate.report.claims);
    if (
      priorYears.length &&
      currentYears.length &&
      priorYears.join() !== currentYears.join()
    )
      issues.push({
        code: "fiscal_year_scope_changed",
        metric,
        priorYears,
        currentYears,
      });
  }

  const previousClaims = new Map(
    baseline.report.claims.map((claim) => [identity(claim), claim]),
  );
  const currentClaims = new Map(
    candidate.report.claims.map((claim) => [identity(claim), claim]),
  );
  const currentReused = new Set(
    reusedVerifiedCells(candidate.report.claims).map(identity),
  );
  const keys = [
    ...new Set([...previousClaims.keys(), ...currentClaims.keys()]),
  ].sort();
  for (const key of keys) {
    const previous = previousClaims.get(key);
    const current = currentClaims.get(key);
    if (!current && previous) {
      issues.push({ code: "claim_missing", ...claimKey(previous) });
      continue;
    }
    if (!current) continue;
    const scope = claimKey(current);
    if (
      current.citation &&
      fiscalHeaderYear(current.citation.header) !== current.year
    )
      issues.push({ code: "citation_fiscal_year_mismatch", ...scope });
    if (citationPdfPageMismatch(current.citation))
      issues.push({ code: "citation_pdf_page_mismatch", ...scope });
    if (currentReused.has(key))
      issues.push({ code: "citation_cell_reused", ...scope });
    if (current.status !== "verified")
      issues.push({
        code:
          current.reason === "filing_fingerprint_mismatch"
            ? "current_source_hash_mismatch"
            : "current_claim_unverified",
        currentStatus: current.status,
        currentReason: current.reason,
        ...scope,
      });
    if (!previous) {
      issues.push({ code: "claim_added", ...scope });
      continue;
    }
    if (previous.status !== current.status)
      issues.push({
        code: "verification_status_changed",
        priorStatus: previous.status,
        currentStatus: current.status,
        ...scope,
      });
    if (previous.reason !== current.reason)
      issues.push({
        code: "verification_reason_changed",
        priorReason: previous.reason,
        currentReason: current.reason,
        ...scope,
      });
    if (previous.citation && current.citation) {
      if (previous.citation.sha256 !== current.citation.sha256)
        issues.push({ code: "source_hash_changed", ...scope });
      const before = previous.citation;
      const after = current.citation;
      const fields = locatorKeys.filter((name) => before[name] !== after[name]);
      if (fields.length)
        issues.push({ code: "source_locator_changed", fields, ...scope });
    } else if (Boolean(previous.citation) !== Boolean(current.citation)) {
      issues.push({
        code: "source_locator_changed",
        fields: ["citation"],
        ...scope,
      });
    }
    if (previous.amount && current.amount) {
      const before = previous.amount;
      const after = current.amount;
      const fields = (["raw", "unit", "crore"] as const).filter(
        (name) => before[name] !== after[name],
      );
      if (fields.length)
        issues.push({ code: "amount_changed", fields, ...scope });
    }
  }

  return makeResult(issues, priorHash, currentHash);
}
