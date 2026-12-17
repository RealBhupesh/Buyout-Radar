/** Standalone local scorecard; no browser, network, database or source files. */
import assert from "node:assert/strict";
import { arch, platform } from "node:os";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  buildOfflineDealBrief,
  type OfflineDealBrief,
} from "../../pipeline/sourcing/deal-brief.ts";
import { prepareSourcingInbox } from "../../pipeline/sourcing/inbox.ts";
import { exportSourcingShortlist } from "../../pipeline/sourcing/shortlist-export.ts";
import {
  COHORTS,
  CUTOFF,
  PILOT_HOST,
  PILOT_SCOPE,
  PRIOR,
  RAW_ONLY_SENTINEL,
  REVIEW_BUDGET,
  eventKey,
  packet,
  sha,
  type Cohort,
  type Expected,
} from "./sourcing-pilot-scorecard-holdout.ts";

type Outcome = {
  id: string;
  expected: Expected;
  observed: Expected | "invalid-artifact";
  reason: string;
  comparisonReason: string | null;
  oracleWitnesses: number;
  observedWitnesses: number;
  matchingWitnesses: number;
};
type Phase = {
  packetAndComparisonMs: number;
  exportAndPinMs: number;
  briefingAndOracleMs: number;
  totalMs: number;
};
const cmp = (a: string, b: string) => (a === b ? 0 : a < b ? -1 : 1);
const eligible = new Set(["new", "changed", "unchanged"]);

function queueMetrics(queue: string[], expected: Set<string>) {
  const first = queue.slice(0, REVIEW_BUDGET);
  const hits = first.filter((k) => expected.has(k)).length;
  return {
    first,
    hits,
    otherSlots: first.length - hits,
    unusedSlots: REVIEW_BUDGET - first.length,
    precision: hits / REVIEW_BUDGET,
    recall: hits / expected.size,
  };
}

function recencyQueue(cohort: Cohort) {
  const raws = cohort.current.filter(
    (r) => r.primary && r.publishedOn <= CUTOFF && r.availableOn <= CUTOFF,
  );
  return [
    ...new Set(
      raws
        .sort(
          (a, b) =>
            cmp(b.availableOn, a.availableOn) ||
            cmp(b.publishedOn, a.publishedOn) ||
            cmp(eventKey(a), eventKey(b)),
        )
        .map(eventKey),
    ),
  ];
}

