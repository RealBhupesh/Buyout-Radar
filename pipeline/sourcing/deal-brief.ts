/** A single explicitly selected watch row; never auto-select a candidate. */
export interface OfflineDealBriefInput {
  /** Exact portable JSON export, not a CSV or raw submission packet. */
  shortlistJson: string;
  expectedShortlistSha256: string;
  scopeId: string;
  currentSnapshotId: string;
  /** Chosen by the operator after seeing the pinned current evidence list. */
  dedupeKey: string;
}

type Mode = "synthetic" | "filing";
type Coverage = "complete" | "bounded" | "partial" | "unknown";
type Kind =
  | "strategic-review"
  | "divestiture"
  | "ownership-change"
  | "refinancing"
  | "management-transition";
type SourceBasis = "primary-source" | "secondary-source-only";
type CurrentStatus = "new" | "changed" | "unchanged";
type Status = CurrentStatus | "not-reobserved";
type CurrentReason =
  | "first-seen-in-snapshot"
  | "material-change"
  | "previously-in-review"
  | "same-visible-evidence";
type Reason = CurrentReason | "aged-out" | "not-found-in-current-window";
type Snapshot = {
  snapshotId: string;
  asOf: string;
  lookbackDays: number;
  coverage: Coverage;
};
export interface DealBriefReference {
  sourceId: string;
  sha256: string;
  kind: "primary" | "secondary";
  locator: string;
  publishedOn: string;
  availableOn: string;
}
type Observation = {
  kind: Kind;
  eventOn: string;
  firstAvailableOn: string;
  sourceBasis: SourceBasis;
  sourceCount: number;
};
type Side = Observation & {
  triageScore: number;
  triageRank: number;
  sources: DealBriefReference[];
};
type Row = {
  dedupeKey: string;
  companyId: string;
  eventId: string;
  comparisonStatus: Status;
  comparisonReason: Reason;
  before: Side | null;
  after: Side | null;
};

export interface OfflineDealBrief {
  format: "buyout-radar-offline-deal-brief";
  version: 1;
  mode: Mode;
  scopeId: string;
  shortlistSha256: string;
  dedupeKey: string;
  companyId: string;
  eventId: string;
  prior: Snapshot;
  current: Snapshot;
  comparison: { status: CurrentStatus; reason: CurrentReason };
  observation: Observation;
  triage: { rank: number; score: number };
  /** Only current, retained references from the explicitly selected watch row. */
  references: DealBriefReference[];
  differences: {
    field: string;
    before: string | number;
    after: string | number;
  }[];
  priorityDrift: {
    rankBefore: number;
    rankAfter: number;
    scoreBefore: number;
    scoreAfter: number;
  } | null;
  openQuestions: string[];
  boundary: string;
}
type InvalidReason =
  | "invalid-request"
  | "shortlist-too-large"
  | "hash-unavailable"
  | "shortlist-pin-mismatch"
  | "invalid-shortlist"
  | "shortlist-scope-mismatch"
  | "shortlist-snapshot-mismatch"
  | "selection-not-found";
export type OfflineDealBriefResult =
  | { status: "ready"; brief: OfflineDealBrief; markdown: string }
  | {
      status: "review-required";
      reason: "historical-only" | "insufficient-current-evidence";
    }
  | { status: "invalid"; reason: InvalidReason };

const maxBytes = 2 * 1024 * 1024;
const maxRows = 100;
const maxReferences = 6;
const scopeBoundary =
  "Draft for analyst review. Current means the pinned snapshot, not a live status. These are supplied source references, not independently authenticated documents. This draft does not infer transaction intent or recommend an investment.";
const kinds = new Set<Kind>([
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
]);
const reasons: Record<Status, readonly Reason[]> = {
  new: ["first-seen-in-snapshot"],
  changed: ["material-change", "previously-in-review"],
  unchanged: ["same-visible-evidence"],
  "not-reobserved": ["aged-out", "not-found-in-current-window"],
};
const hashPattern = /^[a-f0-9]{64}$/;
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

