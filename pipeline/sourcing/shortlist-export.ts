import { validateFilingDisplayLocator } from "./typed-display-locator.ts";

export type SourcingShortlistDecision = {
  dedupeKey: string;
  scopeId: string;
  snapshotId: string;
  decision: "watch" | "review" | "pass";
};

export type SourcingShortlistExport =
  | { status: "ok"; format: "json" | "csv"; rows: number; text: string }
  | { status: "invalid-request"; issue: string };

const limits = {
  comparisonRows: 1_200,
  decisions: 1_200,
  shortlistedRows: 100,
  witnessesPerSide: 6,
  bytes: 2 * 1024 * 1024,
} as const;
const exportFormat = "buyout-radar-sourcing-shortlist";
const boundary =
  "Offline analyst watch selections, not a live deal feed or investment advice. Scores are triage heuristics. References describe supplied evidence, not independently authenticated sources or verified deals.";

type ExportStatus = "new" | "changed" | "unchanged" | "not-reobserved";
type EvidenceStatus = "current-snapshot" | "historical-only";
type Mode = "synthetic" | "filing";
const exportReasons = {
  new: ["first-seen-in-snapshot"],
  changed: ["material-change", "previously-in-review"],
  unchanged: ["same-visible-evidence"],
  "not-reobserved": ["aged-out", "not-found-in-current-window"],
} as const;
type Reason = (typeof exportReasons)[ExportStatus][number];

function allowedReason(value: unknown, status: ExportStatus): value is Reason {
  return exportReasons[status].some((reason) => reason === value);
}

function fields<const K extends readonly string[]>(
  value: unknown,
  keys: K,
  exact = false,
): Record<K[number], unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  if (exact && Reflect.ownKeys(value).length !== keys.length) return null;
  const output = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
      return null;
    output[key] = descriptor.value;
  }
  return output;
}

function dense(value: unknown, cap: number): unknown[] | null {
  if (!Array.isArray(value) || value.length > cap) return null;
  const result: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = Object.getOwnPropertyDescriptor(value, String(i));
    if (!item?.enumerable || !Object.hasOwn(item, "value")) return null;
    result.push(item.value);
  }
  return result;
}

function id(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 70 &&
    value === value.trim() &&
    /^[a-z0-9][a-z0-9-]{0,69}$/.test(value)
  );
}

function rowId(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 141) return false;
  const parts = value.split("/");
  return parts.length === 2 && id(parts[0]) && id(parts[1]);
}

function utc(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    return false;
  const t = new Date(value);
  return Number.isFinite(t.getTime()) && t.toISOString() === value;
}

function boundedInteger(
  value: unknown,
  min: number,
  max: number,
): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    min <= value &&
    value <= max
  );
}

const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);

const kindNames = [
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
] as const;

function kindName(value: unknown): value is (typeof kindNames)[number] {
  return typeof value === "string" && kindNames.some((kind) => kind === value);
}

function snapshot(value: unknown, mode: Mode) {
  const side = fields(value, [
    "snapshotId",
    "asOf",
    "lookbackDays",
    "coverage",
    "mode",
  ]);
  if (
    !side ||
    side.mode !== mode ||
    !id(side.snapshotId) ||
    !utc(side.asOf) ||
    !boundedInteger(side.lookbackDays, 1, 366) ||
    (side.coverage !== "complete" &&
      side.coverage !== "bounded" &&
      side.coverage !== "partial" &&
      side.coverage !== "unknown")
  )
    return null;
  return {
    snapshotId: side.snapshotId,
    asOf: side.asOf,
    lookbackDays: side.lookbackDays,
    coverage: side.coverage,
  };
}

function locator(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 220 ||
    /[\uD800-\uDFFF]/u.test(value)
  )
    return null;
  // Keep the human-visible locator, without line breaks, control or formatting
  // characters. The pinned digest is not re-derived from this display text.
  return value.replace(/[\p{White_Space}\p{Cc}\p{Cf}]+/gu, " ").trim() || null;
}

