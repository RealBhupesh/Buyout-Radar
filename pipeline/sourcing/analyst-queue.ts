/** Optional offline analyst queues. Takes in-process report/comparison outputs;
 * raw packets must pass their existing intake/comparison path first. */
import type {
  SourcingReport,
  SourcingTrigger,
} from "../../packages/engine/src/sourcing.ts";
import type {
  SourcingComparison,
  SourcingComparisonRow,
  SourcingSnapshot,
} from "./compare-snapshots.ts";

export interface DatedSourcingWatch {
  scopeId: string;
  snapshotId: string;
  dedupeKey: string;
  decision: "watch";
  /** Canonical UTC instant at which the analyst explicitly made this decision. */
  authorizedOn: string;
  /** Canonical UTC instant, not inferred from signal age or strength. */
  dueOn: string;
  anchor: { sourceId: string; sha256: string; locator: string };
}

export interface SourcingAnalystPlanInput {
  current: SourcingSnapshot;
  comparison?: SourcingComparison;
  watches?: readonly DatedSourcingWatch[];
  discoveryBudget?: number;
  followUpBudget?: number;
  diversification?: {
    maxPerSector: number;
    assignments: readonly { companyId: string; sectorId: string }[];
  };
}

type DiscoveryItem = {
  companyId: string;
  dedupeKey: string;
  originalRank: number;
  score: number;
  confidence: SourcingTrigger["confidence"];
  eventOn: string;
  firstAvailableOn: string;
  sectorId: string | null;
};
type DisplacedItem = Pick<
  DiscoveryItem,
  "companyId" | "dedupeKey" | "originalRank" | "sectorId"
> & { reason: "sector-cap" };
type FollowUpItem = {
  companyId: string;
  dedupeKey: string;
  authorizedOn: string;
  dueOn: string;
  evidenceStatus: "current-snapshot" | "historical-only";
  notReobservedReason: "aged-out" | "not-found-in-current-window" | null;
  boundSnapshotId: string;
  anchorSourceId: string;
  anchorSha256: string;
};
type HeldWatch = {
  dedupeKey: string | null;
  reason:
    | "invalid-watch"
    | "ambiguous-watch"
    | "outside-scope"
    | "comparison-unavailable"
    | "current-evidence-held"
    | "snapshot-mismatch"
    | "anchor-unavailable"
    | "authorization-too-early";
};

const maxBudget = 5;
const maxWatches = 200;
const maxVisibleCompanies = 100;
const maxComparisons = 1_200;
const boundary =
  "Offline analyst queue over supplied snapshots only. Follow-up dates are explicit analyst decisions, not evidence of urgency, a new event, or withdrawal. Sector caps only reorder selection within the visible ranked slice and do not change scores or authenticate sources.";

type DiscoveryLane = {
  budget: number;
  diversified: boolean;
  /** Only the opt-in lane requires and reports cross-snapshot clearance. */
  comparisonGate?: {
    status: "matched" | "unavailable";
    held: (Pick<DiscoveryItem, "companyId" | "dedupeKey" | "originalRank"> & {
      reason: "review" | "not-visible-in-slice" | "not-in-comparison";
    })[];
  };
  maxPerSector: number | null;
  visibleCandidates: number;
  eligibleCompanies: number;
  selected: DiscoveryItem[];
  displaced: DisplacedItem[];
};
type FollowUpLane = {
  budget: number;
  selected: FollowUpItem[];
  deferred: FollowUpItem[];
  upcomingCount: number;
  nextDueOn: string | null;
  futureAuthorizationCount: number;
  held: HeldWatch[];
  overlapCompanyIds: string[];
};

export type SourcingAnalystPlan =
  | { status: "invalid-request"; issue: "invalid-current" | "invalid-options" }
  | {
      status: "ok";
      schemaVersion: 1;
      scopeId: string;
      snapshotId: string;
      asOf: string;
      mode: SourcingReport["mode"];
      boundary: string;
      discovery: DiscoveryLane;
      followUp: FollowUpLane;
    };

const compare = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 70 &&
  /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);
const sha = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length === 64 &&
  /^[a-f0-9]{64}$/.test(value);
const boundedInt = (
  value: unknown,
  min: number,
  max: number,
): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  min <= value &&
  value <= max;

function utc(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length !== 24 ||
    !/^(?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)
  )
    return false;
  const stamp = new Date(value);
  return Number.isFinite(stamp.getTime()) && stamp.toISOString() === value;
}

