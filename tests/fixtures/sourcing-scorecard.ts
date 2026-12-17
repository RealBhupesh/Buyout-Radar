import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";
import {
  AS_OF,
  FIRST_TRIAGE_DAY,
  LOOKBACK_DAYS,
  expected,
  universe,
} from "./sourcing-universe.ts";

type Choice = Pick<SourcingSignal, "companyId" | "eventId">;
type Selector = (rows: readonly SourcingSignal[], asOf: string) => Choice[];
const dayMs = 86_400_000;
const key = (item: Choice) => item.companyId + "/" + item.eventId;
const truth = new Set(expected.map(key));

function dayOrdinal(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return null;
  const time = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value)
    ? time / dayMs
    : null;
}

/** Plausible watchlist baseline: latest as-of-visible primary item, one per issuer. */
export const recencyBaseline: Selector = (rows, asOf) => {
  const cutoff = dayOrdinal(asOf);
  if (cutoff === null) return [];
  const visible = rows.filter((item) => {
    const pub = dayOrdinal(item.publishedOn);
    const available = dayOrdinal(item.availableOn);
    return (
      item.evidence.kind === "primary" &&
      pub !== null &&
      available !== null &&
      pub <= cutoff &&
      available <= cutoff
    );
  });
  visible.sort(
    (a, b) =>
      b.availableOn.localeCompare(a.availableOn) ||
      b.publishedOn.localeCompare(a.publishedOn) ||
      a.companyId.localeCompare(b.companyId) ||
      a.eventId.localeCompare(b.eventId),
  );
  const kept = new Set<string>();
  return visible.filter((item) => {
    if (kept.has(item.companyId)) return false;
    kept.add(item.companyId);
    return true;
  });
};

export const evidenceQueue: Selector = (rows, asOf) =>
  rankSourcingSignals(asOf, rows, {
    mode: "synthetic",
    lookbackDays: LOOKBACK_DAYS,
    limit: 100,
  })
    .candidates.filter((item) => item.confidence === "primary-source")
    .map((item) => item.trigger);

export function shortlist(choose: Selector, k = 5) {
  const list = choose(universe, AS_OF).slice(0, k);
  const hits = new Set(list.map(key).filter((id) => truth.has(id))).size;
  return {
    queueEntries: list.length,
    hits,
    wrongEntries: list.length - hits,
    unfilledSlots: k - list.length,
    // Unfilled slots are not given credit.
    precisionAtK: hits / k,
    eligibleRecall: hits / truth.size,
  };
}

function median(times: number[]) {
  if (times.length === 0) return null;
  const ordered = [...times].sort((a, b) => a - b);
  const midpoint = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[midpoint]
    : (ordered[midpoint - 1] + ordered[midpoint]) / 2;
}

/** One daily run, fixed review capacity, never revisit an issuer in this exercise. */
export function simulateDailyTriage(choose: Selector, dailyCapacity = 2) {
  const reviewedIssuers = new Set<string>();
  const firstTriage = new Map<string, number>();
  let wrongReviews = 0;
  let prematureReviews = 0;
  const end = dayOrdinal(AS_OF)!;
  for (let index = dayOrdinal(FIRST_TRIAGE_DAY)!; index <= end; index++) {
    const date = new Date(index * dayMs).toISOString().slice(0, 10);
    for (const item of choose(universe, date)
      .filter((entry) => !reviewedIssuers.has(entry.companyId))
      .slice(0, dailyCapacity)) {
      reviewedIssuers.add(item.companyId);
      const opportunity = key(item);
      const known = expected.find((record) => key(record) === opportunity);
      if (!known) wrongReviews++;
      else if (index < dayOrdinal(known.readyOn)!) prematureReviews++;
      else firstTriage.set(opportunity, index);
    }
  }
  const delayDays = expected.flatMap((item) => {
    const time = firstTriage.get(key(item));
    return time === undefined ? [] : [time - dayOrdinal(item.readyOn)!];
  });
  return {
    relevantSeen: delayDays.length,
    unseenAtCutoff: expected.length - delayDays.length,
    wrongReviews,
    prematureReviews,
    medianDetectedDelayDays: median(delayDays),
    maxDetectedDelayDays: delayDays.length ? Math.max(...delayDays) : null,
  };
}

export function runSyntheticScorecard() {
  return {
    evidenceClass: "entirely synthetic" as const,
    asOf: AS_OF,
    fixtureRows: universe.length,
    relevantAsOf: expected.length,
    shortlist: {
      capacity: 5,
      recency: shortlist(recencyBaseline),
      evidence: shortlist(evidenceQueue),
    },
    simulatedTriage: {
      dailyCapacity: 2,
      recency: simulateDailyTriage(recencyBaseline),
      evidence: simulateDailyTriage(evidenceQueue),
    },
  };
}

export function localLatency(iterations = 25) {
  const feed = Array.from({ length: 20 }, (_, index) =>
    universe.map((item) => ({
      ...item,
      companyId: index + "-" + item.companyId,
    })),
  ).flat();
  const timing = (choose: Selector) => {
    for (let i = 0; i < 5; i++) choose(feed, AS_OF);
    const milliseconds = Array.from({ length: iterations }, () => {
      const start = performance.now();
      choose(feed, AS_OF);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    return {
      medianMs: median(milliseconds),
      p95Ms: milliseconds[Math.ceil(iterations * 0.95) - 1],
    };
  };
  return {
    iterations,
    fixtureRows: feed.length,
    recency: timing(recencyBaseline),
    evidence: timing(evidenceQueue),
  };
}
