/** Read-only prioritization of analyst-curated sourcing signals. No data retrieval. */
const kinds = Object.freeze({
  "strategic-review": { points: 40, label: "Strategic review reported" },
  divestiture: { points: 36, label: "Divestiture activity reported" },
  "ownership-change": { points: 28, label: "Ownership change reported" },
  refinancing: { points: 22, label: "Refinancing event reported" },
  "management-transition": {
    points: 16,
    label: "Management transition reported",
  },
});
export type SourcingKind = keyof typeof kinds;
type Mode = "synthetic" | "filing";
type Confidence = "primary-source" | "secondary-source-only";
type Evidence = {
  kind: "primary" | "secondary";
  sourceId: string;
  sha256: string;
  title: string;
  locator: string;
  url: string | null;
};
export interface SourcingSignal {
  companyId: string;
  /** Normalize aliases to one curated event ID before ranking. No fuzzy merging. */
  eventId: string;
  kind: SourcingKind;
  eventOn: string;
  publishedOn: string;
  /** When this observation was actually accessible to the analyst. */
  availableOn: string;
  evidence: Evidence;
}
export interface SourcingOptions {
  mode?: Mode;
  lookbackDays?: number;
  limit?: number;
  companyIds?: readonly string[];
}
type Witness = Evidence & Pick<SourcingSignal, "publishedOn" | "availableOn">;
type Components = { trigger: number; recency: number; evidence: number };
export interface SourcingTrigger extends Pick<
  SourcingSignal,
  "companyId" | "eventId" | "kind" | "eventOn"
> {
  dedupeKey: string;
  firstAvailableOn: string;
  ageDays: number;
  evidence: Witness[];
  evidenceCount: number;
  confidence: Confidence;
  score: number;
  components: Components;
}
export interface SourcingCandidate {
  companyId: string;
  score: number;
  confidence: Confidence;
  whyNow: string[];
  trigger: SourcingTrigger;
  /** At most five triggers. Candidate priority uses the strongest, not a sum. */
  triggers: SourcingTrigger[];
  triggerCount: number;
}
type Counts = {
  input: number;
  invalid: number;
  outOfScope: number;
  future: number;
  stale: number;
  duplicate: number;
  reportsCollapsed: number;
  reviews: number;
  eligibleEvents: number;
  eligibleCompanies: number;
};
export interface SourcingReport {
  status: "ok" | "invalid-request";
  issue: string | null;
  asOf: string | null;
  mode: Mode;
  lookbackDays: number;
  candidates: SourcingCandidate[];
  review: {
    dedupeKey: string;
    companyId: string;
    eventId: string;
    eventDates: string[];
    eventKinds: SourcingKind[];
    reason: "conflicting-event-identity" | "conflicting-evidence-alias";
    observations: Pick<
      SourcingSignal,
      | "eventId"
      | "eventOn"
      | "kind"
      | "publishedOn"
      | "availableOn"
      | "evidence"
    >[];
  }[];
  counts: Counts;
  boundary: string;
}

const day = 86_400_000;
const maxSignals = 10_000;
const boundary =
  "Evidence-only research queue. Ranking is an explainable heuristic, not a prediction, an investment recommendation, or an indication a company is for sale. Source labels come from curated input; the engine does not authenticate filings or confirm a deal.";

const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const decoded = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function id(value: unknown) {
  if (typeof value !== "string" || value.length > 80) return null;
  const label = value.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{0,69}$/.test(label) ? label : null;
}

function label(value: unknown, limit: number) {
  if (
    typeof value !== "string" ||
    value.length > limit ||
    /[\u0000-\u001f\u007f-\u009f]/.test(value)
  )
    return null;
  return value.trim().replace(/\s+/g, " ") || null;
}

/** Strict ISO UTC. A date without a time explicitly means midnight UTC. */
function instant(value: unknown) {
  if (typeof value !== "string" || value.length > 24) return null;
  const m =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\d)(?:T(\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z)?$/.exec(
      value,
    );
  if (!m) return null;
  const iso =
    m[1] + "T" + (m[2] ?? "00:00:00") + "." + (m[3] ?? "").padEnd(3, "0") + "Z";
  const t = new Date(iso);
  return Number.isFinite(t.getTime()) && t.toISOString() === iso ? iso : null;
}

/** Cache repeated dates within a single snapshot, not caller inputs or global state. */
function snapshotInstants() {
  const cache = new Map<string, string | null>();
  return (value: unknown) => {
    if (typeof value !== "string" || value.length > 24) return null;
    const prior = cache.get(value);
    if (prior !== undefined) return prior;
    const parsed = instant(value);
    // Bounded for requests with only unique/invalid timestamps.
    if (cache.size < 256) cache.set(value, parsed);
    return parsed;
  };
}