function exactFields<const K extends readonly string[]>(
  value: unknown,
  fields: K,
): Record<K[number], unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  if (Reflect.ownKeys(value).length !== fields.length) return null;
  const result = Object.create(null) as Record<string, unknown>;
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
      return null;
    result[field] = descriptor.value;
  }
  return result;
}

function dense(value: unknown, limit: number): unknown[] | null {
  if (!Array.isArray(value) || value.length > limit) return null;
  const entries: unknown[] = [];
  for (let i = 0; i < value.length; i++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(i));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
      return null;
    entries.push(descriptor.value);
  }
  return entries;
}

function validKey(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 141) return false;
  const parts = value.split("/");
  return parts.length === 2 && id(parts[0]) && id(parts[1]);
}

function decodeWatch(value: unknown): DatedSourcingWatch | null {
  const watch = exactFields(value, [
    "scopeId",
    "snapshotId",
    "dedupeKey",
    "decision",
    "authorizedOn",
    "dueOn",
    "anchor",
  ]);
  const anchor = exactFields(watch?.anchor, ["sourceId", "sha256", "locator"]);
  if (
    !watch ||
    !anchor ||
    watch.decision !== "watch" ||
    !id(watch.scopeId) ||
    !id(watch.snapshotId) ||
    !validKey(watch.dedupeKey) ||
    !utc(watch.authorizedOn) ||
    !utc(watch.dueOn) ||
    watch.dueOn < watch.authorizedOn ||
    !id(anchor.sourceId) ||
    !sha(anchor.sha256) ||
    typeof anchor.locator !== "string" ||
    anchor.locator.length === 0 ||
    anchor.locator.length > 220 ||
    anchor.locator !== anchor.locator.trim() ||
    /[\p{Cc}\p{Cf}]/u.test(anchor.locator)
  )
    return null;
  return {
    scopeId: watch.scopeId,
    snapshotId: watch.snapshotId,
    dedupeKey: watch.dedupeKey,
    decision: watch.decision,
    authorizedOn: watch.authorizedOn,
    dueOn: watch.dueOn,
    anchor: {
      sourceId: anchor.sourceId,
      sha256: anchor.sha256,
      locator: anchor.locator,
    },
  };
}

function sectors(options: unknown) {
  const config = exactFields(options, ["maxPerSector", "assignments"]);
  const entries = dense(config?.assignments, 500);
  if (!config || !boundedInt(config.maxPerSector, 1, maxBudget) || !entries)
    return null;
  const assignments = new Map<string, string>();
  for (const entry of entries) {
    const row = exactFields(entry, ["companyId", "sectorId"]);
    if (
      !row ||
      !id(row.companyId) ||
      !id(row.sectorId) ||
      assignments.has(row.companyId)
    )
      return null;
    assignments.set(row.companyId, row.sectorId);
  }
  return { assignments, maxPerSector: config.maxPerSector };
}

function validTrigger(
  trigger: SourcingTrigger | null | undefined,
  companyId: string,
  asOf: string,
): trigger is SourcingTrigger {
  return (
    !!trigger &&
    id(trigger.eventId) &&
    trigger.companyId === companyId &&
    trigger.dedupeKey === companyId + "/" + trigger.eventId &&
    utc(trigger.eventOn) &&
    utc(trigger.firstAvailableOn) &&
    trigger.eventOn <= trigger.firstAvailableOn &&
    trigger.firstAvailableOn <= asOf &&
    typeof trigger.score === "number" &&
    Number.isFinite(trigger.score) &&
    (trigger.confidence === "primary-source" ||
      trigger.confidence === "secondary-source-only") &&
    Array.isArray(trigger.evidence) &&
    trigger.evidence.length > 0 &&
    trigger.evidence.length <= 6
  );
}

