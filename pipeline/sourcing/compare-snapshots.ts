import type {
  SourcingReport,
  SourcingTrigger,
} from "../../packages/engine/src/sourcing.ts";

type Mode = SourcingReport["mode"];
type Witness = SourcingTrigger["evidence"][number];
type Review = SourcingReport["review"][number];
type Coverage = "complete" | "bounded" | "partial" | "unknown";

export interface SourcingSnapshot {
  snapshotId: string;
  /** Declared by the trusted operator; scope is not inferred from visible rows. */
  scopeId: string;
  report: SourcingReport;
  /** Only an intake that was actually complete may make this claim. */
  intakeStatus?: "ok" | "partial";
}

export interface SourcingSnapshotSide {
  snapshotId: string;
  asOf: string;
  lookbackDays: number;
  mode: Mode;
  coverage: Coverage;
}

export type SourcingComparisonStatus =
  | "new"
  | "changed"
  | "unchanged"
  | "not-reobserved"
  | "not-visible-in-slice"
  | "review";
export type SourcingComparisonReason =
  | "first-seen-in-snapshot"
  | "material-change"
  | "previously-in-review"
  | "same-visible-evidence"
  | "aged-out"
  | "not-found-in-current-window"
  | "prior-coverage-limited"
  | "current-coverage-limited"
  | "current-review"
  | "cross-snapshot-evidence-alias"
  | "cross-snapshot-evidence-conflict";
type ComparisonIssue =
  | "invalid-snapshot"
  | "different-scope"
  | "different-mode"
  | "different-lookback"
  | "cutoff-not-increasing"
  | "duplicate-snapshot-id";
type MaterialChange =
  | "event-date"
  | "event-kind"
  | "confidence"
  | "evidence-anchor"
  | "evidence-metadata"
  | "evidence-count"
  | "review-status";

type Ranked = { trigger: SourcingTrigger; rank: number };
export interface SourcingComparisonRow {
  /** The canonical company/event key; never a display name or rank. */
  id: string;
  companyId: string;
  eventId: string;
  status: SourcingComparisonStatus;
  reason: SourcingComparisonReason;
  before: Ranked | null;
  after: Ranked | null;
  beforeReview: Review | null;
  afterReview: Review | null;
  materialChanges: MaterialChange[];
  evidenceDelta: {
    /** Only within the retained witnesses; not an assertion of source withdrawal. */
    priorOnly: Witness[];
    currentOnly: Witness[];
    metadataChanged: { before: Witness; after: Witness }[];
    limited: boolean;
  } | null;
  /** Changes in score or rank do not themselves indicate a material event change. */
  priorityDrift: {
    scoreBefore: number;
    scoreAfter: number;
    rankBefore: number;
    rankAfter: number;
  } | null;
}

export interface SourcingComparison {
  status: "ok" | "not-comparable";
  issue: ComparisonIssue | null;
  mode: Mode | null;
  scopeId: string | null;
  prior: SourcingSnapshotSide | null;
  current: SourcingSnapshotSide | null;
  rows: SourcingComparisonRow[];
  boundary: string;
}

const maxInput = 10_000;
const day = 86_400_000;
const boundary =
  "Only compares supplied sourcing snapshots and their retained visible evidence. New means newly observed here. Not observed again does not mean withdrawn, false, or unavailable. Rank changes are triage, not proof of deal availability.";
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 70 &&
  /^[a-z0-9][a-z0-9-]{0,69}$/.test(value) &&
  value.trim() === value;
const sha = /^[a-f0-9]{64}$/;
const kinds = new Set([
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
]);
const integer = (value: number, min: number, max: number) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const validScore = (value: number) =>
  Number.isFinite(value) && value >= 0 && value <= 100;

