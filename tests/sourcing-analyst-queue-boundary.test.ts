import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing.ts";
import {
  planSourcingAnalystQueue,
  type DatedSourcingWatch,
  type SourcingAnalystPlanInput,
} from "../pipeline/sourcing/analyst-queue.ts";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";

const scopeId = "fictional-queue-boundary";
const priorCutoff = "2026-11-03T12:00:00.000Z";
const currentCutoff = "2026-11-15T12:00:00.000Z";
const future = "2026-11-15T12:00:00.001Z";
const locator = "Fictional operator fixture note, section four";

function signal(companyId: string, older = false): SourcingSignal {
  return {
    companyId,
    eventId: "fictional-review",
    kind: "strategic-review",
    eventOn: older ? "2026-10-09" : "2026-10-30",
    publishedOn: older ? "2026-10-10" : "2026-10-31",
    availableOn: older ? "2026-10-11" : "2026-11-01",
    evidence: {
      sourceId: `notice-${companyId}`,
      kind: "primary",
      title: "Fictional issuer exhibit",
      locator,
      sha256: createHash("sha256").update(companyId).digest("hex"),
      url: null,
    },
  };
}

function fixtures() {
  const active = signal("fictional-active");
  const laterRank = signal("fictional-secondary");
  const archived = signal("fictional-archived", true);
  const signals = [active, laterRank, archived];
  const prior = {
    scopeId,
    snapshotId: "fictional-prior",
    report: rankSourcingSignals(priorCutoff, signals, {
      mode: "synthetic",
      lookbackDays: 30,
    }),
    intakeStatus: "ok" as const,
  };
  const current = {
    scopeId,
    snapshotId: "fictional-current",
    report: rankSourcingSignals(currentCutoff, signals, {
      mode: "synthetic",
      lookbackDays: 30,
    }),
    intakeStatus: "ok" as const,
  };
  return {
    active,
    laterRank,
    archived,
    prior,
    current,
    comparison: compareSourcingSnapshots(prior, current),
  };
}

function watch(
  signal: SourcingSignal,
  changes: Partial<DatedSourcingWatch> = {},
): DatedSourcingWatch {
  const { sourceId, sha256, locator } = signal.evidence;
  return {
    scopeId,
    snapshotId: "fictional-prior",
    dedupeKey: `${signal.companyId}/${signal.eventId}`,
    decision: "watch",
    authorizedOn: "2026-11-04T12:00:00.000Z",
    dueOn: currentCutoff,
    anchor: { sourceId, sha256, locator },
    ...changes,
  };
}

function plan(input: SourcingAnalystPlanInput) {
  const output = planSourcingAnalystQueue(input);
  if (output.status !== "ok") throw new Error(output.issue);
  return output;
}

it("foreign sector labels and due-date edits do not change ranked or optional discovery", () => {
  const { active, laterRank, archived, current, comparison } = fixtures();
  const before = structuredClone({ current, comparison });
  const assignments = [
    { companyId: active.companyId, sectorId: "industrial" },
    { companyId: laterRank.companyId, sectorId: "industrial" },
  ];
  const base = plan({
    current,
    comparison,
    diversification: { maxPerSector: 1, assignments },
  });
  const ranked = plan({ current });
  const extras = [
    { companyId: "fictional-external", sectorId: "fixture-unused-taxonomy" },
    { companyId: archived.companyId, sectorId: "fixture-archived-taxonomy" },
  ];
  const unbound = watch(active, {
    dedupeKey: "fictional-unbound-identifier/fictional-note",
  });
  const known = watch(laterRank, {
    anchor: { ...watch(laterRank).anchor, locator: "Article paragraph 4" },
  });
  const watches = [
    watch(archived),
    watch(active, { dueOn: future }),
    unbound,
    known,
    watch(active, {
      scopeId: "different-fictional-scope",
      dedupeKey: "fixture-other-team/fixture-note",
    }),
    watch(active, {
      dedupeKey: "fixture-future-team/fixture-note",
      authorizedOn: future,
      dueOn: future,
    }),
  ];
  const output = plan({
    current,
    comparison,
    diversification: {
      maxPerSector: 1,
      assignments: [...assignments, ...extras],
    },
    watches,
  });
  expect(output.discovery).toEqual(base.discovery);
  expect(plan({ current, comparison, watches }).discovery).toEqual(
    ranked.discovery,
  );
  expect(output.followUp).toMatchObject({
    selected: [
      {
        dedupeKey: watch(archived).dedupeKey,
        evidenceStatus: "historical-only",
      },
    ],
    upcomingCount: 1,
    futureAuthorizationCount: 1,
    held: [
      { dedupeKey: null, reason: "current-evidence-held" },
      { dedupeKey: null, reason: "outside-scope" },
      { dedupeKey: known.dedupeKey, reason: "anchor-unavailable" },
    ],
  });
  expect(
    output.discovery.selected.some(
      (row) => row.companyId === archived.companyId,
    ),
  ).toBe(false);
  expect({ current, comparison }).toEqual(before);
  for (const omit of [
    "fixture-unused-taxonomy",
    "fixture-archived-taxonomy",
    "fixture-other-team",
    "fixture-future-team",
    unbound.dedupeKey,
    known.anchor.locator,
    locator,
  ])
    expect(JSON.stringify(output)).not.toContain(omit);
});