/** Bind the report's existing rank and retained triggers without recomputing it. */
function collectCurrent(current: SourcingSnapshot | null | undefined) {
  const report = current?.report;
  if (
    !current ||
    !id(current.scopeId) ||
    !id(current.snapshotId) ||
    (current.intakeStatus !== undefined &&
      current.intakeStatus !== "ok" &&
      current.intakeStatus !== "partial") ||
    report?.status !== "ok" ||
    !utc(report.asOf) ||
    (report.mode !== "synthetic" && report.mode !== "filing") ||
    !boundedInt(report.lookbackDays, 1, 366) ||
    !Array.isArray(report.candidates) ||
    report.candidates.length > maxVisibleCompanies ||
    !boundedInt(
      report.counts?.eligibleCompanies,
      report.candidates.length,
      10_000,
    )
  )
    return null;
  const companies = new Set<string>();
  const allTriggers = new Map<string, SourcingTrigger>();
  for (const row of report.candidates) {
    if (
      !id(row?.companyId) ||
      companies.has(row.companyId) ||
      !validTrigger(row.trigger, row.companyId, report.asOf) ||
      row.score !== row.trigger.score ||
      row.confidence !== row.trigger.confidence ||
      !Array.isArray(row.triggers) ||
      row.triggers.length === 0 ||
      row.triggers.length > 5 ||
      row.trigger.dedupeKey !== row.triggers[0]?.dedupeKey
    )
      return null;
    companies.add(row.companyId);
    for (const trigger of row.triggers) {
      if (
        !validTrigger(trigger, row.companyId, report.asOf) ||
        allTriggers.has(trigger.dedupeKey)
      )
        return null;
      allTriggers.set(trigger.dedupeKey, trigger);
    }
  }
  return { current, report, asOf: report.asOf, allTriggers };
}
type Current = NonNullable<ReturnType<typeof collectCurrent>>;

function compareRows(
  current: Current,
  comparison: SourcingComparison | undefined,
) {
  if (
    comparison?.status !== "ok" ||
    comparison.mode !== current.report.mode ||
    comparison.scopeId !== current.current.scopeId ||
    !comparison.current ||
    !comparison.prior ||
    comparison.current.snapshotId !== current.current.snapshotId ||
    comparison.current.asOf !== current.asOf ||
    comparison.current.lookbackDays !== current.report.lookbackDays ||
    comparison.prior.lookbackDays !== current.report.lookbackDays ||
    comparison.current.mode !== current.report.mode ||
    comparison.prior.mode !== current.report.mode ||
    comparison.prior.snapshotId === current.current.snapshotId ||
    !id(comparison.prior.snapshotId) ||
    !utc(comparison.prior.asOf) ||
    comparison.prior.asOf >= current.asOf ||
    !Array.isArray(comparison.rows) ||
    comparison.rows.length > maxComparisons
  )
    return null;
  const rows = new Map<string, SourcingComparisonRow>();
  for (const row of comparison.rows) {
    if (
      !id(row?.companyId) ||
      !id(row.eventId) ||
      row.id !== row.companyId + "/" + row.eventId ||
      rows.has(row.id)
    )
      return null;
    rows.set(row.id, row);
  }
  return { rows, prior: comparison.prior, current: comparison.current };
}

function witness(
  trigger: SourcingTrigger,
  anchor: DatedSourcingWatch["anchor"],
  asOf: string,
) {
  return trigger.evidence.find(
    (item) =>
      item?.sourceId === anchor.sourceId &&
      item.sha256 === anchor.sha256 &&
      item.locator === anchor.locator &&
      utc(item.publishedOn) &&
      utc(item.availableOn) &&
      trigger.eventOn <= item.publishedOn &&
      item.publishedOn <= item.availableOn &&
      trigger.firstAvailableOn <= item.availableOn &&
      item.availableOn <= asOf,
  );
}