function isInstant(value: unknown): value is string {
  if (typeof value !== "string" || value.length !== 24) return false;
  const time = new Date(value);
  return Number.isFinite(time.getTime()) && time.toISOString() === value;
}
function validWitness(
  witness: Witness,
  occurred: string,
  cutoff: string,
  mode: Mode,
) {
  if (
    !witness ||
    !id(witness.sourceId) ||
    typeof witness.sha256 !== "string" ||
    witness.sha256.length !== 64 ||
    !sha.test(witness.sha256) ||
    (witness.kind !== "primary" && witness.kind !== "secondary") ||
    typeof witness.locator !== "string" ||
    !witness.locator.trim() ||
    witness.locator.length > 220 ||
    typeof witness.title !== "string" ||
    !witness.title.trim() ||
    witness.title.length > 180 ||
    !isInstant(witness.publishedOn) ||
    !isInstant(witness.availableOn) ||
    occurred > witness.publishedOn ||
    witness.publishedOn > witness.availableOn ||
    witness.availableOn > cutoff
  )
    return false;
  if (mode === "synthetic") return witness.url === null;
  if (typeof witness.url !== "string" || witness.url.length > 1024)
    return false;
  try {
    const parsed = new URL(witness.url);
    // This only validates retained link metadata; it never resolves or opens a URL.
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.search
    );
  } catch {
    return false;
  }
}

interface SnapshotView {
  side: SourcingSnapshotSide;
  scopeId: string;
  ranked: Map<string, Ranked>;
  reviews: Map<string, Review>;
}

