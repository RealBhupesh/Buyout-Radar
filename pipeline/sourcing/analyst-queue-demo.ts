/** Fixed, attributed fiction for the local analyst queue walkthrough; not evaluation data. */
import { createHash } from "node:crypto";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";
import type {
  DatedSourcingWatch,
  SourcingAnalystPlanInput,
} from "./analyst-queue.ts";
import {
  compareSourcingSnapshots,
  type SourcingSnapshot,
} from "./compare-snapshots.ts";

const scopeId = "fictional-queue-demo";
const priorAsOf = "2026-12-05T09:00:00.000Z";
const currentAsOf = "2026-12-18T09:00:00.000Z";
const nextReviewAt = "2026-12-18T09:00:00.001Z";

type Declaration = {
  companyId: string;
  sectorId: string;
  kind: SourcingSignal["kind"];
  eventOn: string;
  publishedOn: string;
  availableOn: string;
  sourceKind?: "primary" | "secondary";
};

function example(declaration: Declaration) {
  const {
    companyId,
    sectorId,
    kind,
    eventOn,
    publishedOn,
    availableOn,
    sourceKind = "primary",
  } = declaration;
  const excerpt =
    "Fictional analyst-queue example, not a real filing: " +
    companyId +
    " has a " +
    kind +
    " observation dated " +
    eventOn +
    ".";
  const signal: SourcingSignal = {
    companyId,
    eventId: kind + "-demo",
    kind,
    eventOn,
    publishedOn,
    availableOn,
    evidence: {
      kind: sourceKind,
      sourceId: "bulletin-" + companyId,
      title: "Fictional local bulletin",
      locator: "table 1, row 1",
      sha256: createHash("sha256").update(excerpt, "utf8").digest("hex"),
      url: null,
    },
  };
  return { signal, sectorId, excerpt };
}

/** Small authored source inputs for byte-for-byte demo replay; never a measured corpus. */
export function buildFictionalAnalystQueueSources() {
  const workflow = [
    ["alder", "2026-12-13", "2026-12-14", "2026-12-15"],
    ["birch", "2026-12-12", "2026-12-13", "2026-12-14"],
    ["cedar", "2026-12-11", "2026-12-12", "2026-12-13"],
    ["dogwood", "2026-12-10", "2026-12-11", "2026-12-12"],
    ["elm", "2026-12-09", "2026-12-10", "2026-12-11"],
  ] as const;
  const current = workflow.map(([name, event, published, available]) =>
    example({
      companyId: "fictional-workflow-" + name,
      sectorId: "workflow-software",
      kind: "strategic-review",
      eventOn: event + "T09:00:00.000Z",
      publishedOn: published + "T10:00:00.000Z",
      availableOn: available + "T08:00:00.000Z",
    }),
  );
  current.push(
    example({
      companyId: "fictional-industrial-fir",
      sectorId: "industrial-equipment",
      kind: "refinancing",
      eventOn: "2026-12-14T09:00:00.000Z",
      publishedOn: "2026-12-15T10:00:00.000Z",
      availableOn: "2026-12-15T11:00:00.000Z",
    }),
    example({
      companyId: "fictional-services-ginkgo",
      sectorId: "field-services",
      kind: "management-transition",
      sourceKind: "secondary",
      eventOn: "2026-12-15T09:00:00.000Z",
      publishedOn: "2026-12-16T10:00:00.000Z",
      availableOn: "2026-12-16T11:00:00.000Z",
    }),
  );
  const prior = [
    example({
      companyId: "fictional-archive-hemlock",
      sectorId: "materials",
      kind: "divestiture",
      eventOn: "2026-11-14T09:00:00.000Z",
      publishedOn: "2026-11-15T14:00:00.000Z",
      availableOn: "2026-11-16T11:00:00.000Z",
    }),
  ];
  return { scopeId, priorAsOf, currentAsOf, prior, current };
}

function snapshot(
  id: string,
  asOf: string,
  signals: SourcingSignal[],
): SourcingSnapshot {
  return {
    snapshotId: "fictional-queue-" + id,
    scopeId,
    intakeStatus: "ok",
    report: rankSourcingSignals(asOf, signals, {
      mode: "synthetic",
      lookbackDays: 30,
    }),
  };
}

function watch(
  source: SourcingSignal,
  chosenSnapshot: SourcingSnapshot,
  authorizedOn: string,
  dueOn: string,
): DatedSourcingWatch {
  const { sourceId, sha256, locator } = source.evidence;
  return {
    scopeId,
    snapshotId: chosenSnapshot.snapshotId,
    dedupeKey: source.companyId + "/" + source.eventId,
    decision: "watch",
    authorizedOn,
    dueOn,
    anchor: { sourceId, sha256, locator },
  };
}

/** Three immutable-by-convention local inputs from canonical rank/comparison. */
export function buildFictionalAnalystQueueFixtures(): {
  standard: SourcingAnalystPlanInput;
  optional: SourcingAnalystPlanInput;
  empty: SourcingAnalystPlanInput;
} {
  const source = buildFictionalAnalystQueueSources();
  const prior = snapshot(
    "prior",
    priorAsOf,
    source.prior.map((row) => row.signal),
  );
  const current = snapshot(
    "current",
    currentAsOf,
    source.current.map((row) => row.signal),
  );
  const comparison = compareSourcingSnapshots(prior, current);
  const standard = {
    current,
    comparison,
    discoveryBudget: 5,
    followUpBudget: 5,
    watches: [
      watch(
        source.prior[0].signal,
        prior,
        "2026-12-06T09:00:00.000Z",
        currentAsOf,
      ),
      watch(source.current[0].signal, current, currentAsOf, nextReviewAt),
    ],
  };
  const optional = {
    ...standard,
    diversification: {
      maxPerSector: 2,
      assignments: source.current.map(({ signal, sectorId }) => ({
        companyId: signal.companyId,
        sectorId,
      })),
    },
  };
  const emptyPrior = snapshot("empty-prior", priorAsOf, []);
  const emptyCurrent = snapshot("empty-current", currentAsOf, []);
  const empty = {
    current: emptyCurrent,
    comparison: compareSourcingSnapshots(emptyPrior, emptyCurrent),
    discoveryBudget: 5,
    followUpBudget: 5,
    diversification: { maxPerSector: 2, assignments: [] },
  };
  return { standard, optional, empty };
}
