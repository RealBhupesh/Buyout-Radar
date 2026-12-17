/**
 * Independent, offline scorecard of pinned selector 1a5f732. Labels are joined
 * after every selector call, and never forwarded in a selector request.
 */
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
  SECOND_HOLDOUT,
  SECOND_HOLDOUT_LANE_BUDGET,
  type DatedAnalystIntent,
  type TwoLaneScenario,
} from "./sourcing-followup-discovery-holdout.ts";
import {
  SECOND_HOLDOUT_LABELS,
  type SecondLaneLabels,
} from "./sourcing-followup-discovery-labels.ts";

const DAY = 86_400_000;
const CAP_PER_SECTOR = 2;
const HASHES = {
  "sourcing-followup-discovery-holdout.ts":
    "78560424744fe16fdddf51bbce6835c1b5f86373467f1e2f86204d911a73ba73",
  "sourcing-followup-discovery-labels.ts":
    "e1a5c7ffdf34c52d30603b811c08dfc7d6b9281634f39bb97df2e366532d58d8",
  "../../pipeline/sourcing/analyst-queue.ts":
    "ef5d67942e59097bc37fb7b23bc39204c595727524ea7ee1ed60efb4d4d85c0f",
};
const pin = (file: string) =>
  createHash("sha256")
    .update(readFileSync(new URL(file, import.meta.url)))
    .digest("hex");
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const key = (companyId: string, eventId: string) => companyId + "/" + eventId;
type Plan = Extract<SourcingAnalystPlan, { status: "ok" }>;
function ok(result: SourcingAnalystPlan): Plan {
  if (result.status !== "ok") throw new Error(JSON.stringify(result));
  return result;
}
function makeSnapshot(
  scenario: TwoLaneScenario,
  asOf: string,
  snapshotId?: string,
): SourcingSnapshot {
  const report = rankSourcingSignals(asOf, scenario.sources, {
    lookbackDays: scenario.discoveryLookbackDays,
    limit: 100,
  });
  assert.equal(report.status, "ok");
  assert.equal(report.counts.eligibleCompanies, report.candidates.length);
  return {
    scopeId: scenario.scopeId,
    snapshotId:
      snapshotId ?? digest(JSON.stringify([scenario.scopeId, report])),
    report,
    intakeStatus: "ok",
  };
}
function exactObservation(
  scenario: TwoLaneScenario,
  intent: DatedAnalystIntent,
) {
  const ref = intent.checkpoint;
  return (
    ref &&
    scenario.sources.find(
      (row) =>
        key(row.companyId, row.eventId) === intent.dedupeKey &&
        row.evidence.sha256 === ref.evidenceSha256 &&
        row.availableOn === ref.observedOn,
    )
  );
}
/** Convert the pre-feature fixture shape without changing any authority/pin or clock. */
function watch(
  scenario: TwoLaneScenario,
  intent: DatedAnalystIntent,
): DatedSourcingWatch {
  const ref = intent.checkpoint;
  const observed = exactObservation(scenario, intent);
  // Preserve a deliberate wrong anchor if supplied; don't repair it from a
  // matching event key or synthesize a fallback anchor for absent authority.
  const original =
    observed ??
    (ref &&
      scenario.sources.find((r) => r.evidence.sha256 === ref.evidenceSha256));
  const wire = {
    scopeId: intent.scopeId,
    snapshotId: ref?.snapshotSha256 ?? null,
    dedupeKey: intent.dedupeKey,
    decision: intent.decision,
    authorizedOn: intent.recordedOn,
    dueOn: intent.dueOn,
    anchor:
      original && ref
        ? {
            sourceId: original.evidence.sourceId,
            locator: original.evidence.locator,
            sha256: ref.evidenceSha256,
          }
        : null,
  };
  // Deliberately unresolved records are sent to the runtime guards; do not
  // weaken the real API's static type to express fictional invalid input.
  return wire as DatedSourcingWatch;
}
const utc = (value: string | null): value is string =>
  !!value &&
  /^\d{4}-\d{2}-\d{2}T\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