function snapshotView(s: SourcingSnapshot): SnapshotView | null {
  if (
    !s ||
    !id(s.snapshotId) ||
    !id(s.scopeId) ||
    (s.intakeStatus !== undefined &&
      s.intakeStatus !== "ok" &&
      s.intakeStatus !== "partial")
  )
    return null;
  const r = s.report;
  if (
    !r ||
    r.status !== "ok" ||
    (r.mode !== "filing" && r.mode !== "synthetic") ||
    !isInstant(r.asOf) ||
    !integer(r.lookbackDays, 1, 366) ||
    !r.counts ||
    !Array.isArray(r.candidates) ||
    r.candidates.length > 100 ||
    !Array.isArray(r.review) ||
    r.review.length > 100 ||
    !integer(r.counts.eligibleCompanies, r.candidates.length, maxInput) ||
    !integer(r.counts.eligibleEvents, 0, maxInput) ||
    !integer(r.counts.reviews, r.review.length, maxInput) ||
    !integer(r.counts.invalid, 0, maxInput)
  )
    return null;

  const cutoff = r.asOf;
  const ranked = new Map<string, Ranked>();
  const reviews = new Map<string, Review>();
  const companyIds = new Set<string>();
  let bounded =
    r.counts.eligibleCompanies > r.candidates.length ||
    r.counts.reviews > r.review.length;
  for (const c of r.candidates) {
    if (
      !c ||
      !id(c.companyId) ||
      companyIds.has(c.companyId) ||
      !validScore(c.score) ||
      !c.trigger ||
      !isInstant(c.trigger.eventOn) ||
      !Array.isArray(c.triggers) ||
      !integer(c.triggers.length, 1, 5) ||
      !integer(c.triggerCount, c.triggers.length, maxInput)
    )
      return null;
    companyIds.add(c.companyId);
    bounded ||= c.triggerCount > c.triggers.length;
  }
  const candidates = [...r.candidates].sort(
    (a, b) =>
      b.score - a.score ||
      cmp(b.trigger.eventOn, a.trigger.eventOn) ||
      cmp(a.companyId, b.companyId),
  );
  for (const [index, c] of candidates.entries()) {
    for (const trigger of c.triggers) {
      if (
        !trigger ||
        trigger.companyId !== c.companyId ||
        !id(trigger.eventId) ||
        trigger.dedupeKey !== c.companyId + "/" + trigger.eventId ||
        ranked.has(trigger.dedupeKey) ||
        !kinds.has(trigger.kind) ||
        !isInstant(trigger.eventOn) ||
        !isInstant(trigger.firstAvailableOn) ||
        trigger.eventOn > trigger.firstAvailableOn ||
        trigger.firstAvailableOn > cutoff ||
        !validScore(trigger.score) ||
        (trigger.confidence !== "primary-source" &&
          trigger.confidence !== "secondary-source-only") ||
        !Array.isArray(trigger.evidence) ||
        !integer(trigger.evidence.length, 1, 6) ||
        !integer(trigger.evidenceCount, trigger.evidence.length, maxInput) ||
        trigger.evidence.some(
          (w) => !validWitness(w, trigger.eventOn, cutoff, r.mode),
        )
      )
        return null;
      bounded ||= trigger.evidenceCount > trigger.evidence.length;
      ranked.set(trigger.dedupeKey, { trigger, rank: index + 1 });
    }
    if (
      !c.triggers.some(
        (t) =>
          t.dedupeKey === c.trigger.dedupeKey &&
          t.score === c.score &&
          t.eventOn === c.trigger.eventOn,
      )
    )
      return null;
  }
  if (r.counts.eligibleEvents < ranked.size) return null;
  bounded ||= r.counts.eligibleEvents > ranked.size;
  for (const review of r.review) {
    if (
      !review ||
      !id(review.companyId) ||
      !id(review.eventId) ||
      review.dedupeKey !== review.companyId + "/" + review.eventId ||
      reviews.has(review.dedupeKey) ||
      ranked.has(review.dedupeKey) ||
      (review.reason !== "conflicting-event-identity" &&
        review.reason !== "conflicting-evidence-alias") ||
      !Array.isArray(review.eventDates) ||
      !integer(review.eventDates.length, 1, maxInput) ||
      review.eventDates.some((date) => !isInstant(date) || date > cutoff) ||
      !Array.isArray(review.eventKinds) ||
      !integer(review.eventKinds.length, 1, kinds.size) ||
      review.eventKinds.some((kind) => !kinds.has(kind)) ||
      !Array.isArray(review.observations) ||
      !integer(review.observations.length, 1, 12)
    )
      return null;
    for (const observed of review.observations)
      if (
        !observed ||
        !id(observed.eventId) ||
        !kinds.has(observed.kind) ||
        !isInstant(observed.eventOn) ||
        !validWitness(
          {
            ...observed.evidence,
            publishedOn: observed.publishedOn,
            availableOn: observed.availableOn,
          },
          observed.eventOn,
          cutoff,
          r.mode,
        )
      )
        return null;
    // The ranker bounds review samples at 12; it does not report the
    // number discarded. A full sample therefore cannot prove no hidden alias.
    bounded ||= review.observations.length === 12;
    reviews.set(review.dedupeKey, review);
  }
  const coverage =
    s.intakeStatus === "partial" || r.counts.invalid > 0
      ? "partial"
      : bounded
        ? "bounded"
        : s.intakeStatus === "ok"
          ? "complete"
          : "unknown";
  return {
    side: {
      snapshotId: s.snapshotId,
      asOf: cutoff,
      lookbackDays: r.lookbackDays,
      mode: r.mode,
      coverage,
    },
    scopeId: s.scopeId,
    ranked,
    reviews,
  };
}

type EvidenceAnchor = Pick<Witness, "sha256" | "locator">;
const anchor = (w: EvidenceAnchor) => w.sha256 + w.locator.toLowerCase();
const issuerAnchor = (issuer: string, w: EvidenceAnchor) =>
  issuer + "/" + anchor(w);