function validUrl(value: unknown, mode: Mode): string | null | undefined {
  if (mode === "synthetic") return value === null ? null : undefined;
  if (typeof value !== "string" || value.length > 1024) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search
    )
      return url.href;
  } catch {
    /* No URL fetching; ill-formed evidence is excluded. */
  }
  return undefined;
}

function parse(
  input: unknown,
  mode: Mode,
  normalizeDate: typeof instant,
): SourcingSignal | null {
  const row = decoded(input);
  if (!row) return null;
  const e = decoded(row.evidence);
  const companyId = id(row.companyId);
  const eventId = id(row.eventId);
  const eventOn = normalizeDate(row.eventOn);
  const publishedOn = normalizeDate(row.publishedOn);
  const availableOn = normalizeDate(row.availableOn);
  if (
    !e ||
    !companyId ||
    !eventId ||
    typeof row.kind !== "string" ||
    !Object.hasOwn(kinds, row.kind) ||
    !eventOn ||
    !publishedOn ||
    !availableOn ||
    eventOn > publishedOn ||
    publishedOn > availableOn ||
    // Do not invent a known publication/observation time for dated real filings.
    (mode === "filing" &&
      (String(row.publishedOn).length === 10 ||
        String(row.availableOn).length === 10))
  )
    return null;
  const sourceId = id(e.sourceId);
  const locator = label(e.locator, 220);
  const title = label(e.title, 180);
  const url = validUrl(e.url, mode);
  if (
    (e.kind !== "primary" && e.kind !== "secondary") ||
    !sourceId ||
    typeof e.sha256 !== "string" ||
    !/^[a-fA-F0-9]{64}$/.test(e.sha256) ||
    !title ||
    !locator ||
    url === undefined
  )
    return null;
  return {
    companyId,
    eventId,
    kind: row.kind as SourcingKind,
    eventOn,
    publishedOn,
    availableOn,
    evidence: {
      kind: e.kind,
      sourceId,
      sha256: e.sha256.toLowerCase(),
      title,
      locator,
      url,
    },
  };
}

// A validated SHA-256 always occupies exactly 64 characters, so direct
// concatenation has the same equality classes as the serialized tuple.
const witnessKey = (e: Evidence) => e.sha256 + e.locator.toLowerCase();
const eventKey = (event: SourcingSignal) =>
  event.companyId + "/" + event.eventId;
const companyWitnessKey = (event: SourcingSignal) =>
  event.companyId + "/" + witnessKey(event.evidence);
const sameEvidence = (a: Evidence, b: Evidence) =>
  a.kind === b.kind &&
  a.sourceId === b.sourceId &&
  a.sha256 === b.sha256 &&
  a.title === b.title &&
  a.locator === b.locator &&
  a.url === b.url;
const aliasOrder = (a: SourcingSignal, b: SourcingSignal) =>
  cmp(a.eventId, b.eventId) ||
  cmp(a.availableOn, b.availableOn) ||
  (a.companyId === b.companyId &&
  a.kind === b.kind &&
  a.eventOn === b.eventOn &&
  a.publishedOn === b.publishedOn &&
  sameEvidence(a.evidence, b.evidence)
    ? 0
    : cmp(JSON.stringify(a), JSON.stringify(b)));

function reconsiderWitness(
  evidence: Evidence,
  publishedOn: string,
  availableOn: string,
  prior: Witness,
) {
  // Keep the existing JSON tie order when unequal (including escaped text),
  // but compare identical evidence without allocating two serialized copies.
  return (
    cmp(availableOn, prior.availableOn) ||
    cmp(publishedOn, prior.publishedOn) ||
    // If the same pinned witness has a provenance-label tie, prefer conservative.
    cmp(prior.kind, evidence.kind) ||
    (sameEvidence(evidence, prior)
      ? 0
      : cmp(
          JSON.stringify({ ...evidence, publishedOn, availableOn }),
          JSON.stringify(prior),
        ))
  );
}
function witnessOrder(a: Witness, b: Witness) {
  return (
    cmp(a.availableOn, b.availableOn) ||
    cmp(a.publishedOn, b.publishedOn) ||
    cmp(b.kind, a.kind) ||
    (sameEvidence(a, b) ? 0 : cmp(JSON.stringify(a), JSON.stringify(b)))
  );
}
function triggerOrder(a: SourcingTrigger, b: SourcingTrigger) {
  return (
    b.score - a.score || cmp(b.eventOn, a.eventOn) || cmp(a.eventId, b.eventId)
  );
}