function evidence(
  value: unknown,
  eventOn: string,
  firstAvailableOn: string,
  asOf: string,
  mode: Mode,
) {
  const source = fields(value, [
    "sourceId",
    "sha256",
    "kind",
    "locator",
    "publishedOn",
    "availableOn",
  ]);
  if (!source) return null;
  const typed =
    mode === "filing" ? validateFilingDisplayLocator(source.locator) : null;
  // Never carry free-form filing locators to a selected portable reference.
  // Preserve accepted structural coordinates byte-for-byte, and leave the
  // original comparison/packet untouched if this projection must be held.
  const displayLocator = typed
    ? typed.status === "ready"
      ? typed.display
      : null
    : locator(source.locator);
  if (
    !displayLocator ||
    !id(source.sourceId) ||
    typeof source.sha256 !== "string" ||
    source.sha256.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(source.sha256) ||
    (source.kind !== "primary" && source.kind !== "secondary") ||
    !utc(source.publishedOn) ||
    !utc(source.availableOn) ||
    source.publishedOn < eventOn ||
    source.availableOn < source.publishedOn ||
    source.availableOn < firstAvailableOn ||
    source.availableOn > asOf
  )
    return null;
  return {
    sourceId: source.sourceId,
    sha256: source.sha256,
    kind: source.kind,
    locator: displayLocator,
    publishedOn: source.publishedOn,
    availableOn: source.availableOn,
  };
}

function event(
  value: unknown,
  companyId: string,
  eventId: string,
  asOf: string,
  mode: Mode,
) {
  const input = fields(value, ["rank", "trigger"]);
  const trigger = fields(input?.trigger, [
    "companyId",
    "eventId",
    "dedupeKey",
    "kind",
    "eventOn",
    "firstAvailableOn",
    "score",
    "confidence",
    "evidenceCount",
    "evidence",
  ]);
  if (
    !input ||
    !trigger ||
    !boundedInteger(input.rank, 1, 100) ||
    trigger.companyId !== companyId ||
    trigger.eventId !== eventId ||
    trigger.dedupeKey !== `${companyId}/${eventId}` ||
    !kindName(trigger.kind) ||
    !utc(trigger.eventOn) ||
    !utc(trigger.firstAvailableOn) ||
    trigger.eventOn > trigger.firstAvailableOn ||
    trigger.firstAvailableOn > asOf ||
    !boundedInteger(trigger.score, 0, 100) ||
    !boundedInteger(trigger.evidenceCount, 1, 10_000) ||
    (trigger.confidence !== "primary-source" &&
      trigger.confidence !== "secondary-source-only")
  )
    return null;
  const refs = dense(trigger.evidence, limits.witnessesPerSide);
  if (!refs || refs.length === 0 || refs.length > trigger.evidenceCount)
    return null;
  const observed = new Set<string>();
  const sources: NonNullable<ReturnType<typeof evidence>>[] = [];
  for (const ref of refs) {
    const item = evidence(
      ref,
      trigger.eventOn,
      trigger.firstAvailableOn,
      asOf,
      mode,
    );
    if (!item) return null;
    const key = `${item.sha256}/${item.locator.toLowerCase()}`;
    // Match the evidence identity used for a single trigger; repeated source
    // rows must not become extra endorsements in exported files.
    if (observed.has(key)) return null;
    observed.add(key);
    sources.push(item);
  }
  if (
    (trigger.confidence === "primary-source") !==
    sources.some((s) => s.kind === "primary")
  )
    return null;
  sources.sort(
    (a, b) =>
      cmp(a.availableOn, b.availableOn) ||
      cmp(a.sha256, b.sha256) ||
      cmp(a.locator, b.locator),
  );
  return {
    kind: trigger.kind,
    eventOn: trigger.eventOn,
    firstAvailableOn: trigger.firstAvailableOn,
    triageScore: trigger.score,
    triageRank: input.rank,
    sourceBasis: trigger.confidence,
    sourceCount: trigger.evidenceCount,
    sources,
  };
}

type EventSide = NonNullable<ReturnType<typeof event>>;
type ShortlistRow = {
  dedupeKey: string;
  companyId: string;
  eventId: string;
  analystDecision: "watch";
  comparisonStatus: ExportStatus;
  comparisonReason: Reason;
  evidenceStatus: EvidenceStatus;
  before: EventSide | null;
  after: EventSide | null;
};
type Shortlist = {
  format: typeof exportFormat;
  version: 1;
  mode: Mode;
  scopeId: string;
  prior: NonNullable<ReturnType<typeof snapshot>>;
  current: NonNullable<ReturnType<typeof snapshot>>;
  boundary: string;
  rows: ShortlistRow[];
};

