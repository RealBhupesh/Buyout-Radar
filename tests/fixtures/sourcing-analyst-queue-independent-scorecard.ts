/** Reproducible scoring of a separately authored, already frozen holdout. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rankSourcingSignals } from "../../packages/engine/src/sourcing.ts";
import {
  planSourcingAnalystQueue,
  type DatedSourcingWatch,
  type SourcingAnalystPlan,
} from "../../pipeline/sourcing/analyst-queue.ts";
import {
  compareSourcingSnapshots,
  type SourcingSnapshot,
} from "../../pipeline/sourcing/compare-snapshots.ts";
import {
  independentAnalystQueueInputs,
  independentAnalystQueueLabels,
} from "./sourcing-analyst-queue-independent.ts";

const SELECTOR = "37b5445a03112dff814fcaa2e92179ae50c4cddb";
const PINS = {
  fixture: "88a7b9c038fe7b3ba6224a92cdb6ce5aa63e3664b8d410ec14629d324e43fce2",
  inputs: "c81d061b98ecb56884d3bcd16cd78bf9c50e97d71b98b34e5ee09cf522f906e6",
  labels: "f9583aeb8504b56a8322eae96dd2915b72d015d4fa4ebff804f1aa961602ec4f",
  selector: "649bae3d0ea22a6dabbab5f375762128d44a22699e91f49629c58d921ca43a68",
};
const DAY = 86_400_000;
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const sha = (v: string | Uint8Array) =>
  createHash("sha256").update(v).digest("hex");
type Input = (typeof independentAnalystQueueInputs)[number];
type Label = (typeof independentAnalystQueueLabels)[number];
type Good = Extract<SourcingAnalystPlan, { status: "ok" }>;
function ok(v: SourcingAnalystPlan): Good {
  if (v.status !== "ok") throw new Error(JSON.stringify(v));
  return v;
}

function execute(input: Input, reverse = false) {
  const order = <T>(list: readonly T[]) =>
    reverse ? [...list].reverse() : list;
  const prior: SourcingSnapshot = {
    scopeId: input.scopeId,
    snapshotId: input.snapshotIds.prior,
    intakeStatus: input.priorIntakeStatus,
    report: rankSourcingSignals(input.priorAsOf, order(input.priorSources), {
      lookbackDays: input.discoveryLookbackDays,
      limit: 100,
    }),
  };
  const current: SourcingSnapshot = {
    scopeId: input.scopeId,
    snapshotId: input.snapshotIds.current,
    intakeStatus: input.currentIntakeStatus,
    report: rankSourcingSignals(input.asOf, order(input.sources), {
      lookbackDays: input.discoveryLookbackDays,
      limit: 100,
    }),
  };
  const comparison = compareSourcingSnapshots(prior, current);
  assert.equal(comparison.status, "ok");
  assert.equal(
    current.report.candidates.length,
    current.report.counts.eligibleCompanies,
  );
  const activeInput = intentWatches(input);
  const request = {
    current,
    comparison,
    discoveryBudget: input.budgetPerLane,
    followUpBudget: input.budgetPerLane,
    watches: order(activeInput.watches),
  };
  const bytes = JSON.stringify(request);
  const standalone = ok(planSourcingAnalystQueue({ current }));
  const basis = ok(planSourcingAnalystQueue(request));
  const optional = ok(
    planSourcingAnalystQueue({
      ...request,
      diversification: {
        maxPerSector: input.diversificationMaxPerSector,
        assignments: Object.entries(input.industries).flatMap(
          ([companyId, sectorId]) =>
            sectorId === null ? [] : [{ companyId, sectorId }],
        ),
      },
    }),
  );
  assert.equal(
    JSON.stringify(request),
    bytes,
    "selector must not mutate caller state",
  );
  assert.deepEqual(
    basis.discovery,
    standalone.discovery,
    "comparison/due state must not rewrite baseline",
  );
  assert.deepEqual(
    { ...basis.followUp, overlapCompanyIds: [] },
    { ...optional.followUp, overlapCompanyIds: [] },
  );
  assert.equal(optional.discovery.comparisonGate?.status, "matched");
  for (const [plan, diversified] of [
    [basis, false],
    [optional, true],
  ] as const) {
    assert.ok(plan.discovery.selected.length <= input.budgetPerLane);
    assert.ok(plan.followUp.selected.length <= input.budgetPerLane);
    assert.equal(
      new Set(plan.discovery.selected.map((r) => r.companyId)).size,
      plan.discovery.selected.length,
    );
    for (const row of plan.discovery.selected) {
      const original = current.report.candidates[row.originalRank - 1];
      assert.ok(original);
      assert.equal(row.dedupeKey, original.trigger.dedupeKey);
      assert.equal(row.score, original.score);
      assert.equal(row.confidence, original.confidence);
      assert.equal(row.eventOn, original.trigger.eventOn);
      assert.equal(row.firstAvailableOn, original.trigger.firstAvailableOn);
      assert.ok(row.firstAvailableOn <= input.asOf);
      assert.ok(
        Date.parse(input.asOf) - Date.parse(row.eventOn) <=
          input.discoveryLookbackDays * DAY,
      );
      assert.equal(
        row.sectorId,
        diversified ? industry(input, row.companyId) : null,
      );
    }
    for (const row of plan.followUp.selected) {
      assert.ok(row.dueOn <= input.asOf);
      assert.ok(
        activeInput.watches.some(
          (w) =>
            w.scopeId === input.scopeId &&
            w.dedupeKey === row.dedupeKey &&
            w.authorizedOn === row.authorizedOn &&
            w.dueOn === row.dueOn &&
            w.snapshotId === row.boundSnapshotId &&
            w.anchor?.sha256 === row.anchorSha256 &&
            w.anchor.sourceId === row.anchorSourceId,
        ),
        "An exact literal authorization and anchor must support every due item.",
      );
      if (row.evidenceStatus === "historical-only")
        assert.ok(row.notReobservedReason);
    }
    const visibleKeys = new Set(comparison.rows.map((r) => r.id));
    assert.ok(
      plan.followUp.held.every(
        (r) => r.dedupeKey === null || visibleKeys.has(r.dedupeKey),
      ),
    );
    const overlap = [...new Set(plan.followUp.selected.map((r) => r.companyId))]
      .filter((c) => plan.discovery.selected.some((r) => r.companyId === c))
      .sort(cmp);
    assert.deepEqual(plan.followUp.overlapCompanyIds, overlap);
  }
  return {
    basis,
    optional,
    standalone,
    comparison,
    current,
    prior,
    ignored: activeInput.ignored,
  };
}
const industry = (input: Input, companyId: string) =>
  (input.industries as Readonly<Record<string, string | null>>)[companyId] ??
  null;
function intentWatches(input: Input) {
  const eligible = input.intents.filter(
    (r) => r.decision === "watch" && r.dueOn && r.completionOn === null,
  );
  return {
    ignored: input.intents.length - eligible.length,
    watches: eligible.map(
      (r) =>
        ({
          scopeId: r.scopeId,
          snapshotId: r.checkpoint?.snapshotSha256 ?? null,
          dedupeKey: r.dedupeKey,
          decision: r.decision,
          authorizedOn: r.recordedOn,
          dueOn: r.dueOn,
          anchor: r.checkpoint
            ? {
                sourceId: r.checkpoint.sourceId,
                sha256: r.checkpoint.evidenceSha256,
                locator: r.checkpoint.locator,
              }
            : null,
        }) as DatedSourcingWatch,
    ),
  };
}

function grade(
  input: Input,
  labels: Label,
  result: ReturnType<typeof execute>,
) {
  assert.equal(input.id, labels.id);
  const discoveryPriority = new Set<string>(
    labels.discoveryPriority.map((r) => r.dedupeKey),
  );
  const duePriority = new Set<string>(
    labels.datedPriority.map((r) => r.dedupeKey),
  );
  const neverFresh = new Set<string>(
    labels.mustNeverFresh.map((r) => r.dedupeKey),
  );
  const neverDue = new Set<string>(labels.mustNeverDue.map((r) => r.dedupeKey));
  const unknownIndustry = new Set<string>(labels.industryUnknown);

  const selectDiscovery = (plan: Good) => {
    const picks = plan.discovery.selected.map((row) => ({
      key: row.dedupeKey,
      originalRank: row.originalRank,
      ageDays: +(
        (Date.parse(input.asOf) - Date.parse(row.eventOn)) /
        DAY
      ).toFixed(5),
      score: row.score,
      confidence: row.confidence,
      industry: industry(input, row.companyId),
      priority: discoveryPriority.has(row.dedupeKey),
    }));
    const selected = new Set(picks.map((p) => p.key));
    const represented = new Set(picks.map((p) => p.industry));
    const sourceCapEntries = picks
      .map((p) => p.industry)
      .filter((x): x is string => x !== null);
    const overCap = [...new Set(sourceCapEntries)].filter(
      (s) =>
        sourceCapEntries.filter((x) => x === s).length >
        input.diversificationMaxPerSector,
    );
    assert.ok(
      picks
        .filter((p) => unknownIndustry.has(p.key))
        .every((p) => p.industry === null),
    );
    if (plan.discovery.diversified) {
      assert.deepEqual(overCap, []);
      assert.ok(
        picks.filter((p) => p.industry === null).length <=
          input.diversificationMaxPerSector,
      );
    }
    return {
      priorityHits: picks.filter((p) => p.priority).length,
      expected: discoveryPriority.size,
      picked: picks.length,
      unused: input.budgetPerLane - picks.length,
      namedIndustries: [...represented].filter((x) => x !== null).length,
      unknownCount: picks.filter((p) => p.industry === null).length,
      secondaryCount: picks.filter(
        (p) => p.confidence === "secondary-source-only",
      ).length,
      prohibited: picks.filter((p) => neverFresh.has(p.key)).map((p) => p.key),
      missed: labels.discoveryPriority
        .filter((p) => !selected.has(p.dedupeKey))
        .map(({ dedupeKey }) => ({
          key: dedupeKey,
          comparatorReason:
            result.comparison.rows.find((r) => r.id === dedupeKey)?.reason ??
            null,
          defaultRank:
            result.current.report.candidates.findIndex(
              (r) => r.trigger.dedupeKey === dedupeKey,
            ) + 1 || null,
          gated:
            plan.discovery.comparisonGate?.held.find(
              (r) => r.dedupeKey === dedupeKey,
            )?.reason ?? null,
        })),
      comparisonGate: plan.discovery.comparisonGate ?? null,
      displaced: plan.discovery.displaced,
      picks,
    };
  };
  const active = result.optional.followUp;
  const acted = new Set(active.selected.map((r) => r.dedupeKey));
  const expectedHistorical = new Set<string>(labels.historicalDated);
  const selectedHistorical = active.selected.filter(
    (r) => r.evidenceStatus === "historical-only",
  );
  const effectiveDated = {
    priorityHits: active.selected.filter((r) => duePriority.has(r.dedupeKey))
      .length,
    expected: duePriority.size,
    picked: active.selected.length,
    unused: input.budgetPerLane - active.selected.length,
    prohibited: active.selected
      .filter((r) => neverDue.has(r.dedupeKey))
      .map((r) => r.dedupeKey),
    unexpectedHistorical: selectedHistorical
      .filter((r) => !expectedHistorical.has(r.dedupeKey))
      .map((r) => r.dedupeKey),
    historicalSelected: selectedHistorical.map((r) => ({
      key: r.dedupeKey,
      reason: r.notReobservedReason,
    })),
    unrecognizedHistorical: [...expectedHistorical].filter(
      (k) => !selectedHistorical.some((r) => r.dedupeKey === k),
    ),
    selected: active.selected.map((r) => ({
      key: r.dedupeKey,
      dueOn: r.dueOn,
      evidenceStatus: r.evidenceStatus,
      sourceBasis:
        result.comparison.rows.find((x) => x.id === r.dedupeKey)?.[
          r.evidenceStatus === "historical-only" ? "before" : "after"
        ]?.trigger.confidence ?? null,
    })),
    held: active.held,
    upcomingCount: active.upcomingCount,
    nextDueOn: active.nextDueOn,
    deferredCount: active.deferred.length,
    defaultOverlap: result.basis.followUp.overlapCompanyIds,
    optionalOverlap: active.overlapCompanyIds,
    missed: labels.datedPriority
      .filter((r) => !acted.has(r.dedupeKey))
      .map(({ dedupeKey }) => ({
        key: dedupeKey,
        comparisonReason:
          result.comparison.rows.find((r) => r.id === dedupeKey)?.reason ??
          null,
        heldReason:
          active.held.find((r) => r.dedupeKey === dedupeKey)?.reason ?? null,
      })),
  };
  return {
    id: input.id,
    asOf: input.asOf,
    priorAsOf: input.priorAsOf,
    readyNarrativeLabels: {
      discovery: discoveryPriority.size,
      dated: duePriority.size,
    },
    coverage: {
      prior: result.comparison.prior?.coverage,
      current: result.comparison.current?.coverage,
    },
    comparedHistorical: result.comparison.rows
      .filter((r) => r.status === "not-reobserved")
      .map((r) => [r.id, r.reason]),
    clippedOrMissing: result.comparison.rows
      .filter((r) => r.status === "not-visible-in-slice")
      .map((r) => [r.id, r.reason]),
    ignoredNonWatchesOrNoDate: result.ignored,
    defaultDiscovery: selectDiscovery(result.basis),
    optionalDiscovery: selectDiscovery(result.optional),
    dated: effectiveDated,
  };
}

export function scoreIndependentThirdCorpus() {
  assert.equal(
    sha(
      readFileSync(
        new URL("./sourcing-analyst-queue-independent.ts", import.meta.url),
      ),
    ),
    PINS.fixture,
  );
  assert.equal(sha(JSON.stringify(independentAnalystQueueInputs)), PINS.inputs);
  assert.equal(sha(JSON.stringify(independentAnalystQueueLabels)), PINS.labels);
  assert.equal(
    sha(
      readFileSync(
        new URL("../../pipeline/sourcing/analyst-queue.ts", import.meta.url),
      ),
    ),
    PINS.selector,
  );
  const results = independentAnalystQueueInputs.map((input, index) => {
    const out = execute(input);
    const reverse = execute(input, true);
    assert.deepEqual(out.basis, reverse.basis, input.id + " baseline order");
    assert.deepEqual(
      out.optional,
      reverse.optional,
      input.id + " optional order",
    );
    return grade(input, independentAnalystQueueLabels[index], out);
  });
  const sum = (f: (row: (typeof results)[number]) => number) =>
    results.reduce((s, v) => s + f(v), 0);
  return {
    candidate: SELECTOR,
    pins: PINS,
    reviewSlotsPerCasePerLane: 5,
    optionalSectorCap: 1,
    aggregate: {
      defaultDiscoveryHits: sum((r) => r.defaultDiscovery.priorityHits),
      optionalDiscoveryHits: sum((r) => r.optionalDiscovery.priorityHits),
      discoveryLabels: sum((r) => r.defaultDiscovery.expected),
      dueHits: sum((r) => r.dated.priorityHits),
      dueLabels: sum((r) => r.dated.expected),
      prohibitedDefault: sum((r) => r.defaultDiscovery.prohibited.length),
      prohibitedOptional: sum((r) => r.optionalDiscovery.prohibited.length),
      prohibitedDue: sum((r) => r.dated.prohibited.length),
      unexpectedHistoricalDue: sum((r) => r.dated.unexpectedHistorical.length),
    },
    results,
    boundary:
      "Entirely fictional, independently authored pre-scoring labels. No live decisions, timing, or standing approval.",
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.length !== 2)
    throw new Error(
      "Usage: node tests/fixtures/sourcing-analyst-queue-independent-scorecard.ts",
    );
  console.log(JSON.stringify(scoreIndependentThirdCorpus(), null, 2));
}