/** Latest exact dated archived checkpoint known at cutoff; independent of labels. */
function choosePrior(scenario: TwoLaneScenario) {
  const candidates = scenario.intents
    .filter((intent) => {
      const observation = exactObservation(scenario, intent);
      return (
        observation &&
        intent.scopeId === scenario.scopeId &&
        intent.decision === "watch" &&
        !intent.completionOn &&
        utc(intent.recordedOn) &&
        utc(intent.dueOn) &&
        intent.checkpoint!.observedOn <= intent.recordedOn &&
        intent.recordedOn <= intent.dueOn &&
        intent.dueOn <= scenario.asOf &&
        Date.parse(scenario.asOf) - Date.parse(observation.eventOn) >
          DAY * scenario.discoveryLookbackDays &&
        intent.checkpoint!.observedOn < scenario.asOf
      );
    })
    .sort(
      (a, b) =>
        cmp(b.checkpoint!.observedOn, a.checkpoint!.observedOn) ||
        cmp(a.dedupeKey, b.dedupeKey),
    );
  const selected = candidates[0];
  assert.ok(
    selected,
    "An exact known archived checkpoint is required for this cohort.",
  );
  return {
    key: selected.dedupeKey,
    snapshot: makeSnapshot(
      scenario,
      selected.checkpoint!.observedOn,
      selected.checkpoint!.snapshotSha256,
    ),
  };
}

function adapterInput(scenario: TwoLaneScenario) {
  const current = makeSnapshot(scenario, scenario.asOf);
  const prior = choosePrior(scenario);
  const comparison = compareSourcingSnapshots(prior.snapshot, current);
  assert.equal(comparison.status, "ok");
  const diversification = {
    maxPerSector: CAP_PER_SECTOR,
    assignments: Object.entries(scenario.industries).flatMap(
      ([companyId, sectorId]) =>
        sectorId === null ? [] : [{ companyId, sectorId }],
    ),
  };
  const carry = scenario.intents.filter(
    (record) => record.completionOn === null,
  );
  return {
    current,
    prior,
    comparison,
    diversification,
    carry,
    watches: carry.map((r) => watch(scenario, r)),
  };
}

function archiveCompatibility(
  scenario: TwoLaneScenario,
  current: SourcingSnapshot,
) {
  return scenario.intents.map((intent) => {
    if (intent.completionOn !== null)
      return {
        key: intent.dedupeKey,
        outcome: "completed-filtered",
        why: null,
      };
    const record = intent.checkpoint;
    // This is an isolated exact checkpoint comparison, never merged into a
    // five-slot plan. A future/invalid checkpoint cannot manufacture a prior.
    const comparison =
      record && record.observedOn < scenario.asOf
        ? compareSourcingSnapshots(
            makeSnapshot(scenario, record.observedOn, record.snapshotSha256),
            current,
          )
        : undefined;
    const result = ok(
      planSourcingAnalystQueue({
        current,
        comparison,
        watches: [watch(scenario, intent)],
        discoveryBudget: 0,
        followUpBudget: SECOND_HOLDOUT_LANE_BUDGET,
      }),
    ).followUp;
    return {
      key: intent.dedupeKey,
      outcome: result.selected.length
        ? "individually-due"
        : result.upcomingCount
          ? "upcoming"
          : result.futureAuthorizationCount
            ? "future-authorization"
            : "held",
      why: result.held[0]?.reason ?? null,
      evidenceStatus: result.selected[0]?.evidenceStatus ?? null,
      comparisonReason:
        comparison?.rows.find((r) => r.id === intent.dedupeKey)?.reason ?? null,
    };
  });
}

