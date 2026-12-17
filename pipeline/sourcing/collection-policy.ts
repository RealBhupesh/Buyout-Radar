import { createHash } from "node:crypto";

/** Operator-controlled registry, which must not be populated from a response or a packet. */
export interface ApprovedCollectionSource {
  sourceId: string;
  companyId: string;
  url: string;
  kind: "financial-table" | "press-release";
  sourceKind: "primary" | "secondary";
  approval: {
    status: "approved" | "revoked" | "pending";
    reviewedAt: string | null;
    expiresAt: string | null;
  };
  robots: {
    status: "allowed" | "disallowed" | "unknown";
    checkedAt: string | null;
    expiresAt: string | null;
  };
  minIntervalSeconds: number;
  retry: {
    baseSeconds: number;
    maxSeconds: number;
    maxConsecutiveFailures: number;
  };
}

export type CollectionOutcome =
  "succeeded" | "not-modified" | "transient-failure" | "permanent-failure";
export interface CollectionCheckpoint {
  sourceId: string;
  url: string;
  /** Bind the historical receipt to the exact reviewed collection policy. */
  policySha256: string;
  lastAttemptAt: string;
  lastOutcome: CollectionOutcome;
  consecutiveFailures: number;
}

export interface CollectionPlanInput {
  sourceId: string;
  /** Explicit trusted operator UTC instant. No ambient clock is read. */
  now: string;
  previous?: CollectionCheckpoint | null;
}
export type CollectionHoldReason =
  | "invalid-request"
  | "invalid-registry"
  | "unknown-source"
  | "approval-not-granted"
  | "approval-not-current"
  | "robots-not-allowed"
  | "robots-not-current"
  | "invalid-checkpoint"
  | "checkpoint-policy-mismatch"
  | "checkpoint-in-future"
  | "checkpoint-outside-policy-window"
  | "permanent-failure"
  | "retry-budget-exhausted"
  | "minimum-interval"
  | "retry-backoff"
  | "policy-expires-before-next-attempt";

export type CollectionPlan =
  | {
      status: "ready";
      source: ApprovedCollectionSource & {
        policySha256: string;
        redirect: "error";
      };
      now: string;
    }
  | { status: "held"; reason: CollectionHoldReason; nextEligibleAt?: string };

const sourceFields = [
  "sourceId",
  "companyId",
  "url",
  "kind",
  "sourceKind",
  "approval",
  "robots",
  "minIntervalSeconds",
  "retry",
];
const checkpointFields = [
  "sourceId",
  "url",
  "policySha256",
  "lastAttemptAt",
  "lastOutcome",
  "consecutiveFailures",
];
const maxSources = 64;
const maxFailures = 8;
const week = 7 * 86400;
const interval = (x: unknown): x is number =>
  typeof x === "number" && Number.isInteger(x) && x >= 60 && x <= week;
const id = (x: unknown): x is string =>
  typeof x === "string" &&
  x.length <= 70 &&
  x.trim() === x &&
  /^[a-z0-9][a-z0-9-]{0,69}$/.test(x);
const held = (
  reason: CollectionHoldReason,
  nextEligibleAt?: string,
): CollectionPlan =>
  nextEligibleAt
    ? { status: "held", reason, nextEligibleAt }
    : { status: "held", reason };

/** Require declared enumerable JSON data, not inherited values or accessors. */
function record(
  value: unknown,
  fields: readonly string[],
  optional?: string,
): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const keys = Reflect.ownKeys(value);
  if (
    keys.length !== fields.length &&
    !(optional && keys.length === fields.length + 1 && keys.includes(optional))
  )
    return null;
  const names =
    optional && keys.includes(optional) ? [...fields, optional] : fields;
  const entries: [string, unknown][] = [];
  for (const name of names) {
    const d = Object.getOwnPropertyDescriptor(value, name);
    if (!d?.enumerable || !Object.hasOwn(d, "value")) return null;
    entries.push([name, d.value]);
  }
  return Object.fromEntries(entries);
}

function instant(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 24 || value !== value.trim())
    return null;
  const match =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z$/.exec(
      value,
    );
  if (!match) return null;
  const canonical = match[1] + "." + (match[2] ?? "").padEnd(3, "0") + "Z";
  const date = new Date(canonical);
  return Number.isFinite(date.getTime()) && date.toISOString() === canonical
    ? canonical
    : null;
}

function fixedUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    /[^\x21-\x7e]|\\|%(?![0-9a-fA-F]{2})|%(?:0[0-9a-f]|1[0-9a-f]|7f|2f|5c|3f|23)/i.test(
      value,
    )
  )
    return false;
  // Reject aliases of the same reviewed path (e.g. %61 for 'a' or
  // lowercase escapes). This keeps URL-specific cooldowns unambiguous.
  const canonical = value.replace(/%[0-9a-f]{2}/gi, (escape) => {
    const ch = String.fromCharCode(Number.parseInt(escape.slice(1), 16));
    return /^[a-z0-9._~-]$/i.test(ch) ? ch : escape.toUpperCase();
  });
  if (canonical !== value) return false;
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)$/.exec(value);
  const host = parts?.[1] ?? "";
  if (
    !parts ||
    host.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(
      host,
    ) ||
    /(?:^|\.)(?:localhost|local|internal|localdomain|home\.arpa)$/.test(host)
  )
    return false;
  try {
    const url = new URL(value);
    // Do not silently canonicalize a path different from the reviewed one.
    return (
      url.href === value && url.hostname === host && url.pathname === parts[2]
    );
  } catch {
    return false;
  }
}

function calendarWindow(start: unknown, finish: unknown, required: boolean) {
  if (!required && start === null && finish === null)
    return { start: null, finish: null };
  const startAt = instant(start);
  const finishAt = instant(finish);
  return startAt && finishAt && startAt < finishAt
    ? { start: startAt, finish: finishAt }
    : null;
}

function source(value: unknown): ApprovedCollectionSource | null {
  const f = record(value, sourceFields);
  if (
    !f ||
    !id(f.sourceId) ||
    !id(f.companyId) ||
    !fixedUrl(f.url) ||
    (f.kind !== "financial-table" && f.kind !== "press-release") ||
    (f.sourceKind !== "primary" && f.sourceKind !== "secondary") ||
    !interval(f.minIntervalSeconds)
  )
    return null;
  const a = record(f.approval, ["status", "reviewedAt", "expiresAt"]);
  const r = record(f.robots, ["status", "checkedAt", "expiresAt"]);
  const retry = record(f.retry, [
    "baseSeconds",
    "maxSeconds",
    "maxConsecutiveFailures",
  ]);
  if (
    !a ||
    (a.status !== "approved" &&
      a.status !== "pending" &&
      a.status !== "revoked") ||
    !r ||
    (r.status !== "allowed" &&
      r.status !== "disallowed" &&
      r.status !== "unknown") ||
    !retry ||
    !interval(retry.baseSeconds) ||
    !interval(retry.maxSeconds) ||
    retry.baseSeconds > retry.maxSeconds ||
    typeof retry.maxConsecutiveFailures !== "number" ||
    !Number.isInteger(retry.maxConsecutiveFailures) ||
    retry.maxConsecutiveFailures < 1 ||
    retry.maxConsecutiveFailures > maxFailures
  )
    return null;
  const approval = calendarWindow(
    a.reviewedAt,
    a.expiresAt,
    a.status === "approved",
  );
  const robots = calendarWindow(
    r.checkedAt,
    r.expiresAt,
    r.status === "allowed",
  );
  if (!approval || !robots) return null;
  return {
    sourceId: f.sourceId,
    companyId: f.companyId,
    url: f.url,
    kind: f.kind,
    sourceKind: f.sourceKind,
    approval: {
      status: a.status,
      reviewedAt: approval.start,
      expiresAt: approval.finish,
    },
    robots: {
      status: r.status,
      checkedAt: robots.start,
      expiresAt: robots.finish,
    },
    minIntervalSeconds: f.minIntervalSeconds,
    retry: {
      baseSeconds: retry.baseSeconds,
      maxSeconds: retry.maxSeconds,
      maxConsecutiveFailures: retry.maxConsecutiveFailures,
    },
  };
}

const digest = (s: ApprovedCollectionSource) =>
  createHash("sha256")
    .update(JSON.stringify(["buyout-offline-collection-policy-v1", s]), "utf8")
    .digest("hex");
