/** Rank-only local comparison. Labels are joined after the three queues are built. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";
import {
  AS_OF,
  BUDGET,
  FROZEN_SCENARIOS,
  LOOKBACK_DAYS,
  type OracleRow,
  type Scenario,
} from "./sourcing-ranking-holdout.ts";

export const FROZEN_FIXTURE_SHA256 =
  "7ad59b33829d8e4ca0fb00e91ddfc1fea59a4026cb4b43b0460461af18da3856";

const bytesSha = (path: URL) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const canonical = (companyId: string, eventId: string) =>
  companyId + "/" + eventId;
type Pick = { companyId: string; eventId: string };
type Dated = Pick & {
  availableOn: string;
  publishedOn: string;
  eventOn: string;
};
const eventKey = ({ companyId, eventId }: Pick) =>
  canonical(companyId, eventId);
const timeKey = (a: Dated, b: Dated) =>
  cmp(b.availableOn, a.availableOn) ||
  cmp(b.publishedOn, a.publishedOn) ||
  cmp(b.eventOn, a.eventOn) ||
  cmp(a.companyId, b.companyId) ||
  cmp(a.eventId, b.eventId);
const asOfVisible = (row: SourcingSignal) =>
  [row.eventOn, row.publishedOn, row.availableOn].every(
    (date) => Number.isFinite(Date.parse(date)) && date <= AS_OF,
  ) &&
  row.eventOn <= row.publishedOn &&
  row.publishedOn <= row.availableOn;

function onePerIssuer<T extends Pick>(list: readonly T[]) {
  const seen = new Set<string>();
  return list.filter(({ companyId }) => {
    if (seen.has(companyId)) return false;
    seen.add(companyId);
    return true;
  });
}

/**
 * Gate-identical comparison means same eligible event list, no extra aged,
 * conflicting or unavailable rows admitted. A raw recency comparator is
 * retained to illustrate joint admission + ordering effects separately.
 */
function makeQueues(rows: readonly SourcingSignal[]) {
  const report = rankSourcingSignals(AS_OF, rows, {
    lookbackDays: LOOKBACK_DAYS,
    limit: 100,
  });
  assert.equal(report.status, "ok");
  assert.equal(report.candidates.length, report.counts.eligibleCompanies);
  const verified: Dated[] = [];
  for (const candidate of report.candidates) {
    assert.equal(
      candidate.triggers.length,
      candidate.triggerCount,
      "The test fixture must not clip eligible events.",
    );
    for (const trigger of candidate.triggers) {
      assert.equal(
        trigger.evidence.length,
        trigger.evidenceCount,
        "The fixed fixture must not clip references.",
      );
      const first = trigger.evidence
        .filter((r) => r.availableOn === trigger.firstAvailableOn)
        .sort((a, b) => cmp(a.publishedOn, b.publishedOn))[0];
      assert.ok(first, "earliest evidence must be retained");
      verified.push({
        companyId: trigger.companyId,
        eventId: trigger.eventId,
        availableOn: trigger.firstAvailableOn,
        publishedOn: first.publishedOn,
        eventOn: trigger.eventOn,
      });
    }
  }
  assert.equal(verified.length, report.counts.eligibleEvents);
  const raw = rows
    .filter(asOfVisible)
    .map(({ companyId, eventId, eventOn, publishedOn, availableOn }) => ({
      companyId,
      eventId,
      eventOn,
      publishedOn,
      availableOn,
    }))
    .sort(timeKey);
  return {
    engineRank: report.candidates.map(
      ({ trigger: { companyId, eventId } }) => ({ companyId, eventId }),
    ),
    sameGateRecency: onePerIssuer(verified.sort(timeKey)),
    rawRecency: onePerIssuer(raw),
    postGateEvents: verified.map(eventKey).sort(cmp),
    input: report.counts.input,
    gate: {
      reviewRows: report.review.map(({ dedupeKey, reason }) => [
        dedupeKey,
        reason,
      ]),
      future: report.counts.future,
      stale: report.counts.stale,
      duplicate: report.counts.duplicate,
      eligibleEvents: report.counts.eligibleEvents,
      eligibleIssuers: report.counts.eligibleCompanies,
    },
  };
}
function score(queue: readonly Pick[], oracle: readonly OracleRow[]) {
  const labels = new Map(oracle.map((r) => [r.key, r]));
  const relevant = oracle.filter((r) => r.verdict === "relevant");
  const relevantIssuers = new Set(relevant.map((r) => r.issuer));
  const top = queue.slice(0, BUDGET);
  assert.equal(new Set(top.map(({ companyId }) => companyId)).size, top.length);
  const picked = top.map((p) => {
    const label = labels.get(eventKey(p));
    assert.ok(label, "unlabeled fixture observation");
    return { id: label.key, verdict: label.verdict, sector: label.sector };
  });
  const relevantPicked = picked.filter((row) => row.verdict === "relevant");
  const wrong = picked.filter((row) => row.verdict !== "relevant");
  const sectorCounts = new Map<OracleRow["sector"], number>();
  for (const item of picked)
    sectorCounts.set(item.sector, (sectorCounts.get(item.sector) ?? 0) + 1);
  const reviewBurden: Partial<Record<OracleRow["verdict"], number>> = {};
  for (const item of wrong)
    reviewBurden[item.verdict] = (reviewBurden[item.verdict] ?? 0) + 1;
  const issuerHits = top.filter((p) => relevantIssuers.has(p.companyId)).length;
  const maxOneSector = Math.max(0, ...sectorCounts.values());
  return {
    picked,
    hits: relevantPicked.length,
    wrong: wrong.length,
    unusedSlots: BUDGET - top.length,
    precisionAtBudget: relevantPicked.length / BUDGET,
    recall: relevantPicked.length / relevant.length,
    issuerHits,
    issuerRightButEventWrong: issuerHits - relevantPicked.length,
    reviewBurden,
    distinctSectors: sectorCounts.size,
    maxOneSector,
    relevantSectorsFound: new Set(relevantPicked.map((p) => p.sector)).size,
  };
}