function csvCell(value: string | number): string {
  let display = String(value);
  // CSV quoting alone doesn't make a label a safe spreadsheet cell. Use its
  // compatibility-normalized leading text for detection, without rewriting it.
  if (
    typeof value === "string" &&
    /^[\p{White_Space}\p{Cc}\p{Cf}]*[=+\-@−]/u.test(value.normalize("NFKC"))
  )
    display = "'" + display;
  return `"${display.replaceAll('"', '""')}"`;
}

function csv(shortlist: Shortlist): string {
  const columns = [
    "schema_version",
    "mode",
    "scope_id",
    "prior_snapshot_id",
    "current_snapshot_id",
    "prior_as_of_utc",
    "current_as_of_utc",
    "prior_coverage",
    "current_coverage",
    "company_id",
    "event_id",
    "analyst_decision",
    "comparison_status",
    "comparison_reason",
    "evidence_status",
    "evidence_side",
    "event_kind",
    "event_on_utc",
    "event_first_available_utc",
    "heuristic_triage_score",
    "heuristic_triage_rank",
    "reported_source_basis",
    "source_count",
    "source_id",
    "source_type",
    "source_sha256",
    "source_locator",
    "source_published_utc",
    "source_available_utc",
    "provenance_limit",
  ];
  const lines = [columns.map(csvCell).join(",")];
  for (const row of shortlist.rows) {
    for (const side of ["before", "after"] as const) {
      const observation = row[side];
      if (!observation) continue;
      for (const source of observation.sources) {
        lines.push(
          [
            shortlist.version,
            shortlist.mode,
            shortlist.scopeId,
            shortlist.prior.snapshotId,
            shortlist.current.snapshotId,
            shortlist.prior.asOf,
            shortlist.current.asOf,
            shortlist.prior.coverage,
            shortlist.current.coverage,
            row.companyId,
            row.eventId,
            row.analystDecision,
            row.comparisonStatus,
            row.comparisonReason,
            row.evidenceStatus,
            side,
            observation.kind,
            observation.eventOn,
            observation.firstAvailableOn,
            observation.triageScore,
            observation.triageRank,
            observation.sourceBasis,
            observation.sourceCount,
            source.sourceId,
            source.kind,
            source.sha256,
            source.locator,
            source.publishedOn,
            source.availableOn,
            "supplied-reference-not-authenticated",
          ]
            .map(csvCell)
            .join(","),
        );
      }
    }
  }
  return lines.join("\r\n") + "\r\n";
}

const invalid = (issue: string): SourcingShortlistExport => ({
  status: "invalid-request",
  issue,
});

/**
 * Project a comparison produced by the trusted offline comparator and explicit
 * review choices into a portable file. Snapshot IDs must come from the
 * caller's trusted/pinned comparand selection, not imported review state.
 * Never restores decisions or executes,
 * fetches, authenticates or includes raw evidence. JSON is the portable data
 * format; CSV is a human-readable, text-escaped spreadsheet view.
 */