export function rankSourcingSignals(
  asOf: string,
  signals: unknown,
  options: SourcingOptions = {},
): SourcingReport {
  const cutoff = instant(asOf);
  const mode = options?.mode === "filing" ? "filing" : "synthetic";
  const lookbackDays =
    options?.lookbackDays === undefined ? 90 : options.lookbackDays;
  const limit = options?.limit === undefined ? 50 : options.limit;
  const scope = options?.companyIds;
  const companyIds =
    Array.isArray(scope) && scope.length <= 500 ? scope.map(id) : [];
  const counts: Counts = {
    input: Array.isArray(signals) ? signals.length : 0,
    invalid: 0,
    outOfScope: 0,
    future: 0,
    stale: 0,
    duplicate: 0,
    reportsCollapsed: 0,
    reviews: 0,
    eligibleEvents: 0,
    eligibleCompanies: 0,
  };
  const result: SourcingReport = {
    status: "ok",
    issue: null,
    asOf: cutoff,
    mode,
    lookbackDays,
    candidates: [],
    review: [],
    counts,
    boundary: (mode === "synthetic" ? "Synthetic examples. " : "") + boundary,
  };
  if (
    !cutoff ||
    !decoded(options) ||
    !Array.isArray(signals) ||
    signals.length > maxSignals ||
    (Object.hasOwn(options, "mode") &&
      options.mode !== undefined &&
      options.mode !== mode) ||
    !Number.isInteger(lookbackDays) ||
    lookbackDays < 1 ||
    lookbackDays > 366 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    (scope !== undefined &&
      (!Array.isArray(scope) ||
        scope.length > 500 ||
        companyIds.includes(null) ||
        new Set(companyIds).size !== companyIds.length))
  ) {
    result.status = "invalid-request";
    result.lookbackDays = 90;
    result.issue =
      "Expected a UTC cutoff, valid scoped options, and at most 10,000 observations.";
    return result;
  }
  const filter = scope ? new Set(companyIds) : null;
  const normalizeDate = snapshotInstants();
  const cutoffMs = Date.parse(cutoff);
  const groups = new Map<string, SourcingSignal[]>();
  // Only two distinct canonical owners are necessary to prove ambiguity.
  // Keep an exact source location, not a document-wide or fuzzy match.
  const witnessOwners = new Map<string, SourcingSignal[]>();
  for (const input of signals) {
    const e = parse(input, mode, normalizeDate);
    if (!e) {
      counts.invalid++;
      continue;
    }
    if (filter && !filter.has(e.companyId)) {
      counts.outOfScope++;
      continue;
    }
    // Validate future evidence before grouping; it must never alter past rank or review.
    if (e.availableOn > cutoff) {
      counts.future++;
      continue;
    }
    const key = eventKey(e);
    const group = groups.get(key);
    if (group) group.push(e);
    else groups.set(key, [e]);
    const anchor = companyWitnessKey(e);
    const owners = witnessOwners.get(anchor);
    if (!owners) witnessOwners.set(anchor, [e]);
    else {
      const same = owners.findIndex((owner) => owner.eventId === e.eventId);
      if (same < 0) {
        owners.push(e);
        owners.sort(aliasOrder);
        if (owners.length > 2) owners.pop();
      } else if (aliasOrder(e, owners[same]) < 0) {
        owners[same] = e;
      }
    }
  }
  const byCompany = new Map<string, SourcingTrigger[]>();
  const pendingReview: {
    dedupeKey: string;
    observations: SourcingSignal[];
    eventDates: string[];
    eventKinds: SourcingKind[];
    alias?: SourcingSignal;
  }[] = [];
  for (const [dedupeKey, observations] of groups) {
    const first = observations[0];
    const { companyId, eventId, kind, eventOn } = first;
    let alias: SourcingSignal | undefined;
    for (const e of observations) {
      const owners = witnessOwners.get(companyWitnessKey(e))!;
      const other = owners[0].eventId !== eventId ? owners[0] : owners[1];
      if (other && (!alias || aliasOrder(other, alias) < 0)) alias = other;
    }
    const eventDates = [...new Set(observations.map((e) => e.eventOn))];
    const eventKinds = [...new Set(observations.map((e) => e.kind))];
    if (alias || eventDates.length > 1 || eventKinds.length > 1) {
      if (alias && !eventDates.includes(alias.eventOn))
        eventDates.push(alias.eventOn);
      if (alias && !eventKinds.includes(alias.kind))
        eventKinds.push(alias.kind);
      // Include old as-of versions: a copied event can't become new by editing its date.
      counts.reviews++;
      pendingReview.push({
        dedupeKey,
        observations,
        eventDates,
        eventKinds,
        alias,
      });
      continue;
    }

    const age = cutoffMs - Date.parse(eventOn);
    counts.reportsCollapsed += observations.length - 1;
    if (age > lookbackDays * day) {
      counts.stale++;
      continue;
    }
    const distinct = new Map<string, Witness>();
    let firstAvailableOn = first.availableOn;
    for (const { evidence, publishedOn, availableOn } of observations) {
      if (availableOn < firstAvailableOn) firstAvailableOn = availableOn;
      const key = witnessKey(evidence);
      const prior = distinct.get(key);
      if (prior) {
        counts.duplicate++;
        if (reconsiderWitness(evidence, publishedOn, availableOn, prior) >= 0)
          continue;
      }
      distinct.set(key, { ...evidence, publishedOn, availableOn });
    }
    const witnesses = [...distinct.values()].sort(
      (a, b) => cmp(a.kind, b.kind) || witnessOrder(a, b),
    );
    const confidence: Confidence =
      witnesses[0].kind === "primary"
        ? "primary-source"
        : "secondary-source-only";
    const components = {
      trigger: kinds[kind].points,
      recency: Math.floor(30 * (1 - age / (lookbackDays * day))),
      evidence: confidence === "primary-source" ? 30 : 10,
    };
    const score = components.trigger + components.recency + components.evidence;
    const trigger: SourcingTrigger = {
      dedupeKey,
      companyId,
      eventId,
      kind,
      eventOn,
      firstAvailableOn,
      ageDays: Math.floor(age / day),
      evidence: witnesses.slice(0, 6),
      evidenceCount: witnesses.length,
      confidence,
      score,
      components,
    };
    const company = byCompany.get(companyId);
    if (company) company.push(trigger);
    else byCompany.set(companyId, [trigger]);
    counts.eligibleEvents++;
  }
  // Review counts are complete; serialize bounded sample payloads only for
  // the same first 100 canonical keys the public report would otherwise keep.
  pendingReview.sort((a, b) => cmp(a.dedupeKey, b.dedupeKey));
  result.review = pendingReview
    .slice(0, 100)
    .map(({ dedupeKey, observations, eventDates, eventKinds, alias }) => {
      const { companyId, eventId } = observations[0];
      const records = new Map<
        string,
        SourcingReport["review"][number]["observations"][number]
      >();
      const record = ({
        eventId,
        eventOn,
        kind,
        publishedOn,
        availableOn,
        evidence,
      }: SourcingSignal) => ({
        eventId,
        eventOn,
        kind,
        publishedOn,
        availableOn,
        evidence,
      });
      for (const observed of observations) {
        const item = record(observed);
        records.set(JSON.stringify(item), item);
      }
      const samples = [...records.keys()]
        .sort(cmp)
        .slice(0, alias ? 11 : 12)
        .map((key) => records.get(key)!);
      if (alias) samples.push(record(alias));
      return {
        dedupeKey,
        companyId,
        eventId,
        eventDates: eventDates.sort(cmp),
        eventKinds: eventKinds.sort(cmp),
        reason: alias
          ? "conflicting-evidence-alias"
          : "conflicting-event-identity",
        observations: samples,
      };
    });
  const ranked = [...byCompany].map(([companyId, triggers]) => {
    triggers.sort(triggerOrder);
    return { companyId, triggers, trigger: triggers[0] };
  });
  ranked.sort(
    (a, b) =>
      b.trigger.score - a.trigger.score ||
      cmp(b.trigger.eventOn, a.trigger.eventOn) ||
      cmp(a.companyId, b.companyId),
  );
  counts.eligibleCompanies = ranked.length;
  result.candidates = ranked
    .slice(0, limit)
    .map(({ companyId, trigger, triggers }) => ({
      companyId,
      score: trigger.score,
      confidence: trigger.confidence,
      trigger,
      triggers: triggers.slice(0, 5),
      triggerCount: triggers.length,
      whyNow: [
        kinds[trigger.kind].label +
          " on " +
          trigger.eventOn.slice(0, 10) +
          " UTC",
        "First known to this snapshot " + trigger.firstAvailableOn,
        trigger.confidence === "primary-source"
          ? "Pinned primary-source evidence"
          : "Secondary-source only; find the primary document before relying on it",
      ],
    }));
  return result;
}