function checkpoint(value: unknown): CollectionCheckpoint | null {
  const p = record(value, checkpointFields);
  if (
    !p ||
    !id(p.sourceId) ||
    !fixedUrl(p.url) ||
    typeof p.policySha256 !== "string" ||
    p.policySha256.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(p.policySha256)
  )
    return null;
  const lastAttemptAt = instant(p.lastAttemptAt);
  const outcome = p.lastOutcome;
  const failures = p.consecutiveFailures;
  if (
    !lastAttemptAt ||
    typeof failures !== "number" ||
    !Number.isInteger(failures) ||
    (outcome !== "succeeded" &&
      outcome !== "not-modified" &&
      outcome !== "transient-failure" &&
      outcome !== "permanent-failure")
  )
    return null;
  const failed =
    outcome === "transient-failure" || outcome === "permanent-failure";
  if (failed ? failures < 1 || failures > maxFailures : failures !== 0)
    return null;
  return {
    sourceId: p.sourceId,
    url: p.url,
    policySha256: p.policySha256,
    lastAttemptAt,
    lastOutcome: outcome,
    consecutiveFailures: failures,
  };
}

/**
 * Pure, advisory planning only. A ready plan is not an authorization to access
 * a network. Any eventual transport would need separate checks and zero redirects.
 * A past checkpoint never renews an approval or a robots decision.
 * Ready does not reserve a slot or serialize competing callers.
 */
export function planOfflineCollection(
  input: CollectionPlanInput,
  registry: readonly ApprovedCollectionSource[],
): CollectionPlan {
  const request = record(input, ["sourceId", "now"], "previous");
  if (!request || !id(request.sourceId)) return held("invalid-request");
  const now = instant(request.now);
  if (!now) return held("invalid-request");
  if (!Array.isArray(registry) || registry.length > maxSources)
    return held("invalid-registry");

  const seen = new Set<string>();
  const urls = new Set<string>();
  let selected: ApprovedCollectionSource | null = null;
  for (let index = 0; index < registry.length; index++) {
    const d = Object.getOwnPropertyDescriptor(registry, String(index));
    const item = d && Object.hasOwn(d, "value") ? source(d.value) : null;
    if (!item || seen.has(item.sourceId) || urls.has(item.url))
      return held("invalid-registry");
    seen.add(item.sourceId);
    urls.add(item.url);
    if (item.sourceId === request.sourceId) selected = item;
  }
  if (!selected) return held("unknown-source");
  const { approval, robots, retry } = selected;
  if (approval.status !== "approved") return held("approval-not-granted");
  if (
    !approval.reviewedAt ||
    !approval.expiresAt ||
    now < approval.reviewedAt ||
    now >= approval.expiresAt
  )
    return held("approval-not-current");
  if (robots.status !== "allowed") return held("robots-not-allowed");
  if (
    !robots.checkedAt ||
    !robots.expiresAt ||
    now < robots.checkedAt ||
    now >= robots.expiresAt
  )
    return held("robots-not-current");

  const policySha256 = digest(selected);
  if (request.previous !== null && request.previous !== undefined) {
    const previous = checkpoint(request.previous);
    if (!previous) return held("invalid-checkpoint");
    if (
      previous.sourceId !== selected.sourceId ||
      previous.url !== selected.url ||
      previous.policySha256 !== policySha256
    )
      return held("checkpoint-policy-mismatch");
    if (previous.lastAttemptAt > now) return held("checkpoint-in-future");
    if (
      previous.lastAttemptAt < approval.reviewedAt ||
      previous.lastAttemptAt < robots.checkedAt ||
      previous.lastAttemptAt >= approval.expiresAt ||
      previous.lastAttemptAt >= robots.expiresAt
    )
      return held("checkpoint-outside-policy-window");
    if (previous.lastOutcome === "permanent-failure")
      return held("permanent-failure");
    if (previous.consecutiveFailures >= retry.maxConsecutiveFailures)
      return held("retry-budget-exhausted");

    const retrySeconds =
      previous.lastOutcome === "transient-failure"
        ? Math.min(
            retry.maxSeconds,
            retry.baseSeconds * 2 ** (previous.consecutiveFailures - 1),
          )
        : 0;
    const delaySeconds = Math.max(selected.minIntervalSeconds, retrySeconds);
    const earliest = new Date(
      Date.parse(previous.lastAttemptAt) + delaySeconds * 1000,
    ).toISOString();
    if (now < earliest) {
      if (earliest >= approval.expiresAt || earliest >= robots.expiresAt)
        return held("policy-expires-before-next-attempt");
      return held(
        retrySeconds > selected.minIntervalSeconds
          ? "retry-backoff"
          : "minimum-interval",
        earliest,
      );
    }
  }
  return {
    status: "ready",
    source: { ...selected, policySha256, redirect: "error" },
    now,
  };
}