export function exportSourcingShortlist(
  comparison: unknown,
  decisions: unknown,
  options: { format: "json" | "csv" },
): SourcingShortlistExport {
  const format = fields(options, ["format"], true)?.format;
  if (format !== "json" && format !== "csv")
    return invalid("unsupported-format");
  const input = fields(comparison, [
    "status",
    "mode",
    "scopeId",
    "prior",
    "current",
    "rows",
  ]);
  if (
    input?.status !== "ok" ||
    !id(input.scopeId) ||
    (input.mode !== "synthetic" && input.mode !== "filing")
  )
    return invalid("comparison-unavailable");
  const prior = snapshot(input.prior, input.mode);
  const current = snapshot(input.current, input.mode);
  const rows = dense(input.rows, limits.comparisonRows);
  if (
    !prior ||
    !current ||
    !rows ||
    prior.lookbackDays !== current.lookbackDays ||
    prior.snapshotId === current.snapshotId ||
    prior.asOf >= current.asOf
  )
    return invalid("invalid-comparison");
  const decisionRows = dense(decisions, limits.decisions);
  if (!decisionRows) return invalid("invalid-decisions");
  const seenDecisions = new Set<string>();
  const watch = new Set<string>();
  for (const raw of decisionRows) {
    const d = fields(
      raw,
      ["dedupeKey", "scopeId", "snapshotId", "decision"],
      true,
    );
    if (
      !d ||
      !rowId(d.dedupeKey) ||
      !id(d.scopeId) ||
      !id(d.snapshotId) ||
      (d.decision !== "watch" &&
        d.decision !== "review" &&
        d.decision !== "pass")
    )
      return invalid("invalid-decisions");
    const scopedKey = `${d.scopeId}/${d.snapshotId}/${d.dedupeKey}`;
    if (seenDecisions.has(scopedKey)) return invalid("duplicate-decisions");
    seenDecisions.add(scopedKey);
    if (
      d.scopeId === input.scopeId &&
      d.snapshotId === current.snapshotId &&
      d.decision === "watch"
    )
      watch.add(d.dedupeKey);
  }
  const shortlist: Shortlist = {
    format: exportFormat,
    version: 1,
    mode: input.mode,
    scopeId: input.scopeId,
    prior,
    current,
    boundary:
      (input.mode === "synthetic" ? "Fictional examples. " : "") + boundary,
    rows: [],
  };
  const seenRows = new Set<string>();
  for (const raw of rows) {
    const row = fields(raw, [
      "id",
      "companyId",
      "eventId",
      "status",
      "reason",
      "before",
      "after",
    ]);
    if (
      !row ||
      !id(row.companyId) ||
      !id(row.eventId) ||
      row.id !== `${row.companyId}/${row.eventId}` ||
      seenRows.has(row.id)
    )
      return invalid("invalid-comparison-row");
    seenRows.add(row.id);
    if (row.status === "review" || row.status === "not-visible-in-slice")
      continue;
    if (
      row.status !== "new" &&
      row.status !== "changed" &&
      row.status !== "unchanged" &&
      row.status !== "not-reobserved"
    )
      return invalid("invalid-comparison-row");
    if (!watch.has(row.id)) continue;
    if (!allowedReason(row.reason, row.status))
      return invalid("invalid-comparison-row");
    // A disappearing prior review item has no ranked evidence to carry.
    if (
      row.status === "not-reobserved" &&
      row.before === null &&
      row.after === null
    )
      continue;
    if (shortlist.rows.length >= limits.shortlistedRows)
      return invalid("shortlist-row-limit");
    const before =
      row.before === null
        ? null
        : event(row.before, row.companyId, row.eventId, prior.asOf, input.mode);
    const after =
      row.after === null
        ? null
        : event(
            row.after,
            row.companyId,
            row.eventId,
            current.asOf,
            input.mode,
          );
    const historical = row.status === "not-reobserved";
    if (
      (historical &&
        (!before || row.after !== null || current.coverage !== "complete")) ||
      (row.status === "new" &&
        (row.before !== null || !after || prior.coverage !== "complete")) ||
      (row.status === "changed" &&
        row.reason === "previously-in-review" &&
        (row.before !== null || !after)) ||
      ((row.status === "changed" || row.status === "unchanged") &&
        row.reason !== "previously-in-review" &&
        (!before || !after))
    )
      return invalid("invalid-selected-evidence");
    shortlist.rows.push({
      dedupeKey: row.id,
      companyId: row.companyId,
      eventId: row.eventId,
      analystDecision: "watch",
      comparisonStatus: row.status,
      comparisonReason: row.reason,
      evidenceStatus: historical ? "historical-only" : "current-snapshot",
      before,
      after,
    });
  }
  shortlist.rows.sort((a, b) => cmp(a.dedupeKey, b.dedupeKey));
  const text =
    format === "csv"
      ? csv(shortlist)
      : JSON.stringify(shortlist, null, 2) + "\n";
  if (new TextEncoder().encode(text).byteLength > limits.bytes)
    return invalid("shortlist-byte-limit");
  return { status: "ok", format, rows: shortlist.rows.length, text };
}