export async function runCohort(cohort: Cohort, reverse = false) {
  const t0 = performance.now();
  const order = <T>(list: readonly T[]) =>
    reverse ? [...list].reverse() : list;
  const prepared = prepareSourcingInbox(
    {
      schemaVersion: 1,
      scopeId: PILOT_SCOPE,
      prior: {
        snapshotId: "pilot-prior",
        packet: packet(PRIOR, order(cohort.prior), cohort.mode),
      },
      current: {
        snapshotId: "pilot-current",
        packet: packet(CUTOFF, order(cohort.current), cohort.mode),
      },
    },
    { allowedHosts: [PILOT_HOST] },
  );
  assert.ok(prepared.status !== "invalid-inbox");
  const comparison = prepared.comparison;
  assert.equal(comparison.status, "ok");
  const readyOracle = new Set(
    cohort.labels
      .filter((x) => x.disposition === "ready")
      .map((x) => eventKey(x.fact)),
  );
  const reviewQueue = comparison.rows
    .filter((row) => eligible.has(row.status) && row.after)
    .sort(
      (a, b) =>
        a.after!.rank - b.after!.rank ||
        b.after!.trigger.score - a.after!.trigger.score ||
        cmp(b.after!.trigger.eventOn, a.after!.trigger.eventOn) ||
        cmp(a.id, b.id),
    )
    .map((row) => row.id);
  const t1 = performance.now();
  const decisions = order(cohort.labels).map(({ fact, decision }) => ({
    dedupeKey: eventKey(fact),
    scopeId:
      decision === "foreign-watch" ? "fictional-unrelated-scope" : PILOT_SCOPE,
    snapshotId:
      decision === "stale-watch"
        ? prepared.prior.snapshotId
        : prepared.current.snapshotId,
    decision:
      decision === "stale-watch" || decision === "foreign-watch"
        ? "watch"
        : decision,
  }));
  const shortlist = exportSourcingShortlist(
    reverse
      ? { ...comparison, rows: [...comparison.rows].reverse() }
      : comparison,
    decisions,
    { format: "json" },
  );
  if (shortlist.status !== "ok") throw new Error(shortlist.issue);
  const shortlistSha = sha(shortlist.text);
  const t2 = performance.now();
  const outcomes: Outcome[] = [];
  const records: [string, OfflineDealBrief, string][] = [];
  for (const label of cohort.labels) {
    const id = eventKey(label.fact);
    const comparisonReason =
      comparison.rows.find((r) => r.id === id)?.reason ?? null;
    if (label.comparisonExpected)
      assert.equal(
        comparisonReason,
        label.comparisonExpected,
        id + " comparison reason",
      );
    let brief: OfflineDealBrief | null = null;
    let observed: Outcome["observed"];
    let reason: string;
    // Public-demo policy check only: the portable core also serves offline
    // analysts, but a filing-labeled artifact is not a supported demo input.
    if (comparison.mode !== "synthetic") {
      reason = "filing-artifact-not-admitted-to-synthetic-pilot";
      observed = "demo-mode-no-go";
    } else {
      const result = await buildOfflineDealBrief({
        shortlistJson: shortlist.text,
        expectedShortlistSha256: shortlistSha,
        scopeId: PILOT_SCOPE,
        currentSnapshotId: prepared.current.snapshotId,
        dedupeKey: id,
      });
      if (result.status === "ready") {
        observed = "ready";
        reason = result.brief.comparison.reason;
        brief = result.brief;
        assert.ok(!result.markdown.includes(RAW_ONLY_SENTINEL));
        assert.ok(!result.markdown.includes("https://"));
        records.push([id, result.brief, result.markdown]);
      } else if (result.status === "review-required") {
        reason = result.reason;
        observed = result.reason;
        assert.ok(!("markdown" in result));
      } else {
        reason = result.reason;
        const invisible =
          !comparison.rows.some((r) => r.id === id) &&
          label.fact.availableOn > CUTOFF;
        observed =
          reason !== "selection-not-found"
            ? "invalid-artifact"
            : invisible
              ? "not-visible-at-cutoff"
              : "not-selected";
        assert.ok(!("markdown" in result));
      }
    }
    let matchingWitnesses = 0;
    if (brief && label.witnesses) {
      const expected = label.witnesses.map((r) =>
        [
          r.source,
          sha(r.excerpt),
          r.locator,
          r.publishedOn,
          r.availableOn,
          r.primary ? "primary" : "secondary",
        ].join("\u0000"),
      );
      const actual = brief.references.map((r) =>
        [
          r.sourceId,
          r.sha256,
          r.locator,
          r.publishedOn,
          r.availableOn,
          r.kind,
        ].join("\u0000"),
      );
      matchingWitnesses = expected.filter((ref) => actual.includes(ref)).length;
      assert.deepEqual(
        [...actual].sort(cmp),
        [...expected].sort(cmp),
        id + " exact current references",
      );
      assert.equal(brief.dedupeKey, id);
      assert.equal(brief.observation.eventOn, label.fact.eventOn);
      assert.equal(brief.observation.kind, label.fact.kind);
      assert.equal(
        brief.observation.firstAvailableOn,
        [...label.witnesses].map((r) => r.availableOn).sort(cmp)[0],
      );
      assert.equal(brief.current.asOf, CUTOFF);
      assert.equal(brief.current.snapshotId, prepared.current.snapshotId);
    }
    outcomes.push({
      id,
      expected: label.disposition,
      observed,
      reason,
      comparisonReason,
      oracleWitnesses: label.witnesses?.length ?? 0,
      observedWitnesses: brief?.references.length ?? 0,
      matchingWitnesses,
    });
  }
  const end = performance.now();
  return {
    cohort: cohort.id,
    scopeCoverage: {
      prior: comparison.prior?.coverage,
      current: comparison.current?.coverage,
    },
    inputObservations: {
      prior: cohort.prior.length,
      current: cohort.current.length,
    },
    watchRows: shortlist.rows,
    queue: readyOracle.size
      ? {
          evidence: queueMetrics(reviewQueue, readyOracle),
          asOfRecency: queueMetrics(recencyQueue(cohort), readyOracle),
        }
      : null,
    outcomes,
    canonicalDigest: sha(JSON.stringify(records)),
    timing: {
      packetAndComparisonMs: t1 - t0,
      exportAndPinMs: t2 - t1,
      briefingAndOracleMs: end - t2,
      totalMs: end - t0,
    } satisfies Phase,
  };
}