function record(
  value: unknown,
  fields: readonly string[],
): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (
    (prototype !== Object.prototype && prototype !== null) ||
    Reflect.ownKeys(value).length !== fields.length
  )
    return null;
  const rows: [string, unknown][] = [];
  for (const name of fields) {
    const d = Object.getOwnPropertyDescriptor(value, name);
    if (!d?.enumerable || !Object.hasOwn(d, "value")) return null;
    rows.push([name, d.value]);
  }
  return Object.fromEntries(rows);
}
function id(x: unknown): x is string {
  return (
    typeof x === "string" &&
    x.length <= 70 &&
    x === x.trim() &&
    /^[a-z0-9][a-z0-9-]{0,69}$/.test(x)
  );
}
function key(x: unknown): x is string {
  if (typeof x !== "string" || x.length > 141) return false;
  const p = x.split("/");
  return p.length === 2 && id(p[0]) && id(p[1]);
}
function digest(x: unknown): x is string {
  return typeof x === "string" && x.length === 64 && hashPattern.test(x);
}
function iso(x: unknown): x is string {
  if (
    typeof x !== "string" ||
    x.length !== 24 ||
    x.slice(0, 4) < "1900" ||
    x.slice(0, 4) > "2100" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x)
  )
    return false;
  const date = new Date(x);
  return Number.isFinite(date.getTime()) && date.toISOString() === x;
}
function integer(x: unknown, min: number, max: number): x is number {
  return (
    typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max
  );
}
function locator(x: unknown): x is string {
  if (
    typeof x !== "string" ||
    !x.length ||
    x.length > 220 ||
    x.trim() !== x ||
    /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u.test(x)
  )
    return false;
  // Portable references are labels, not clickable addresses. Also check
  // compatibility-normalized text for full-width spellings.
  return !/(?:\b(?:https?|ftp|file|mailto|data|javascript|blob):|\bwww\.|\b[\w.+-]+@[\w.-]+\.[a-z]{2,})/i.test(
    x.normalize("NFKC"),
  );
}

function encode(text: string) {
  return new TextEncoder().encode(text);
}
async function hashBytes(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}

/** Browser/Node, pure byte pin for a freshly exported, operator-selected artifact. */
export async function sha256DealBriefInput(
  shortlistJson: string,
): Promise<string> {
  if (
    typeof shortlistJson !== "string" ||
    !shortlistJson.length ||
    shortlistJson.length > maxBytes ||
    /[\uD800-\uDFFF]/u.test(shortlistJson)
  )
    throw new Error("Invalid shortlist bytes");
  const bytes = encode(shortlistJson);
  if (bytes.byteLength > maxBytes) throw new Error("Shortlist byte limit");
  return hashBytes(bytes);
}

function snapshot(value: unknown): Snapshot | null {
  const s = record(value, ["snapshotId", "asOf", "lookbackDays", "coverage"]);
  if (
    !s ||
    !id(s.snapshotId) ||
    !iso(s.asOf) ||
    !integer(s.lookbackDays, 1, 366) ||
    (s.coverage !== "complete" &&
      s.coverage !== "bounded" &&
      s.coverage !== "partial" &&
      s.coverage !== "unknown")
  )
    return null;
  return {
    snapshotId: s.snapshotId,
    asOf: s.asOf,
    lookbackDays: s.lookbackDays,
    coverage: s.coverage,
  };
}
function source(
  value: unknown,
  eventOn: string,
  firstAvailableOn: string,
  cutoff: string,
): DealBriefReference | null {
  const s = record(value, [
    "sourceId",
    "sha256",
    "kind",
    "locator",
    "publishedOn",
    "availableOn",
  ]);
  if (
    !s ||
    !id(s.sourceId) ||
    !digest(s.sha256) ||
    !locator(s.locator) ||
    (s.kind !== "primary" && s.kind !== "secondary") ||
    !iso(s.publishedOn) ||
    !iso(s.availableOn) ||
    s.publishedOn < eventOn ||
    s.availableOn < s.publishedOn ||
    s.availableOn < firstAvailableOn ||
    s.availableOn > cutoff
  )
    return null;
  return {
    sourceId: s.sourceId,
    sha256: s.sha256,
    kind: s.kind,
    locator: s.locator,
    publishedOn: s.publishedOn,
    availableOn: s.availableOn,
  };
}
const anchor = (s: DealBriefReference) =>
  s.sha256 + "/" + s.locator.toLowerCase();