function execute(scenario: TwoLaneScenario) {
  const bundle = adapterInput(scenario);
  const request = {
    current: bundle.current,
    comparison: bundle.comparison,
    watches: bundle.watches,
    discoveryBudget: SECOND_HOLDOUT_LANE_BUDGET,
    followUpBudget: SECOND_HOLDOUT_LANE_BUDGET,
  };
  const saved = JSON.stringify(request);
  const baseline = ok(planSourcingAnalystQueue(request));
  const diversified = ok(
    planSourcingAnalystQueue({
      ...request,
      diversification: bundle.diversification,
    }),
  );
  assert.equal(JSON.stringify(request), saved);
  assert.deepEqual(
    { ...baseline.followUp, overlapCompanyIds: [] },
    { ...diversified.followUp, overlapCompanyIds: [] },
    "Optional discovery does not revise the dated follow-up lane",
  );
  const sourceByRank = bundle.current.report.candidates;

  for (const [plan, optional] of [
    [baseline, false],
    [diversified, true],
  ] as const) {
    assert.ok(plan.discovery.selected.length <= scenario.budgetPerLane);
    assert.ok(plan.followUp.selected.length <= scenario.budgetPerLane);
    assert.equal(
      new Set(plan.discovery.selected.map((c) => c.companyId)).size,
      plan.discovery.selected.length,
    );
    const industries = new Map<string | null, number>();
    for (const picked of plan.discovery.selected) {
      const src = sourceByRank[picked.originalRank - 1];
      assert.ok(src);
      assert.equal(picked.dedupeKey, src.trigger.dedupeKey);
      assert.equal(picked.score, src.score);
      assert.equal(picked.confidence, src.confidence);
      assert.equal(picked.eventOn, src.trigger.eventOn);
      assert.equal(picked.firstAvailableOn, src.trigger.firstAvailableOn);
      assert.equal(
        picked.sectorId,
        optional ? scenario.industries[picked.companyId] : null,
      );
      industries.set(
        picked.sectorId,
        (industries.get(picked.sectorId) ?? 0) + 1,
      );
      if (optional)
        assert.ok(industries.get(picked.sectorId)! <= CAP_PER_SECTOR);
      assert.ok(picked.firstAvailableOn <= scenario.asOf);
      assert.ok(
        Date.parse(scenario.asOf) - Date.parse(picked.eventOn) <=
          scenario.discoveryLookbackDays * DAY,
      );
    }
    for (const chosen of plan.followUp.selected) {
      assert.ok(chosen.dueOn <= scenario.asOf);
      assert.ok(
        scenario.intents.some(
          ({
            scopeId,
            dedupeKey,
            recordedOn,
            dueOn,
            decision,
            checkpoint,
            completionOn,
          }) =>
            scopeId === scenario.scopeId &&
            dedupeKey === chosen.dedupeKey &&
            decision === "watch" &&
            completionOn === null &&
            recordedOn === chosen.authorizedOn &&
            dueOn === chosen.dueOn &&
            checkpoint?.snapshotSha256 === chosen.boundSnapshotId &&
            checkpoint.evidenceSha256 === chosen.anchorSha256,
        ),
        "No generated dates, swapped source pins or rebased authority",
      );
      if (chosen.evidenceStatus === "historical-only") {
        assert.ok(chosen.notReobservedReason);
        assert.ok(
          !plan.discovery.selected.some(
            (x) => x.dedupeKey === chosen.dedupeKey,
          ),
        );
      }
    }
    const expectedOverlap = [
      ...new Set(plan.followUp.selected.map((x) => x.companyId)),
    ]
      .filter((id) => plan.discovery.selected.some((x) => x.companyId === id))
      .sort(cmp);
    assert.deepEqual(plan.followUp.overlapCompanyIds, expectedOverlap);
  }

  // This defensive assertion catches a scoring adapter silently reordering peers.
  assert.deepEqual(
    baseline.discovery.selected.map((r) => r.dedupeKey),
    sourceByRank.slice(0, 5).map((r) => r.trigger.dedupeKey),
  );

  return {
    current: bundle.current,
    prior: bundle.prior,
    comparison: bundle.comparison,
    baseline,
    diversified,
    isolated: archiveCompatibility(scenario, bundle.current),
    preprocessedCompleted: scenario.intents.length - bundle.carry.length,
  };
}
type Execution = ReturnType<typeof execute>;