function evaluate(scenario: Scenario) {
  // Routing and sorting receive only signals. Oracle labels are never used to
  // select, group, admit, or rank a candidate in either baseline or the engine.
  const queues = makeQueues(scenario.observations);
  const backwards = makeQueues([...scenario.observations].reverse());
  assert.deepEqual(
    backwards,
    queues,
    scenario.id + " deterministic input reorder",
  );
  const relevant = scenario.oracle.filter((u) => u.verdict === "relevant");
  assert.ok(relevant.length > 0);
  assert.equal(
    new Set(relevant.map((target) => target.issuer)).size,
    relevant.length,
    "Rubric has at most one exact target per issuer, to match review capacity.",
  );
  for (const target of relevant) {
    const cutoffMs = Date.parse(AS_OF) - LOOKBACK_DAYS * 86_400_000;
    assert.ok(
      scenario.observations.some(
        (r) =>
          eventKey(r) === target.key &&
          asOfVisible(r) &&
          Date.parse(r.eventOn) >= cutoffMs,
      ),
      target.key + " must have contemporaneous evidence within scope",
    );
  }
  return {
    id: scenario.id,
    question: scenario.question,
    observations: queues.input,
    labeledEventKeys: scenario.oracle.length,
    relevantKeys: relevant.map((r) => r.key),
    relevantPassingGate: relevant.filter((r) =>
      queues.postGateEvents.includes(r.key),
    ).length,
    gate: queues.gate,
    engineRank: score(queues.engineRank, scenario.oracle),
    sameGateRecency: score(queues.sameGateRecency, scenario.oracle),
    rawRecency: score(queues.rawRecency, scenario.oracle),
  };
}

export function runFrozenSourcingRankingBenchmark() {
  const corpus = bytesSha(
    new URL("./sourcing-ranking-holdout.ts", import.meta.url),
  );
  assert.equal(
    corpus,
    FROZEN_FIXTURE_SHA256,
    "Corpus differs from pre-run frozen fixture.",
  );
  const scenarios = FROZEN_SCENARIOS.map(evaluate);
  assert.ok(scenarios.length >= 3);
  const relevant = scenarios.reduce(
    (sum, row) => sum + row.relevantKeys.length,
    0,
  );
  const slots = scenarios.length * BUDGET;
  const keys = ["engineRank", "sameGateRecency", "rawRecency"] as const;
  const aggregate = Object.fromEntries(
    keys.map((method) => {
      const hits = scenarios.reduce((sum, row) => sum + row[method].hits, 0);
      const wrong = scenarios.reduce((sum, row) => sum + row[method].wrong, 0);
      const unusedSlots = scenarios.reduce(
        (sum, row) => sum + row[method].unusedSlots,
        0,
      );
      const issuerHits = scenarios.reduce(
        (sum, row) => sum + row[method].issuerHits,
        0,
      );
      const reviewBurden: Partial<Record<OracleRow["verdict"], number>> = {};
      for (const row of scenarios)
        for (const [verdict, n] of Object.entries(row[method].reviewBurden))
          reviewBurden[verdict as OracleRow["verdict"]] =
            (reviewBurden[verdict as OracleRow["verdict"]] ?? 0) + n;
      return [
        method,
        {
          hits,
          wrong,
          unusedSlots,
          issuerHits,
          issuerRightButEventWrong: issuerHits - hits,
          precisionAtBudget: hits / slots,
          recall: hits / relevant,
          reviewBurden,
        },
      ];
    }),
  );
  return {
    fixtureSha256: corpus,
    engineSha256: bytesSha(
      new URL("../../packages/engine/src/sourcing.ts", import.meta.url),
    ),
    cutoff: AS_OF,
    lookbackDays: LOOKBACK_DAYS,
    reviewSlotsPerScenario: BUDGET,
    totalSlots: slots,
    totalRelevant: relevant,
    relevantPassingGate: scenarios.reduce(
      (sum, row) => sum + row.relevantPassingGate,
      0,
    ),
    inputObservations: scenarios.reduce(
      (sum, row) => sum + row.observations,
      0,
    ),
    exactEventHitDeltaEngineVsSameGate: Object.fromEntries(
      scenarios.map((row) => [
        row.id,
        row.engineRank.hits - row.sameGateRecency.hits,
      ]),
    ),
    exactEventHitDeltaEngineVsRaw: Object.fromEntries(
      scenarios.map((row) => [
        row.id,
        row.engineRank.hits - row.rawRecency.hits,
      ]),
    ),
    aggregate,
    scenarios,
    boundary:
      "Fictional labels, scope-specific rank comparison, no financial, real-market or timing claims.",
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.length !== 2)
    throw new Error("Usage: node tests/fixtures/sourcing-ranking-benchmark.ts");
  console.log(JSON.stringify(runFrozenSourcingRankingBenchmark(), null, 2));
}