function observation(value: unknown, cutoff: Snapshot): Side | null {
  const side = record(value, [
    "kind",
    "eventOn",
    "firstAvailableOn",
    "triageScore",
    "triageRank",
    "sourceBasis",
    "sourceCount",
    "sources",
  ]);
  if (
    !side ||
    !kinds.has(side.kind as Kind) ||
    !iso(side.eventOn) ||
    !iso(side.firstAvailableOn) ||
    side.eventOn > side.firstAvailableOn ||
    side.firstAvailableOn > cutoff.asOf ||
    Date.parse(cutoff.asOf) - Date.parse(side.eventOn) >
      cutoff.lookbackDays * 86_400_000 ||
    !integer(side.triageScore, 0, 100) ||
    !integer(side.triageRank, 1, 100) ||
    !integer(side.sourceCount, 1, 10000) ||
    (side.sourceBasis !== "primary-source" &&
      side.sourceBasis !== "secondary-source-only") ||
    !Array.isArray(side.sources) ||
    side.sources.length === 0 ||
    side.sources.length > maxReferences ||
    side.sources.length > side.sourceCount
  )
    return null;
  const sources: DealBriefReference[] = [];
  const used = new Set<string>();
  for (const item of side.sources) {
    const s = source(item, side.eventOn, side.firstAvailableOn, cutoff.asOf);
    if (!s || used.has(anchor(s))) return null;
    used.add(anchor(s));
    sources.push(s);
  }
  if (
    (side.sourceBasis === "primary-source") !==
    sources.some((s) => s.kind === "primary")
  )
    return null;
  sources.sort(
    (a, b) =>
      cmp(a.availableOn, b.availableOn) ||
      cmp(a.sha256, b.sha256) ||
      cmp(a.locator, b.locator),
  );
  // If no sources were clipped, the claimed first availability must be
  // witnessed by an actual retained reference, not an unbound earlier date.
  if (
    sources.length === side.sourceCount &&
    sources[0].availableOn !== side.firstAvailableOn
  )
    return null;
  return {
    kind: side.kind as Kind,
    eventOn: side.eventOn,
    firstAvailableOn: side.firstAvailableOn,
    sourceBasis: side.sourceBasis,
    sourceCount: side.sourceCount,
    triageRank: side.triageRank,
    triageScore: side.triageScore,
    sources,
  };
}