function grade(
  scenario: TwoLaneScenario,
  labels: SecondLaneLabels,
  out: Execution,
) {
  assert.equal(labels.scenarioId, scenario.id);
  assert.equal(labels.cutoff, scenario.asOf);
  const priority = new Set(labels.discovery.map((r) => r.key));
  const due = new Set(labels.datedFollowup.map((r) => r.key));
  const gradeLane = (plan: Plan) => {
    const picked = plan.discovery.selected.map((row) => ({
      key: row.dedupeKey,
      rank: row.originalRank,
      ageDays: +(
        (Date.parse(scenario.asOf) - Date.parse(row.eventOn)) /
        DAY
      ).toFixed(4),
      confidence: row.confidence,
      industry: scenario.industries[row.companyId],
      priority: priority.has(row.dedupeKey),
    }));
    const byIndustry = Object.fromEntries(
      [...new Set(picked.map((x) => x.industry))].map((s) => [
        s ?? "unknown",
        picked.filter((x) => x.industry === s).length,
      ]),
    );
    const neverFresh = picked
      .filter((p) => labels.neverFresh.some((r) => r.key === p.key))
      .map((p) => p.key);
    assert.deepEqual(
      neverFresh,
      [],
      "A stale, alias, conflict or future source was promoted to fresh discovery.",
    );
    return {
      amount: picked.length,
      priorityHits: picked.filter((x) => x.priority).length,
      emptySlots: scenario.budgetPerLane - picked.length,
      expectedPriority: priority.size,
      prohibitedPromotions: neverFresh.length,
      byIndustry,
      namedIndustryCount: Object.keys(byIndustry).filter((k) => k !== "unknown")
        .length,
      primary: picked.filter((p) => p.confidence === "primary-source").length,
      secondaryOnly: picked.filter(
        (p) => p.confidence === "secondary-source-only",
      ).length,
      missingPriority: [...priority].filter(
        (k) => !picked.some((p) => p.key === k),
      ),
      displaced: plan.discovery.displaced,
      picked,
    };
  };
  const active = out.diversified.followUp;
  const selected = new Set(active.selected.map((x) => x.dedupeKey));
  const neverDue = active.selected.filter((p) =>
    labels.neverFollowupNow.some((r) => r.key === p.dedupeKey),
  );
  assert.deepEqual(
    neverDue,
    [],
    "An unapproved, ambiguous or future task appeared as due.",
  );
  const compatible = out.isolated.filter(
    (r) => r.outcome === "individually-due" && due.has(r.key),
  );
  const missing = labels.datedFollowup
    .filter((r) => !selected.has(r.key))
    .map(({ key: needle }) => {
      const row = out.comparison.rows.find((r) => r.id === needle);
      const isolated = out.isolated.find((r) => r.key === needle);
      const held = active.held.find((r) => r.dedupeKey === needle);
      return {
        key: needle,
        held: held?.reason ?? null,
        comparisonReason: row?.reason ?? null,
        compatibleInIsolatedArchive: isolated?.outcome === "individually-due",
        isolatedHold: isolated?.why ?? null,
      };
    });

  return {
    scenario: scenario.id,
    asOf: scenario.asOf,
    lookbackDays: scenario.discoveryLookbackDays,
    observations: scenario.sources.length,
    intents: scenario.intents.length,
    visibleCompanies: out.current.report.counts.eligibleCompanies,
    coveredPriorCheckpoint: out.prior.key,
    comparedPriorAt: out.prior.snapshot.report.asOf,
    defaultDiscovery: gradeLane(out.baseline),
    diversifiedDiscovery: gradeLane(out.diversified),
    datedFollowup: {
      expected: due.size,
      priorityHits: active.selected.filter((x) => due.has(x.dedupeKey)).length,
      selected: active.selected,
      emptySlots: scenario.budgetPerLane - active.selected.length,
      held: active.held,
      harmfulPromotions: neverDue.length,
      nonPrioritySelected: active.selected.filter((x) => !due.has(x.dedupeKey))
        .length,
      upcomingCount: active.upcomingCount,
      futureAuthorizationCount: active.futureAuthorizationCount,
      overlapDefault: out.baseline.followUp.overlapCompanyIds,
      overlapDiversified: active.overlapCompanyIds,
      missing,
      preprocessedCompleted: out.preprocessedCompleted,
      individuallyCompatiblePriorCheckpoints: compatible.length,
    },
    exactArchiveProbes: out.isolated,
  };
}