function anchorIndex(snapshot: SnapshotView): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  const remember = (companyId: string, key: string, w: EvidenceAnchor) => {
    const location = issuerAnchor(companyId, w);
    const keys = index.get(location);
    if (keys) keys.add(key);
    else index.set(location, new Set([key]));
  };
  for (const [key, { trigger }] of snapshot.ranked)
    for (const w of trigger.evidence) remember(trigger.companyId, key, w);
  for (const review of snapshot.reviews.values())
    for (const observation of review.observations)
      // A reviewed witness is not approved evidence, but renaming it must
      // not bypass its known identity. Alias review rows may include an
      // observation under another event ID; use that observation's own key.
      remember(
        review.companyId,
        review.companyId + "/" + observation.eventId,
        observation.evidence,
      );
  return index;
}
const sameMetadata = (a: Witness, b: Witness) =>
  a.kind === b.kind &&
  a.sourceId === b.sourceId &&
  a.title === b.title &&
  a.url === b.url;
function compareEvidence(
  a: SourcingTrigger,
  b: SourcingTrigger,
): SourcingComparisonRow["evidenceDelta"] {
  const left = new Map(a.evidence.map((w) => [anchor(w), w]));
  const right = new Map(b.evidence.map((w) => [anchor(w), w]));
  const before = [...left.keys()].sort(cmp);
  const after = [...right.keys()].sort(cmp);
  return {
    priorOnly: before
      .filter((key) => !right.has(key))
      .map((key) => left.get(key)!),
    currentOnly: after
      .filter((key) => !left.has(key))
      .map((key) => right.get(key)!),
    metadataChanged: before.flatMap((key) => {
      const l = left.get(key)!;
      const r = right.get(key);
      return r && !sameMetadata(l, r) ? [{ before: l, after: r }] : [];
    }),
    limited:
      a.evidenceCount > a.evidence.length ||
      b.evidenceCount > b.evidence.length,
  };
}

const statusOrder: Record<SourcingComparisonStatus, number> = {
  review: 0,
  changed: 1,
  new: 2,
  "not-visible-in-slice": 3,
  "not-reobserved": 4,
  unchanged: 5,
};