function followUpItem(
  watch: DatedSourcingWatch,
  current: Current,
  comparison: ReturnType<typeof compareRows>,
): FollowUpItem | HeldWatch {
  // Diagnostics may name only an actual row in the matched scoped comparison.
  // A syntactically valid key in the watch is not evidence of that row.
  const row = comparison?.rows.get(watch.dedupeKey);
  const hold = (reason: HeldWatch["reason"]): HeldWatch => ({
    dedupeKey: row?.id ?? null,
    reason,
  });
  if (!comparison) return hold("comparison-unavailable");
  if (
    !row ||
    row.status === "review" ||
    row.status === "not-visible-in-slice" ||
    row.afterReview ||
    row.beforeReview
  )
    return hold("current-evidence-held");
  const isPrior = watch.snapshotId === comparison.prior.snapshotId;
  if (!isPrior && watch.snapshotId !== comparison.current.snapshotId)
    return hold("snapshot-mismatch");
  const boundSnapshot = isPrior ? comparison.prior : comparison.current;
  const origin = (isPrior ? row.before : row.after)?.trigger;
  if (
    !validTrigger(origin, row.companyId, boundSnapshot.asOf) ||
    origin.dedupeKey !== watch.dedupeKey
  )
    return hold("anchor-unavailable");
  const anchor = witness(origin, watch.anchor, boundSnapshot.asOf);
  if (!anchor) return hold("anchor-unavailable");
  if (
    watch.authorizedOn < boundSnapshot.asOf ||
    watch.authorizedOn < anchor.availableOn
  )
    return hold("authorization-too-early");
  let notReobservedReason: FollowUpItem["notReobservedReason"] = null;
  const visible = current.allTriggers.get(watch.dedupeKey);
  if (row.status === "not-reobserved") {
    if (
      !isPrior ||
      row.after !== null ||
      visible ||
      current.current.intakeStatus === "partial" ||
      comparison.current.coverage !== "complete" ||
      (row.reason !== "aged-out" &&
        row.reason !== "not-found-in-current-window")
    )
      return hold("current-evidence-held");
    notReobservedReason = row.reason;
  } else {
    const next = row.after?.trigger;
    if (
      (row.status !== "new" &&
        row.status !== "changed" &&
        row.status !== "unchanged") ||
      !visible ||
      !validTrigger(next, row.companyId, current.asOf) ||
      next.dedupeKey !== watch.dedupeKey ||
      visible.eventOn !== next.eventOn ||
      visible.kind !== next.kind ||
      // Reclassification of the same canonical event needs a new explicit
      // decision. Older authorization does not follow a revised identity.
      next.eventOn !== origin.eventOn ||
      next.kind !== origin.kind ||
      !witness(next, watch.anchor, current.asOf) ||
      !witness(visible, watch.anchor, current.asOf)
    )
      return hold("current-evidence-held");
  }
  return {
    companyId: row.companyId,
    dedupeKey: watch.dedupeKey,
    authorizedOn: watch.authorizedOn,
    dueOn: watch.dueOn,
    evidenceStatus: notReobservedReason
      ? "historical-only"
      : "current-snapshot",
    notReobservedReason,
    boundSnapshotId: watch.snapshotId,
    anchorSourceId: anchor.sourceId,
    anchorSha256: anchor.sha256,
  };
}