const SELECTOR_PATH = "../../pipeline/sourcing/analyst-queue.ts";

export function scoreFrozenTwoLanes(
  expectedSelectorSha256 = HASHES[SELECTOR_PATH],
) {
  assert.match(expectedSelectorSha256, /^[a-f0-9]{64}$/);
  const expectedHashes = { ...HASHES, [SELECTOR_PATH]: expectedSelectorSha256 };
  for (const [name, expected] of Object.entries(expectedHashes))
    assert.equal(pin(name), expected, name + " pin");
  const scored = SECOND_HOLDOUT.map((scenario, index) => {
    const out = execute(scenario);
    // Input order must not affect body bytes in either admitted view.
    const backwards = execute({
      ...scenario,
      sources: [...scenario.sources].reverse(),
      intents: [...scenario.intents].reverse(),
    });
    assert.deepEqual(backwards.baseline, out.baseline);
    assert.deepEqual(backwards.diversified, out.diversified);
    return grade(scenario, SECOND_HOLDOUT_LABELS[index], out);
  });
  return {
    selectorCommit:
      expectedSelectorSha256 === HASHES[SELECTOR_PATH]
        ? "1a5f73270b1ad8089155f201fb5f16ec73a314ef"
        : null,
    hashes: expectedHashes,
    budgetPerScenarioPerLane: SECOND_HOLDOUT_LANE_BUDGET,
    optionalSectorCap: CAP_PER_SECTOR,
    boundary:
      "Fictional cases only. Single-pair dated attention and isolated archive compatibility are distinct. No model tuning, live data, investment or timing claim.",
    aggregate: {
      slotsPerLane: scored.length * SECOND_HOLDOUT_LANE_BUDGET,
      discoveryPriorityLabels: scored.reduce(
        (sum, v) => sum + v.defaultDiscovery.expectedPriority,
        0,
      ),
      defaultHits: scored.reduce(
        (sum, v) => sum + v.defaultDiscovery.priorityHits,
        0,
      ),
      diversifiedHits: scored.reduce(
        (sum, v) => sum + v.diversifiedDiscovery.priorityHits,
        0,
      ),
      datedPriorityLabels: scored.reduce(
        (sum, v) => sum + v.datedFollowup.expected,
        0,
      ),
      datedSinglePairHits: scored.reduce(
        (sum, v) => sum + v.datedFollowup.priorityHits,
        0,
      ),
      datedIndividuallyCompatible: scored.reduce(
        (sum, v) =>
          sum + v.datedFollowup.individuallyCompatiblePriorCheckpoints,
        0,
      ),
      harmfulFreshPromotions: scored.reduce(
        (sum, v) =>
          sum +
          v.defaultDiscovery.prohibitedPromotions +
          v.diversifiedDiscovery.prohibitedPromotions,
        0,
      ),
      harmfulDuePromotions: scored.reduce(
        (sum, v) => sum + v.datedFollowup.harmfulPromotions,
        0,
      ),
    },
    scored,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [arg, extra] = process.argv.slice(2);
  const digest = arg?.match(/^--selector-sha256=([a-f0-9]{64})$/)?.[1];
  if (extra || (arg && !digest))
    throw new Error(
      "Usage: node tests/fixtures/sourcing-followup-discovery-scorecard.ts [--selector-sha256=<trusted candidate digest>]",
    );
  console.log(JSON.stringify(scoreFrozenTwoLanes(digest), null, 2));
}
