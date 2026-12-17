import {
  planOfflineCollection,
  type ApprovedCollectionSource,
  type CollectionHoldReason,
} from "./collection-policy.ts";

type Provenance = "synthetic" | "offline-replay";
type Visibility = "complete" | "partial" | "bounded" | "unknown";
type Eligibility = "eligible" | "held" | "not-eligible";

export interface ExpectedCoverageSource {
  sourceId: string;
  freshnessHours: number;
}
/** Trusted projection of validated local evidence/receipt metadata, not a raw feed input. */
export interface SourceCoverageObservation {
  sourceId: string;
  companyId: string;
  sourceUrl: string;
  policySha256: string;
  provenance: Provenance;
  /** When evidence was actually available to this review, not the fetch clock. */
  availableOn: string;
  /** An exact publication instant, or null. Never expand a date-only label to midnight. */
  publishedOn: string | null;
  eligibility: Eligibility;
  /** Pins an observed witness; a held attempt without evidence can leave it null. */
  evidenceSha256: string | null;
}
export interface SourceCoverageInput {
  scopeId: string;
  asOf: string;
  provenance: Provenance;
  visibility: Visibility;
  /** The only denominator; no sources are inferred from observed rows or the market. */
  expected: readonly ExpectedCoverageSource[];
  observations: readonly SourceCoverageObservation[];
}
type Status =
  | "fresh"
  | "stale"
  | "late"
  | "held"
  | "not-eligible"
  | "missing"
  | "not-visible-in-slice";
type Reason =
  | "within-freshness-horizon"
  | "publication-outside-freshness-horizon"
  | "available-after-freshness-horizon"
  | "publication-time-unknown"
  | "invalid-source-observation"
  | "source-identity-mismatch"
  | "observation-policy-mismatch"
  | "conflicting-observations"
  | "observation-held"
  | "observation-not-eligible"
  | "no-observation-by-cutoff"
  | "incomplete-input-visibility"
  | CollectionHoldReason;

export interface SourceCoverageRow {
  sourceId: string;
  companyId: string | null;
  policySha256: string | null;
  freshnessHours: number;
  status: Status;
  reason: Reason;
  latest: {
    publishedOn: string | null;
    /** First known eligible arrival of this pin, even if it was later re-read. */
    availableOn: string;
    lastObservedOn: string;
    evidenceSha256: string | null;
    eligibility: Eligibility;
  } | null;
  /** Exclusion counter only; later timestamps/evidence never enter the row summary. */
  ignoredAfterCutoff: number;
}
export interface SourceCoverageSummary {
  status: "ready" | "review-required" | "invalid";
  issue:
    | "invalid-input"
    | "invalid-registry"
    | "no-expected-sources"
    | "coverage-incomplete"
    | null;
  scopeId: string | null;
  asOf: string | null;
  provenance: Provenance | null;
  visibility: Visibility | null;
  rows: SourceCoverageRow[];
  counts: {
    requested: number;
    /** Explicit requested IDs whose approved policies are current at the cutoff. */
    expected: number;
    fresh: number;
    stale: number;
    late: number;
    held: number;
    notEligible: number;
    missing: number;
    notVisible: number;
    ignoredAfterCutoff: number;
    outOfScopeObservations: number;
    invalidObservations: number;
  };
  boundary: string;
}

const maxExpected = 64;
const maxObservations = 1000;
const hour = 3_600_000;
const boundary =
  "Only the explicitly expected source IDs in the declared offline scope. This is not market coverage, proof of publisher authenticity, or verification of a deal. Cutoff exclusions are an audit count, not evidence or a readiness signal.";
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 70 &&
  value === value.trim() &&
  /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);
const sha = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 64 &&
  /^[a-f0-9]{64}$/.test(value);

function field(value: unknown, name: string) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    return undefined;
  const desc = Object.getOwnPropertyDescriptor(value, name);
  return desc?.enumerable && Object.hasOwn(desc, "value")
    ? desc.value
    : undefined;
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
  const rows: [string, unknown][] = [];
  for (const name of fields) {
    const valueAt = field(value, name);
    if (valueAt === undefined) return null;
    rows.push([name, valueAt]);
  }
  return Object.fromEntries(rows);
}

