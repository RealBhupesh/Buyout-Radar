import { describe, expect, it } from "vitest";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";
import { rankSourcingSignals } from "../packages/engine/src/sourcing.ts";
import {
  CURRENT_AS_OF,
  CURRENT_ROWS,
  DAY,
  LOOKBACK_DAYS,
  PRIOR_AS_OF,
  PRIOR_ROWS,
  ambiguous,
  holdoutReports,
  holdoutSignal,
  late,
  missing,
  unchanged,
  unsupportedWithdrawal,
} from "./fixtures/sourcing-worklist-holdout.ts";

type Snapshot = Parameters<typeof compareSourcingSnapshots>[0];
type Compared = ReturnType<typeof compareSourcingSnapshots>;

const scopeId = "fictional-owner-scope";
const priorId = "a".repeat(64);
const currentId = "b".repeat(64);
const rank = (
  date: string,
  rows: unknown,
  options?: Parameters<typeof rankSourcingSignals>[2],
) =>
  rankSourcingSignals(date, rows, {
    lookbackDays: LOOKBACK_DAYS,
    limit: 100,
    ...options,
  });
const record = (
  report: Snapshot["report"],
  snapshotId: string,
  intakeStatus: Snapshot["intakeStatus"] = "ok",
): Snapshot => ({ snapshotId, scopeId, report, intakeStatus });
const row = (result: Compared, id: string) => {
  const entry = result.rows.find((item) => item.id === id);
  if (!entry) throw new Error("Expected review worklist row " + id);
  return entry;
};