function row(value: unknown, prior: Snapshot, current: Snapshot): Row | null {
  const item = record(value, [
    "dedupeKey",
    "companyId",
    "eventId",
    "analystDecision",
    "comparisonStatus",
    "comparisonReason",
    "evidenceStatus",
    "before",
    "after",
  ]);
  if (
    !item ||
    !key(item.dedupeKey) ||
    !id(item.companyId) ||
    !id(item.eventId) ||
    item.dedupeKey !== item.companyId + "/" + item.eventId ||
    item.analystDecision !== "watch" ||
    typeof item.comparisonStatus !== "string" ||
    !Object.hasOwn(reasons, item.comparisonStatus) ||
    !reasons[item.comparisonStatus as Status].some(
      (v) => v === item.comparisonReason,
    )
  )
    return null;
  const comparisonStatus = item.comparisonStatus as Status,
    comparisonReason = item.comparisonReason as Reason;
  const before = item.before === null ? null : observation(item.before, prior);
  const after = item.after === null ? null : observation(item.after, current);
  if ((item.before !== null && !before) || (item.after !== null && !after))
    return null;
  if (comparisonStatus === "not-reobserved") {
    if (
      item.evidenceStatus !== "historical-only" ||
      !before ||
      after ||
      current.coverage !== "complete"
    )
      return null;
  } else {
    if (item.evidenceStatus !== "current-snapshot" || !after) return null;
    if (comparisonStatus === "new") {
      if (before || prior.coverage !== "complete") return null;
    } else if (comparisonReason === "previously-in-review") {
      if (before) return null;
    } else if (!before) return null;
    if (
      before &&
      (before.kind !== after.kind || before.eventOn !== after.eventOn)
    ) {
      // The sourcing comparator would withhold conflicting event metadata
      // grounded in the same exact pin. Do not promote a malformed re-pin.
      const priorPins = new Set(before.sources.map(anchor));
      if (after.sources.some((ref) => priorPins.has(anchor(ref)))) return null;
    }
  }
  return {
    dedupeKey: item.dedupeKey,
    companyId: item.companyId,
    eventId: item.eventId,
    comparisonStatus,
    comparisonReason,
    before,
    after,
  };
}

function diff(
  before: Side | null,
  after: Side,
  reason: Reason,
): OfflineDealBrief["differences"] {
  if (!before)
    return reason === "previously-in-review"
      ? [
          {
            field: "Snapshot review status",
            before: "Previously in review",
            after:
              "Current watch reference supplied; not independently confirmed",
          },
        ]
      : [];
  const changes: OfflineDealBrief["differences"] = [];
  for (const [field, a, b] of [
    ["Reported event type", before.kind, after.kind],
    ["Reported event date", before.eventOn, after.eventOn],
    ["Reported source basis", before.sourceBasis, after.sourceBasis],
    ["Reported source count", before.sourceCount, after.sourceCount],
  ] as const)
    if (a !== b) changes.push({ field, before: a, after: b });
  const older = new Map(before.sources.map((s) => [anchor(s), s]));
  const newer = new Map(after.sources.map((s) => [anchor(s), s]));
  const exclusivePrior = before.sources.filter(
    (s) => !newer.has(anchor(s)),
  ).length;
  const exclusiveCurrent = after.sources.filter(
    (s) => !older.has(anchor(s)),
  ).length;
  const metadata = after.sources.filter((s) => {
    const old = older.get(anchor(s));
    return old && (old.kind !== s.kind || old.sourceId !== s.sourceId);
  }).length;
  if (exclusivePrior || exclusiveCurrent || metadata)
    changes.push({
      field: "Retained source references",
      before: exclusivePrior + " visible only in prior snapshot",
      after:
        exclusiveCurrent +
        " visible only in current snapshot; " +
        metadata +
        " changed reference labels",
    });
  if (reason === "material-change" && !changes.length)
    changes.push({
      field: "Upstream comparison",
      before: "Prior snapshot",
      after:
        "Marked changed; complete change details are not in the portable shortlist",
    });
  return changes;
}