function instant(x: unknown) {
  if (typeof x !== "string" || x.length > 24 || x !== x.trim()) return null;
  const m =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(
      x,
    );
  if (!m) return null;
  const iso = m[1] + "." + (m[2] ?? "").padEnd(3, "0") + "Z";
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) && d.toISOString() === iso ? iso : null;
}

type Known = {
  availableOn: string;
  publishedOn: string | null;
  evidenceSha256: string | null;
  eligibility: Eligibility;
};
type Book = {
  expected: ExpectedCoverageSource;
  policy: ReturnType<typeof planOfflineCollection>;
  companyId: string | null;
  events: Known[];
  problems: Set<Reason>;
  ignoredAfterCutoff: number;
};

const heldReasonPriority: readonly Reason[] = [
  "source-identity-mismatch",
  "observation-policy-mismatch",
  "invalid-source-observation",
  "conflicting-observations",
];

function compareLatest(a: Known, b: Known) {
  return (
    cmp(b.availableOn, a.availableOn) ||
    cmp(b.publishedOn ?? "", a.publishedOn ?? "") ||
    cmp(a.evidenceSha256 ?? "", b.evidenceSha256 ?? "") ||
    cmp(a.eligibility, b.eligibility)
  );
}

function summarizeRow(
  book: Book,
  cutoff: string,
  visibility: Visibility,
): SourceCoverageRow {
  const row = (
    status: Status,
    reason: Reason,
    latest: SourceCoverageRow["latest"] = null,
  ): SourceCoverageRow => ({
    sourceId: book.expected.sourceId,
    companyId: book.companyId,
    policySha256:
      book.policy.status === "ready" ? book.policy.source.policySha256 : null,
    freshnessHours: book.expected.freshnessHours,
    status,
    reason,
    latest,
    ignoredAfterCutoff: book.ignoredAfterCutoff,
  });
  if (book.policy.status === "held") {
    const reason = book.policy.reason;
    return row(
      reason === "unknown-source" ||
        reason === "approval-not-granted" ||
        reason === "approval-not-current" ||
        reason === "robots-not-allowed" ||
        reason === "robots-not-current"
        ? "not-eligible"
        : "held",
      reason,
    );
  }
  const problem = heldReasonPriority.find((reason) =>
    book.problems.has(reason),
  );
  if (problem) return row("held", problem);
  if (!book.events.length)
    return visibility === "complete"
      ? row("missing", "no-observation-by-cutoff")
      : row("not-visible-in-slice", "incomplete-input-visibility");

  const publishedForPin = new Map<string, string | null>();
  for (const e of book.events) {
    if (e.evidenceSha256 === null || e.eligibility !== "eligible") continue;
    const pin = e.evidenceSha256;
    if (publishedForPin.has(pin) && publishedForPin.get(pin) !== e.publishedOn)
      return row("held", "conflicting-observations");
    publishedForPin.set(pin, e.publishedOn);
  }
  const sorted = [...book.events].sort(compareLatest);
  let newest = sorted[0];
  if (
    sorted.some(
      (e) =>
        e.availableOn === newest.availableOn &&
        e.eligibility !== newest.eligibility,
    )
  )
    return row("held", "conflicting-observations");

  // A recent reread of an older document cannot replace a later publication
  // that is still known eligible. A hold interrupts that continuity.
  if (newest.eligibility === "eligible" && newest.publishedOn) {
    const interruption = sorted.find((e) => e.eligibility !== "eligible");
    const eligible = sorted.filter(
      (e) =>
        e.eligibility === "eligible" &&
        e.publishedOn &&
        (!interruption || e.availableOn > interruption.availableOn),
    );
    eligible.sort(
      (a, b) => cmp(b.publishedOn!, a.publishedOn!) || compareLatest(a, b),
    );
    newest = eligible[0] ?? newest;
  }

  // A repeated capture of the same immutable witness cannot refresh its publication
  // or turn an originally on-time arrival into a late one.
  const matching =
    newest.evidenceSha256 === null
      ? []
      : sorted.filter(
          (e) =>
            e.evidenceSha256 === newest.evidenceSha256 &&
            e.eligibility === newest.eligibility,
        );
  const first = matching.at(-1)?.availableOn ?? newest.availableOn;
  const latest = {
    ...newest,
    availableOn: first,
    lastObservedOn: newest.availableOn,
  };
  if (newest.eligibility === "held")
    return row("held", "observation-held", latest);
  if (newest.eligibility === "not-eligible")
    return row("not-eligible", "observation-not-eligible", latest);
  if (!newest.publishedOn)
    return row("held", "publication-time-unknown", latest);
  const horizon = book.expected.freshnessHours * hour;
  const publishedMs = Date.parse(newest.publishedOn);
  if (Date.parse(first) - publishedMs > horizon)
    return row("late", "available-after-freshness-horizon", latest);
  if (Date.parse(cutoff) - publishedMs > horizon)
    return row("stale", "publication-outside-freshness-horizon", latest);
  return row("fresh", "within-freshness-horizon", latest);
}