function summary(cohorts: Awaited<ReturnType<typeof runCohort>>[]) {
  const labels = cohorts.flatMap((cohort) => cohort.outcomes);
  const expectedReady = labels.filter((r) => r.expected === "ready").length;
  const actualReady = labels.filter((r) => r.observed === "ready").length;
  const oracleWitnesses = labels.reduce(
    (acc, row) => acc + row.oracleWitnesses,
    0,
  );
  const expectedSuppressed = labels.length - expectedReady;
  const falseReady = labels.filter(
    (row) => row.expected !== "ready" && row.observed === "ready",
  ).length;
  const decisionsMatching = labels.filter(
    (row) => row.expected === row.observed,
  ).length;
  const matchingWitnesses = labels.reduce(
    (acc, row) => acc + row.matchingWitnesses,
    0,
  );
  return {
    expectedReady,
    actualReady,
    expectedSuppressed,
    falseReady,
    decisionsMatching,
    totalDecisions: labels.length,
    oracleWitnesses,
    matchingWitnesses,
  };
}

function quantile(values: readonly number[], q: number) {
  const ordered = [...values].sort((a, b) => a - b);
  return +ordered[Math.ceil(ordered.length * q) - 1].toFixed(3);
}
const distribution = (values: readonly number[]) => ({
  p50: quantile(values, 0.5),
  p95: quantile(values, 0.95),
  min: quantile(values, Number.EPSILON),
  max: quantile(values, 1),
});
const stable = (value: Awaited<ReturnType<typeof runCohort>>) => {
  const { timing: _timing, ...quality } = value;
  return quality;
};

export async function runPilotScorecard(samples = 30) {
  assert.ok(Number.isInteger(samples) && samples >= 0 && samples <= 100);
  const first = [];
  for (const cohort of COHORTS) first.push(await runCohort(cohort));
  const quality = summary(first);
  assert.equal(
    quality.decisionsMatching,
    quality.totalDecisions,
    JSON.stringify(
      first.flatMap((c) => c.outcomes).filter((o) => o.expected !== o.observed),
    ),
  );
  assert.equal(quality.falseReady, 0);
  assert.equal(quality.oracleWitnesses, quality.matchingWitnesses);
  // Order replays must preserve the product's exact generated artifacts for the
  // complete cohort. Partial packet diagnostics carry original row numbers,
  // so their snapshot IDs are deliberately not claimed invariant under reorder.
  assert.deepEqual(stable(await runCohort(COHORTS[0], true)), stable(first[0]));

  const timings: Record<string, Phase[]> = {};
  if (samples) {
    for (let warm = 0; warm < 6; warm++) {
      for (const cohort of COHORTS) await runCohort(cohort);
    }
    for (let i = 0; i < samples; i++) {
      // Alternate cohort order, without running concurrent workloads.
      for (const cohort of i % 2 ? [...COHORTS].reverse() : COHORTS) {
        const row = await runCohort(cohort);
        (timings[cohort.id] ??= []).push(row.timing);
      }
    }
  }
  const latencyMs = Object.fromEntries(
    Object.entries(timings).map(([id, values]) => [
      id,
      Object.fromEntries(
        [
          "packetAndComparisonMs",
          "exportAndPinMs",
          "briefingAndOracleMs",
          "totalMs",
        ].map((phase) => [
          phase,
          distribution(values.map((v) => v[phase as keyof Phase])),
        ]),
      ),
    ]),
  );
  return {
    runtime: { node: process.version, platform: platform(), arch: arch() },
    data: "Entirely fictional, point-in-time pilot holdout; not verified real accuracy or speed.",
    reviewBudget: REVIEW_BUDGET,
    quality,
    cohorts: first.map(stable),
    latencyMs: samples ? { samples, warmups: 6, cohorts: latencyMs } : null,
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const args = process.argv.slice(2);
  const samples =
    args[0] === "--quality-only" ? 0 : args[0] ? Number(args[0]) : 30;
  if (args.length > 1)
    throw new Error(
      "Usage: node sourcing-pilot-scorecard.ts [count | --quality-only]",
    );
  console.log(JSON.stringify(await runPilotScorecard(samples), null, 2));
}