function md(value: string | number) {
  return String(value)
    .replace(/[&<>]/g, (ch) =>
      ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;",
    )
    .replace(/[\\\x60*_[\]{}()!#|~]/g, "\\$&");
}
function markdown(brief: OfflineDealBrief) {
  const output = [
    "# Draft deal research brief",
    "",
    brief.mode === "synthetic"
      ? "**Fictional examples. Not real opportunities.**"
      : "**Filing-reference mode. No independent authenticity finding.**",
    "",
    brief.boundary,
    "",
    "## Pinned selection",
    "",
    "- Company ID: " + md(brief.companyId),
    "- Event ID: " + md(brief.eventId),
    "- Scope: " + md(brief.scopeId),
    "- Prior snapshot: " +
      md(brief.prior.snapshotId) +
      " at " +
      md(brief.prior.asOf) +
      " (coverage: " +
      md(brief.prior.coverage) +
      ")",
    "- Current snapshot: " +
      md(brief.current.snapshotId) +
      " at " +
      md(brief.current.asOf) +
      " (coverage: " +
      md(brief.current.coverage) +
      ")",
    "- Shortlist SHA-256: " + brief.shortlistSha256,
    "",
    "## What the selected snapshot records",
    "",
    "- Reported signal: " +
      md(brief.observation.kind) +
      " at " +
      md(brief.observation.eventOn),
    "- First recorded availability: " + md(brief.observation.firstAvailableOn),
    "- Reported source basis: " + md(brief.observation.sourceBasis),
    "- Triage only: rank " +
      brief.triage.rank +
      ", score " +
      brief.triage.score,
    "",
    "## Current evidence references",
    "",
  ];
  for (const item of brief.references)
    output.push(
      "- " +
        md(item.sourceId) +
        " (" +
        md(item.kind) +
        "), locator: " +
        md(item.locator) +
        "; SHA-256: " +
        item.sha256 +
        "; published " +
        md(item.publishedOn) +
        "; available " +
        md(item.availableOn) +
        ".",
    );
  output.push(
    "",
    "## Differences between the supplied snapshots",
    "",
    "- Comparison: " +
      md(brief.comparison.status) +
      " (" +
      md(brief.comparison.reason) +
      ").",
  );
  for (const d of brief.differences)
    output.push(
      "- " + md(d.field) + ": " + md(d.before) + " → " + md(d.after) + ".",
    );
  if (brief.priorityDrift)
    output.push(
      "- Triage movement only (not new evidence): rank " +
        brief.priorityDrift.rankBefore +
        " → " +
        brief.priorityDrift.rankAfter +
        ", score " +
        brief.priorityDrift.scoreBefore +
        " → " +
        brief.priorityDrift.scoreAfter +
        ".",
    );
  output.push("", "## Open diligence questions", "");
  for (const question of brief.openQuestions) output.push("- " + md(question));
  return output.join("\n") + "\n";
}

/**
 * Project the pinned, explicitly selected watch row into a local draft. No
 * current clock, fetch, file access, report restoration or model execution.
 */
export async function buildOfflineDealBrief(
  input: OfflineDealBriefInput,
): Promise<OfflineDealBriefResult> {
  const invalid = (reason: InvalidReason): OfflineDealBriefResult => ({
    status: "invalid",
    reason,
  });
  const r = record(input, [
    "shortlistJson",
    "expectedShortlistSha256",
    "scopeId",
    "currentSnapshotId",
    "dedupeKey",
  ]);
  if (
    !r ||
    typeof r.shortlistJson !== "string" ||
    !r.shortlistJson.length ||
    !digest(r.expectedShortlistSha256) ||
    !id(r.scopeId) ||
    !id(r.currentSnapshotId) ||
    !key(r.dedupeKey)
  )
    return invalid("invalid-request");
  if (r.shortlistJson.length > maxBytes) return invalid("shortlist-too-large");
  if (/[\uD800-\uDFFF]/u.test(r.shortlistJson))
    return invalid("invalid-shortlist");
  const bytes = encode(r.shortlistJson);
  if (bytes.byteLength > maxBytes) return invalid("shortlist-too-large");
  let shortlistSha256: string;
  try {
    shortlistSha256 = await hashBytes(bytes);
  } catch {
    return invalid("hash-unavailable");
  }
  if (shortlistSha256 !== r.expectedShortlistSha256)
    return invalid("shortlist-pin-mismatch");
  let parsed: unknown;
  try {
    parsed = JSON.parse(r.shortlistJson) as unknown;
    // Accept normal presentation whitespace, but not duplicate fields or
    // ambiguous alternative encodings outside the portable JSON exporter.
    const compact = r.shortlistJson.replace(
      /"(?:[^"\\]|\\[\s\S])*"|[ \t\r\n]+/g,
      (m) => (m.startsWith('"') ? m : ""),
    );
    if (compact !== JSON.stringify(parsed)) return invalid("invalid-shortlist");
  } catch {
    return invalid("invalid-shortlist");
  }
  const s = record(parsed, [
    "format",
    "version",
    "mode",
    "scopeId",
    "prior",
    "current",
    "boundary",
    "rows",
  ]);
  if (
    !s ||
    s.format !== "buyout-radar-sourcing-shortlist" ||
    s.version !== 1 ||
    (s.mode !== "synthetic" && s.mode !== "filing") ||
    !id(s.scopeId) ||
    typeof s.boundary !== "string" ||
    s.boundary.length > 512 ||
    !Array.isArray(s.rows) ||
    s.rows.length > maxRows
  )
    return invalid("invalid-shortlist");
  const prior = snapshot(s.prior),
    current = snapshot(s.current);
  if (
    !prior ||
    !current ||
    prior.snapshotId === current.snapshotId ||
    prior.asOf >= current.asOf ||
    prior.lookbackDays !== current.lookbackDays
  )
    return invalid("invalid-shortlist");
  if (s.scopeId !== r.scopeId) return invalid("shortlist-scope-mismatch");
  if (current.snapshotId !== r.currentSnapshotId)
    return invalid("shortlist-snapshot-mismatch");
  const seen = new Set<string>();
  let chosen: Row | null = null;
  for (const source of s.rows) {
    const candidate = row(source, prior, current);
    if (!candidate || seen.has(candidate.dedupeKey))
      return invalid("invalid-shortlist");
    seen.add(candidate.dedupeKey);
    if (candidate.dedupeKey === r.dedupeKey) chosen = candidate;
  }
  if (!chosen) return invalid("selection-not-found");
  const { before, after } = chosen;
  if (chosen.comparisonStatus === "not-reobserved" || !after)
    return { status: "review-required", reason: "historical-only" };
  if (after.sources.length < after.sourceCount)
    return {
      status: "review-required",
      reason: "insufficient-current-evidence",
    };
  const { sources, triageRank, triageScore, ...observation } = after;
  const openQuestions = [
    "What does the original document say about the scope of this reported event, and what does it leave unanswered?",
    "Have later or contradictory disclosures changed the picture since the pinned cutoff?",
    "What would establish whether a defined transaction process exists, without presuming that any party intends to transact?",
  ];
  if (observation.sourceBasis === "secondary-source-only")
    openQuestions.unshift(
      "Where is the original primary source, and does it support or contradict these secondary references?",
    );
  const brief: OfflineDealBrief = {
    format: "buyout-radar-offline-deal-brief",
    version: 1,
    mode: s.mode,
    scopeId: s.scopeId,
    shortlistSha256,
    dedupeKey: chosen.dedupeKey,
    companyId: chosen.companyId,
    eventId: chosen.eventId,
    prior,
    current,
    comparison: {
      status: chosen.comparisonStatus,
      reason: chosen.comparisonReason as CurrentReason,
    },
    observation,
    triage: { rank: triageRank, score: triageScore },
    references: sources,
    differences: diff(before, after, chosen.comparisonReason),
    priorityDrift:
      before &&
      (before.triageRank !== triageRank || before.triageScore !== triageScore)
        ? {
            rankBefore: before.triageRank,
            rankAfter: triageRank,
            scoreBefore: before.triageScore,
            scoreAfter: triageScore,
          }
        : null,
    openQuestions,
    boundary:
      (s.mode === "synthetic" ? "Synthetic examples. " : "") + scopeBoundary,
  };
  return { status: "ready", brief, markdown: markdown(brief) };
}