/** Compare trusted reports produced by packet intake; not a second packet parser. */
export function compareSourcingSnapshots(
  prior: SourcingSnapshot,
  current: SourcingSnapshot,
): SourcingComparison {
  const a = snapshotView(prior);
  const b = snapshotView(current);
  const result: SourcingComparison = {
    status: "ok",
    issue: null,
    prior: a?.side ?? null,
    current: b?.side ?? null,
    mode: a?.side.mode === b?.side.mode ? (a?.side.mode ?? null) : null,
    scopeId: a?.scopeId === b?.scopeId ? (a?.scopeId ?? null) : null,
    rows: [],
    boundary,
  };
  const skip = (issue: ComparisonIssue): SourcingComparison => ({
    ...result,
    status: "not-comparable",
    issue,
  });
  if (!a || !b) return skip("invalid-snapshot");
  if (a.scopeId !== b.scopeId) return skip("different-scope");
  if (a.side.mode !== b.side.mode) return skip("different-mode");
  if (a.side.lookbackDays !== b.side.lookbackDays)
    return skip("different-lookback");
  if (a.side.snapshotId === b.side.snapshotId)
    return skip("duplicate-snapshot-id");
  if (a.side.asOf >= b.side.asOf) return skip("cutoff-not-increasing");

  const priorAnchors = anchorIndex(a);
  const currentAnchors = anchorIndex(b);
  const alias = new Set<string>();
  for (const [location, priorKeys] of priorAnchors) {
    const currentKeys = currentAnchors.get(location);
    if (!currentKeys) continue;
    if (
      priorKeys.size === 1 &&
      currentKeys.size === 1 &&
      currentKeys.has(priorKeys.values().next().value!)
    )
      continue;
    for (const key of priorKeys) alias.add(key);
    for (const key of currentKeys) alias.add(key);
  }

  const keys = new Set([
    ...a.ranked.keys(),
    ...b.ranked.keys(),
    ...a.reviews.keys(),
    ...b.reviews.keys(),
  ]);
  const horizon = Date.parse(b.side.asOf) - b.side.lookbackDays * day;
  for (const key of keys) {
    const before = a.ranked.get(key) ?? null;
    const after = b.ranked.get(key) ?? null;
    const beforeReview = a.reviews.get(key) ?? null;
    const afterReview = b.reviews.get(key) ?? null;
    const [companyId, eventId] = key.split("/");
    const materialChanges: MaterialChange[] = [];
    const evidenceDelta =
      before && after ? compareEvidence(before.trigger, after.trigger) : null;
    let priorityDrift: SourcingComparisonRow["priorityDrift"] = null;
    let sameWitnessConflict = false;
    if (before && after && evidenceDelta) {
      const beforeTrigger = before.trigger;
      const afterTrigger = after.trigger;
      const dateChanged = beforeTrigger.eventOn !== afterTrigger.eventOn;
      const kindChanged = beforeTrigger.kind !== afterTrigger.kind;
      if (dateChanged) materialChanges.push("event-date");
      if (kindChanged) materialChanges.push("event-kind");
      if (beforeTrigger.confidence !== afterTrigger.confidence)
        materialChanges.push("confidence");
      if (evidenceDelta.priorOnly.length || evidenceDelta.currentOnly.length)
        materialChanges.push("evidence-anchor");
      if (evidenceDelta.metadataChanged.length)
        materialChanges.push("evidence-metadata");
      if (beforeTrigger.evidenceCount !== afterTrigger.evidenceCount)
        materialChanges.push("evidence-count");
      const knownPins = new Set(beforeTrigger.evidence.map(anchor));
      sameWitnessConflict =
        (dateChanged || kindChanged) &&
        afterTrigger.evidence.some((w) => knownPins.has(anchor(w)));
      if (
        beforeTrigger.score !== afterTrigger.score ||
        before.rank !== after.rank
      )
        priorityDrift = {
          scoreBefore: beforeTrigger.score,
          scoreAfter: afterTrigger.score,
          rankBefore: before.rank,
          rankAfter: after.rank,
        };
    }
    if (Boolean(beforeReview) !== Boolean(afterReview))
      materialChanges.push("review-status");

    let status: SourcingComparisonStatus;
    let reason: SourcingComparisonReason;
    if (afterReview) {
      status = "review";
      reason = "current-review";
    } else if (alias.has(key)) {
      status = "review";
      reason = "cross-snapshot-evidence-alias";
    } else if (sameWitnessConflict) {
      status = "review";
      reason = "cross-snapshot-evidence-conflict";
    } else if (before && after) {
      status = materialChanges.length ? "changed" : "unchanged";
      reason = materialChanges.length
        ? "material-change"
        : "same-visible-evidence";
    } else if (after && beforeReview) {
      status = "changed";
      reason = "previously-in-review";
    } else if (after) {
      status = a.side.coverage === "complete" ? "new" : "not-visible-in-slice";
      reason =
        status === "new" ? "first-seen-in-snapshot" : "prior-coverage-limited";
    } else if (b.side.coverage !== "complete") {
      status = "not-visible-in-slice";
      reason = "current-coverage-limited";
    } else if (
      (before &&
        before.trigger.evidenceCount > before.trigger.evidence.length) ||
      beforeReview?.observations.length === 12
    ) {
      status = "not-visible-in-slice";
      reason = "prior-coverage-limited";
    } else {
      status = "not-reobserved";
      reason =
        before && Date.parse(before.trigger.eventOn) < horizon
          ? "aged-out"
          : "not-found-in-current-window";
    }

    result.rows.push({
      id: key,
      companyId,
      eventId,
      status,
      reason,
      before,
      after,
      beforeReview,
      afterReview,
      materialChanges,
      evidenceDelta,
      priorityDrift,
    });
  }
  result.rows.sort(
    (x, y) => statusOrder[x.status] - statusOrder[y.status] || cmp(x.id, y.id),
  );
  return result;
}