export function planSourcingAnalystQueue(
  input: SourcingAnalystPlanInput,
): SourcingAnalystPlan {
  const current = collectCurrent(input?.current);
  if (!current) return { status: "invalid-request", issue: "invalid-current" };
  const discoveryBudget =
    input.discoveryBudget === undefined ? maxBudget : input.discoveryBudget;
  const followUpBudget =
    input.followUpBudget === undefined ? maxBudget : input.followUpBudget;
  const diversification =
    input.diversification === undefined ? null : sectors(input.diversification);
  const watches =
    input.watches === undefined ? [] : dense(input.watches, maxWatches);
  if (
    !boundedInt(discoveryBudget, 0, maxBudget) ||
    !boundedInt(followUpBudget, 0, maxBudget) ||
    (input.diversification !== undefined && diversification === null) ||
    !watches
  )
    return { status: "invalid-request", issue: "invalid-options" };

  const comparison = compareRows(current, input.comparison);
  const discovery: DiscoveryLane = {
    budget: discoveryBudget,
    diversified: diversification !== null,
    maxPerSector: diversification?.maxPerSector ?? null,
    visibleCandidates: current.report.candidates.length,
    eligibleCompanies: current.report.counts.eligibleCompanies,
    selected: [],
    displaced: [],
  };
  if (diversification)
    discovery.comparisonGate = {
      status: comparison ? "matched" : "unavailable",
      held: [],
    };
  const gate = discovery.comparisonGate;
  // A null (unmapped) sector is one explicit bucket, never evidence of diversity.
  const selectedBySector = new Map<string | null, number>();
  for (const [index, row] of current.report.candidates.entries()) {
    if (gate?.status === "unavailable") break;
    const { companyId, trigger } = row;
    const original = {
      companyId,
      dedupeKey: trigger.dedupeKey,
      originalRank: index + 1,
    };
    if (gate) {
      // Work on the actual ranked anchor, not any alternative event for that issuer.
      const compared = comparison?.rows.get(trigger.dedupeKey);
      const after = compared?.after?.trigger;
      const reason =
        compared?.status === "review" ||
        compared?.status === "not-visible-in-slice"
          ? compared.status
          : !after ||
              (compared?.status !== "new" &&
                compared?.status !== "changed" &&
                compared?.status !== "unchanged") ||
              compared.after?.rank !== original.originalRank ||
              after.dedupeKey !== trigger.dedupeKey ||
              after.eventOn !== trigger.eventOn ||
              after.kind !== trigger.kind ||
              after.score !== trigger.score ||
              after.confidence !== trigger.confidence ||
              after.firstAvailableOn !== trigger.firstAvailableOn ||
              after.evidenceCount !== trigger.evidenceCount ||
              !Array.isArray(after.evidence) ||
              after.evidence.length !== trigger.evidence.length ||
              trigger.evidence.some((source, i) => {
                const observed = after.evidence[i];
                return (
                  !source ||
                  !observed ||
                  source.sourceId !== observed.sourceId ||
                  source.sha256 !== observed.sha256 ||
                  source.locator !== observed.locator ||
                  source.kind !== observed.kind ||
                  source.publishedOn !== observed.publishedOn ||
                  source.availableOn !== observed.availableOn
                );
              })
            ? "not-in-comparison"
            : null;
      if (reason) {
        gate.held.push({ ...original, reason });
        continue;
      }
    }
    if (discovery.selected.length === discoveryBudget) {
      if (gate) continue; // Still disclose bounded held anchors in the visible slice.
      break;
    }
    const sectorId = diversification?.assignments.get(companyId) ?? null;
    const n = selectedBySector.get(sectorId) ?? 0;
    if (diversification && n >= diversification.maxPerSector) {
      if (original.originalRank <= discoveryBudget)
        discovery.displaced.push({
          ...original,
          sectorId,
          reason: "sector-cap",
        });
      continue;
    }
    discovery.selected.push({
      ...original,
      sectorId,
      score: row.score,
      confidence: row.confidence,
      eventOn: row.trigger.eventOn,
      firstAvailableOn: row.trigger.firstAvailableOn,
    });
    selectedBySector.set(sectorId, n + 1);
  }

  const followUp: FollowUpLane = {
    budget: followUpBudget,
    selected: [],
    deferred: [],
    upcomingCount: 0,
    nextDueOn: null,
    futureAuthorizationCount: 0,
    held: [],
    overlapCompanyIds: [],
  };
  const byKey = new Map<string, DatedSourcingWatch | null>();
  for (const raw of watches) {
    const watch = decodeWatch(raw);
    if (!watch) {
      followUp.held.push({ reason: "invalid-watch", dedupeKey: null });
      continue;
    }
    if (watch.scopeId !== current.current.scopeId) {
      followUp.held.push({ reason: "outside-scope", dedupeKey: null });
      continue;
    }
    if (watch.authorizedOn > current.asOf) {
      // Count-only audit; never alter today's selection or reveal a future key.
      followUp.futureAuthorizationCount++;
      continue;
    }
    const previous = byKey.get(watch.dedupeKey);
    if (previous === undefined) byKey.set(watch.dedupeKey, watch);
    else if (
      previous !== null &&
      JSON.stringify(previous) !== JSON.stringify(watch)
    )
      byKey.set(watch.dedupeKey, null);
  }

  const due: FollowUpItem[] = [];
  for (const [dedupeKey, watch] of byKey) {
    if (!watch) {
      followUp.held.push({
        reason: "ambiguous-watch",
        dedupeKey: comparison?.rows.get(dedupeKey)?.id ?? null,
      });
      continue;
    }
    const item = followUpItem(watch, current, comparison);
    if ("reason" in item) {
      followUp.held.push(item);
    } else if (item.dueOn > current.asOf) {
      followUp.upcomingCount++;
      if (!followUp.nextDueOn || item.dueOn < followUp.nextDueOn)
        followUp.nextDueOn = item.dueOn;
    } else {
      due.push(item);
    }
  }
  due.sort(
    (a, b) => compare(a.dueOn, b.dueOn) || compare(a.dedupeKey, b.dedupeKey),
  );
  followUp.selected = due.slice(0, followUpBudget);
  followUp.deferred = due.slice(followUpBudget);
  followUp.held.sort(
    (a, b) =>
      compare(a.dedupeKey ?? "", b.dedupeKey ?? "") ||
      compare(a.reason, b.reason),
  );
  const discoveryCompanies = new Set(
    discovery.selected.map((row) => row.companyId),
  );
  followUp.overlapCompanyIds = [
    ...new Set(followUp.selected.map((row) => row.companyId)),
  ]
    .filter((companyId) => discoveryCompanies.has(companyId))
    .sort(compare);

  return {
    status: "ok",
    schemaVersion: 1,
    scopeId: current.current.scopeId,
    snapshotId: current.current.snapshotId,
    asOf: current.asOf,
    mode: current.report.mode,
    boundary:
      (current.report.mode === "synthetic" ? "Synthetic examples. " : "") +
      boundary,
    discovery,
    followUp,
  };
}