describe("independent fictional sourcing worklist holdout", () => {
  it("distinguishes new cutoff-visible evidence, changed pins, historical replay and unresolved conflict", () => {
    const { prior, current } = holdoutReports();
    expect(prior.counts.future).toBe(1);
    expect(current.counts.future).toBe(0);
    expect(current.counts.duplicate).toBe(1);
    const result = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(result.status).toBe("ok");
    const steady = row(result, "fictional-steady/annual-review");
    expect(steady.status).toBe("unchanged");
    expect(steady.materialChanges).toEqual([]);
    expect(steady.before?.trigger.firstAvailableOn).toBe(unchanged.availableOn);
    expect(steady.after?.trigger.firstAvailableOn).toBe(unchanged.availableOn);
    expect(steady.priorityDrift).not.toBeNull();
    expect(steady.priorityDrift?.scoreAfter).not.toBe(
      steady.priorityDrift?.scoreBefore,
    );

    const corrected = row(result, "fictional-updated/same-review");
    expect(corrected.status).toBe("changed");
    expect(corrected.before?.trigger.evidence[0].sha256).not.toBe(
      corrected.after?.trigger.evidence[0].sha256,
    );
    expect(corrected.before?.trigger.evidence[0].locator).not.toBe(
      corrected.after?.trigger.evidence[0].locator,
    );
    expect(corrected.materialChanges.length).toBeGreaterThan(0);

    const newlyVisible = row(result, "fictional-late/embargoed-review");
    expect(newlyVisible.status).toBe("new");
    expect(newlyVisible.before).toBeNull();
    expect(newlyVisible.after?.trigger.firstAvailableOn).toBe(late.availableOn);
    expect(newlyVisible.after?.trigger.eventOn).toBe(late.eventOn);

    const held = row(result, "fictional-ambiguous/disputed");
    expect(held.status).toBe("review");
    expect(held.before?.trigger.eventId).toBe(ambiguous.eventId);
    expect(held.after).toBeNull();
    expect(held.afterReview).toBeTruthy();
  });

  it("quarantines a misleading new alias and occurrence-year drift without blocking independent evidence", () => {
    const { prior, current } = holdoutReports();
    const comparison = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    for (const key of [
      "fictional-alias/original-review",
      "fictional-alias/renamed-bargain",
    ]) {
      expect(row(comparison, key)).toMatchObject({
        status: "review",
        reason: "cross-snapshot-evidence-alias",
      });
    }
    expect(row(comparison, "fictional-alias/genuine-new-event").status).toBe(
      "new",
    );
    const sameEvidenceWrongYear = row(
      comparison,
      "fictional-year/year-boundary",
    );
    expect(sameEvidenceWrongYear).toMatchObject({
      status: "review",
      reason: "cross-snapshot-evidence-conflict",
    });
    expect(sameEvidenceWrongYear.materialChanges).toContain("event-date");
    expect(sameEvidenceWrongYear.before?.trigger.eventOn.slice(0, 4)).toBe(
      "2026",
    );
    expect(sameEvidenceWrongYear.after?.trigger.eventOn.slice(0, 4)).toBe(
      "2027",
    );
  });

  it("does not launder a previously reviewed witness through a different event ID", () => {
    const sample = holdoutSignal("fictional-held-anchor", "old-id");
    const before = rank(PRIOR_AS_OF, [
      sample,
      { ...sample, kind: "divestiture" },
    ]);
    const after = rank(CURRENT_AS_OF, [{ ...sample, eventId: "renamed-id" }]);
    expect(before.candidates).toEqual([]);
    expect(before.review).toHaveLength(1);
    expect(after.candidates).toHaveLength(1);
    const result = compareSourcingSnapshots(
      record(before, priorId),
      record(after, currentId),
    );
    expect(row(result, "fictional-held-anchor/renamed-id")).toMatchObject({
      status: "review",
      reason: "cross-snapshot-evidence-alias",
    });
    expect(row(result, "fictional-held-anchor/old-id").status).toBe("review");
  });

  it("does not turn missing or aged-away evidence into a confirmed withdrawal", () => {
    const { prior, current } = holdoutReports();
    const comparison = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(row(comparison, "fictional-aging/near-lookback")).toMatchObject({
      status: "not-reobserved",
      reason: "aged-out",
      after: null,
    });
    expect(row(comparison, "fictional-missing/quiet-issuer")).toMatchObject({
      status: "not-reobserved",
      after: null,
    });
    const invalidWithdrawal = rank(CURRENT_AS_OF, [
      ...CURRENT_ROWS,
      unsupportedWithdrawal,
    ]);
    expect(invalidWithdrawal.counts.invalid).toBe(1);
    const explicitlyLabeledButUnsupported = compareSourcingSnapshots(
      record(prior, priorId),
      record(invalidWithdrawal, currentId, "partial"),
    );
    expect(
      row(explicitlyLabeledButUnsupported, "fictional-missing/quiet-issuer")
        .status,
    ).toBe("not-visible-in-slice");
  });

  it("does not infer disappearance from an output candidate limit or an unknown intake", () => {
    const { prior } = holdoutReports();
    const visibleOne = rank(CURRENT_AS_OF, CURRENT_ROWS, { limit: 1 });
    expect(visibleOne.counts.eligibleCompanies).toBeGreaterThan(
      visibleOne.candidates.length,
    );
    const limited = compareSourcingSnapshots(
      record(prior, priorId),
      record(visibleOne, currentId),
    );
    expect(row(limited, "fictional-missing/quiet-issuer").status).toBe(
      "not-visible-in-slice",
    );
    const unknownIntake = {
      snapshotId: currentId,
      scopeId,
      report: rank(CURRENT_AS_OF, []),
    };
    const unknown = compareSourcingSnapshots(
      record(prior, priorId),
      unknownIntake,
    );
    expect(row(unknown, "fictional-missing/quiet-issuer").status).toBe(
      "not-visible-in-slice",
    );
  });

  it("respects the per-issuer trigger cap even when every eligible issuer is displayed", () => {
    const target = holdoutSignal("fictional-crowd", "small-notice", {
      kind: "management-transition",
    });
    const competitors = Array.from({ length: 7 }, (_, i) =>
      holdoutSignal("fictional-crowd", "larger-" + i),
    );
    const prior = rank(PRIOR_AS_OF, [target]);
    const current = rank(CURRENT_AS_OF, [target, ...competitors]);
    expect(current.counts.eligibleCompanies).toBe(1);
    expect(current.candidates[0].triggers).toHaveLength(5);
    expect(current.candidates[0].triggerCount).toBe(8);
    const result = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(row(result, "fictional-crowd/small-notice").status).toBe(
      "not-visible-in-slice",
    );
  });

  it("does not infer novelty when a prior issuer witness could have been beyond the retained cap", () => {
    const oldId = "same-reviewed-event";
    const issuer = "fictional-seven-witnesses";
    const witnesses = Array.from({ length: 7 }, (_, i) => {
      const base = holdoutSignal(issuer, "witness-" + i);
      return {
        ...base,
        eventId: oldId,
        evidence: { ...base.evidence, sourceId: "notice-" + i },
      };
    });
    const prior = rank(PRIOR_AS_OF, witnesses);
    expect(prior.candidates[0].trigger.evidenceCount).toBe(7);
    expect(prior.candidates[0].trigger.evidence).toHaveLength(6);
    const omitted = witnesses.find(({ evidence }) =>
      prior.candidates[0].trigger.evidence.every(
        (visible) => visible.sha256 !== evidence.sha256,
      ),
    )!;
    expect(omitted).toBeDefined();
    const current = rank(CURRENT_AS_OF, [
      { ...omitted, eventId: "different-event-id" },
    ]);
    const comparison = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(comparison.prior?.coverage).toBe("bounded");
    expect(row(comparison, issuer + "/different-event-id")).toMatchObject({
      status: "not-visible-in-slice",
      reason: "prior-coverage-limited",
    });
  });

  it("does not assume a saturated prior review sample proves an unseen row is novel", () => {
    const event = holdoutSignal("fictional-saturated-review", "many-sources");
    const originals = Array.from({ length: 13 }, (_, i) => ({
      ...event,
      kind: i < 7 ? ("strategic-review" as const) : ("divestiture" as const),
      evidence: { ...event.evidence, locator: "Section " + i },
    }));
    const prior = rank(PRIOR_AS_OF, originals);
    expect(prior.review[0].observations).toHaveLength(12);
    const next = holdoutSignal("fictional-next", "newly-visible");
    const current = rank(CURRENT_AS_OF, [next]);
    const comparison = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(comparison.prior?.coverage).toBe("bounded");
    expect(row(comparison, next.companyId + "/" + next.eventId).status).toBe(
      "not-visible-in-slice",
    );
  });

  it("does not infer disappearance from a capped conflict sample", () => {
    const target = holdoutSignal("fictional-z-target", "old-signal");
    const conflictingExamples = Array.from({ length: 100 }, (_, i) =>
      holdoutSignal("fictional-a-review-" + i, "other-signal"),
    );
    const originals = [...conflictingExamples, target];
    const competing = originals.map((event) => ({
      ...event,
      kind: "divestiture" as const,
    }));
    const prior = rank(PRIOR_AS_OF, [target]);
    const current = rank(CURRENT_AS_OF, [...originals, ...competing]);
    expect(current.counts.reviews).toBe(101);
    expect(current.review).toHaveLength(100);
    expect(current.review.some((item) => item.eventId === target.eventId)).toBe(
      false,
    );
    const result = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(row(result, "fictional-z-target/old-signal").status).toBe(
      "not-visible-in-slice",
    );
  });

  it("refuses comparisons across untrusted scope, mode, lookback or time order", () => {
    const { prior, current } = holdoutReports();
    const before = record(prior, priorId);
    const after = record(current, currentId);
    const incomparable = [
      { ...after, scopeId: "different-owner-scope" },
      { ...after, report: { ...after.report, mode: "filing" as const } },
      {
        ...after,
        report: rank(CURRENT_AS_OF, CURRENT_ROWS, {
          lookbackDays: LOOKBACK_DAYS - 1,
        }),
      },
      { ...before, snapshotId: currentId },
      { ...after, snapshotId: priorId },
      {
        ...after,
        report: rank(new Date(Date.parse(PRIOR_AS_OF) - DAY).toISOString(), [
          missing,
        ]),
      },
    ];
    for (const other of incomparable) {
      expect(compareSourcingSnapshots(before, other)).toMatchObject({
        status: "not-comparable",
        rows: [],
      });
    }
  });

  it("does not call a formerly clipped but now visible event new", () => {
    const extra = holdoutSignal("fictional-a-prior", "stronger");
    const hidden = holdoutSignal("fictional-z-prior", "small", {
      kind: "management-transition",
    });
    const prior = rank(PRIOR_AS_OF, [extra, hidden], { limit: 1 });
    expect(prior.candidates[0].companyId).toBe(extra.companyId);
    const current = rank(CURRENT_AS_OF, [extra, hidden]);
    const result = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    expect(row(result, "fictional-z-prior/small")).toMatchObject({
      status: "not-visible-in-slice",
      reason: "prior-coverage-limited",
    });
  });

  it("does not treat evidence emerging from review as independently approved", () => {
    const sample = holdoutSignal("fictional-clearing", "flaggable");
    const prior = rank(PRIOR_AS_OF, [
      sample,
      { ...sample, kind: "divestiture" },
    ]);
    const current = rank(CURRENT_AS_OF, [sample]);
    const result = compareSourcingSnapshots(
      record(prior, priorId),
      record(current, currentId),
    );
    const entry = row(result, "fictional-clearing/flaggable");
    expect(entry).toMatchObject({
      status: "changed",
      reason: "previously-in-review",
    });
    expect(entry.beforeReview).toBeTruthy();
    expect(entry.after?.trigger.dedupeKey).toBe(entry.id);
  });

  it("does not carry a historical watch to changed evidence or a renamed alias", async () => {
    const { exportSourcingShortlist } =
      await import("../pipeline/sourcing/shortlist-export.ts");
    const { prior, current } = holdoutReports();
    const before = record(prior, priorId);
    const after = record(current, currentId);
    const delta = compareSourcingSnapshots(before, after);
    const corrected = "fictional-updated/same-review";
    const ambiguousAlias = "fictional-alias/renamed-bargain";
    const independent = "fictional-alias/genuine-new-event";
    const historicalWatch = {
      scopeId,
      dedupeKey: corrected,
      snapshotId: priorId,
      decision: "watch" as const,
    };
    const format = { format: "json" as const };

    expect(
      exportSourcingShortlist(delta, [historicalWatch], format),
    ).toMatchObject({ status: "ok", rows: 0 });
    expect(
      exportSourcingShortlist(
        delta,
        [
          {
            scopeId,
            dedupeKey: ambiguousAlias,
            snapshotId: currentId,
            decision: "watch",
          },
        ],
        format,
      ),
    ).toMatchObject({ status: "ok", rows: 0 });

    const reviewedAlias = exportSourcingShortlist(
      delta,
      [
        {
          scopeId,
          dedupeKey: ambiguousAlias,
          snapshotId: currentId,
          decision: "review",
        },
      ],
      format,
    );
    expect(reviewedAlias).toMatchObject({ status: "ok", rows: 0 });
    const chosen = [
      {
        scopeId,
        dedupeKey: independent,
        snapshotId: currentId,
        decision: "watch" as const,
      },
    ];
    const saved = exportSourcingShortlist(delta, chosen, format);
    expect(saved).toMatchObject({ status: "ok", rows: 1 });
    expect(JSON.stringify(exportSourcingShortlist(delta, chosen, format))).toBe(
      JSON.stringify(saved),
    );

    // A different current snapshot can have byte-identical triggers; a prior
    // decision receipt still must not be accepted under the new snapshot pin.
    const nextId = "c".repeat(64);
    const next = compareSourcingSnapshots(before, {
      ...after,
      snapshotId: nextId,
    });
    expect(exportSourcingShortlist(next, chosen, format)).toMatchObject({
      status: "ok",
      rows: 0,
    });
    expect(
      exportSourcingShortlist(
        next,
        [{ ...chosen[0], snapshotId: nextId }],
        format,
      ),
    ).toMatchObject({ status: "ok", rows: 1 });

    // Equal packet digests can be compared under distinct authorized scopes.
    const anotherScope = "different-owner-scope";
    const crossScope = compareSourcingSnapshots(
      { ...before, scopeId: anotherScope },
      { ...after, scopeId: anotherScope },
    );
    expect(crossScope.status).toBe("ok");
    expect(exportSourcingShortlist(crossScope, chosen, format)).toMatchObject({
      status: "ok",
      rows: 0,
    });
    expect(
      exportSourcingShortlist(
        crossScope,
        [{ ...chosen[0], scopeId: anotherScope }],
        format,
      ),
    ).toMatchObject({ status: "ok", rows: 1 });

    const staleButWatched = exportSourcingShortlist(
      delta,
      [
        {
          scopeId,
          dedupeKey: "fictional-missing/quiet-issuer",
          snapshotId: currentId,
          decision: "watch",
        },
      ],
      format,
    );
    expect(staleButWatched).toMatchObject({ status: "ok", rows: 1 });
    if (staleButWatched.status === "ok") {
      expect(JSON.parse(staleButWatched.text).rows[0]).toMatchObject({
        comparisonStatus: "not-reobserved",
        evidenceStatus: "historical-only",
        after: null,
      });
    }
  });

  it("is byte stable for repeated calls and input reordering, without mutating input", () => {
    const { prior, current } = holdoutReports();
    const before = record(prior, priorId);
    const after = record(current, currentId);
    const originals = JSON.stringify([before, after]);
    const first = JSON.stringify(compareSourcingSnapshots(before, after));
    expect(JSON.stringify(compareSourcingSnapshots(before, after))).toBe(first);
    expect(JSON.stringify([before, after])).toBe(originals);
    const reversedBefore = record(
      rank(PRIOR_AS_OF, [...PRIOR_ROWS].reverse()),
      priorId,
    );
    const reversedAfter = record(
      rank(CURRENT_AS_OF, [...CURRENT_ROWS].reverse()),
      currentId,
    );
    expect(
      JSON.stringify(compareSourcingSnapshots(reversedBefore, reversedAfter)),
    ).toBe(first);
  });
});