export function summarizeSourceCoverage(
  input: SourceCoverageInput,
  registry: readonly ApprovedCollectionSource[],
): SourceCoverageSummary {
  const counts: SourceCoverageSummary["counts"] = {
    requested: 0,
    expected: 0,
    fresh: 0,
    stale: 0,
    late: 0,
    held: 0,
    notEligible: 0,
    missing: 0,
    notVisible: 0,
    ignoredAfterCutoff: 0,
    outOfScopeObservations: 0,
    invalidObservations: 0,
  };
  const invalid = (
    issue: SourceCoverageSummary["issue"],
  ): SourceCoverageSummary => ({
    status: "invalid",
    issue,
    scopeId: null,
    asOf: null,
    provenance: null,
    visibility: null,
    rows: [],
    counts,
    boundary,
  });
  const r = record(input, [
    "scopeId",
    "asOf",
    "provenance",
    "visibility",
    "expected",
    "observations",
  ]);
  if (
    !r ||
    !id(r.scopeId) ||
    (r.provenance !== "synthetic" && r.provenance !== "offline-replay") ||
    (r.visibility !== "complete" &&
      r.visibility !== "partial" &&
      r.visibility !== "bounded" &&
      r.visibility !== "unknown") ||
    !Array.isArray(r.expected) ||
    r.expected.length > maxExpected ||
    !Array.isArray(r.observations) ||
    r.observations.length > maxObservations
  )
    return invalid("invalid-input");
  const asOf = instant(r.asOf);
  if (!asOf) return invalid("invalid-input");

  // Reuse the existing strict registry and clock validation, including robots
  // and approval validity. The public policy plan never performs collection.
  const registryCheck = planOfflineCollection(
    { sourceId: "coverage-registry-check", now: asOf },
    registry,
  );
  if (
    registryCheck.status === "held" &&
    registryCheck.reason === "invalid-registry"
  )
    return invalid("invalid-registry");

  // Reuse validated coordinates without calling methods installed on a caller
  // array, and never carry its URL into the returned summary.
  const issuerFor = new Map<string, string>();
  for (let i = 0; i < registry.length; i++) {
    const registered = Object.getOwnPropertyDescriptor(
      registry,
      String(i),
    )?.value;
    const sourceId = field(registered, "sourceId");
    const companyId = field(registered, "companyId");
    if (id(sourceId) && id(companyId)) issuerFor.set(sourceId, companyId);
  }

  const books = new Map<string, Book>();
  for (let i = 0; i < r.expected.length; i++) {
    const wanted = record(
      Object.getOwnPropertyDescriptor(r.expected, String(i))?.value,
      ["sourceId", "freshnessHours"],
    );
    if (
      !wanted ||
      !id(wanted.sourceId) ||
      books.has(wanted.sourceId) ||
      typeof wanted.freshnessHours !== "number" ||
      !Number.isInteger(wanted.freshnessHours) ||
      wanted.freshnessHours < 1 ||
      wanted.freshnessHours > 8760
    )
      return invalid("invalid-input");
    const sourceId = wanted.sourceId;
    const policy = planOfflineCollection({ sourceId, now: asOf }, registry);
    books.set(sourceId, {
      expected: { sourceId, freshnessHours: wanted.freshnessHours },
      policy,
      companyId: issuerFor.get(sourceId) ?? null,
      events: [],
      problems: new Set(),
      ignoredAfterCutoff: 0,
    });
  }
  counts.requested = books.size;
  counts.expected = [...books.values()].filter(
    (b) => b.policy.status === "ready",
  ).length;
  for (let i = 0; i < r.observations.length; i++) {
    const v = Object.getOwnPropertyDescriptor(r.observations, String(i))?.value;
    const sourceId = field(v, "sourceId");
    if (!id(sourceId)) {
      counts.invalidObservations++;
      continue;
    }
    const book = books.get(sourceId);
    if (!book) {
      counts.outOfScopeObservations++;
      continue;
    }
    const availableOn = instant(field(v, "availableOn"));
    // Do not inspect any other fields of a later observation, or change current
    // eligibility based on it. Report only the excluded count.
    if (availableOn && availableOn > asOf) {
      book.ignoredAfterCutoff++;
      counts.ignoredAfterCutoff++;
      continue;
    }
    if (book.policy.status !== "ready") continue;
    const e = record(v, [
      "sourceId",
      "companyId",
      "sourceUrl",
      "policySha256",
      "provenance",
      "availableOn",
      "publishedOn",
      "eligibility",
      "evidenceSha256",
    ]);
    const invalidObs = (reason: Reason) => {
      counts.invalidObservations++;
      book.problems.add(reason);
    };
    if (
      !e ||
      !availableOn ||
      !sha(e.policySha256) ||
      e.provenance !== r.provenance ||
      (e.eligibility !== "eligible" &&
        e.eligibility !== "held" &&
        e.eligibility !== "not-eligible") ||
      (e.evidenceSha256 !== null && !sha(e.evidenceSha256)) ||
      (e.eligibility === "eligible" && e.evidenceSha256 === null)
    ) {
      invalidObs("invalid-source-observation");
      continue;
    }
    const active = book.policy.source;
    if (e.companyId !== active.companyId || e.sourceUrl !== active.url) {
      invalidObs("source-identity-mismatch");
      continue;
    }
    if (
      e.policySha256 !== active.policySha256 ||
      !active.approval.reviewedAt ||
      !active.robots.checkedAt ||
      availableOn < active.approval.reviewedAt ||
      availableOn < active.robots.checkedAt
    ) {
      invalidObs("observation-policy-mismatch");
      continue;
    }
    const publishedOn = e.publishedOn === null ? null : instant(e.publishedOn);
    if (
      (e.publishedOn !== null && !publishedOn) ||
      (publishedOn && publishedOn > availableOn)
    ) {
      invalidObs("invalid-source-observation");
      continue;
    }
    book.events.push({
      availableOn,
      publishedOn,
      evidenceSha256: e.evidenceSha256 as string | null,
      eligibility: e.eligibility,
    });
  }

  const visibility =
    r.visibility === "complete" && counts.invalidObservations > 0
      ? "partial"
      : r.visibility;
  const rows = [...books.values()]
    .sort((a, b) => cmp(a.expected.sourceId, b.expected.sourceId))
    .map((b) => summarizeRow(b, asOf, visibility));
  for (const row of rows) {
    if (row.status === "not-eligible") counts.notEligible++;
    else if (row.status === "not-visible-in-slice") counts.notVisible++;
    else counts[row.status]++;
  }
  const ready =
    visibility === "complete" &&
    rows.length > 0 &&
    counts.fresh === counts.requested;
  return {
    status: ready ? "ready" : "review-required",
    issue: ready
      ? null
      : rows.length
        ? "coverage-incomplete"
        : "no-expected-sources",
    scopeId: r.scopeId,
    asOf,
    provenance: r.provenance,
    visibility,
    rows,
    counts,
    boundary:
      (r.provenance === "synthetic"
        ? "Synthetic example. "
        : "Offline replay. ") + boundary,
  };
}
