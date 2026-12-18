import { describe, expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing";
import {
  compareSourcingSnapshots,
  type SourcingSnapshot,
} from "../pipeline/sourcing/compare-snapshots";

const priorAsOf = "2026-11-27";
const currentAsOf = "2026-12-17";
function event(
  eventId: string,
  change: Partial<SourcingSignal> = {},
): SourcingSignal {
  return {
    companyId: "fixture-issuer",
    eventId,
    eventOn: "2026-11-26",
    publishedOn: "2026-11-26T10:00:00Z",
    availableOn: "2026-11-26T11:00:00Z",
    kind: "strategic-review",
    evidence: {
      sourceId: "fixture-notice",
      sha256: "a".repeat(64),
      title: "Fictional board notice",
      locator: "Heading: non-core operations",
      url: null,
      kind: "primary",
    },
    ...change,
  };
}
function snapshot(
  snapshotId: string,
  asOf: string,
  events: SourcingSignal[],
  options: {
    limit?: number;
    lookbackDays?: number;
    scopeId?: string;
    intakeStatus?: "ok" | "partial";
  } = {},
): SourcingSnapshot {
  return {
    snapshotId,
    scopeId: options.scopeId ?? "fictional-operators",
    intakeStatus: options.intakeStatus ?? "ok",
    report: rankSourcingSignals(asOf, events, {
      lookbackDays: options.lookbackDays ?? 30,
      limit: options.limit,
    }),
  };
}
function evidenceVariant(
  input: SourcingSignal,
  hash: string,
  locator = input.evidence.locator,
) {
  return {
    ...input,
    evidence: { ...input.evidence, sha256: hash.repeat(64), locator },
  };
}

describe("owner-supplied sourcing snapshot comparison", () => {
  it("distinguishes newly observed, material evidence change, and score-only drift", () => {
    const same = event("known");
    const change = evidenceVariant(event("proof-change"), "b");
    const onlyNew = evidenceVariant(event("new-observation"), "c");
    const currentChange = evidenceVariant(change, "d");
    const old = snapshot("prior", priorAsOf, [change, same]);
    const current = snapshot("later", currentAsOf, [
      onlyNew,
      currentChange,
      same,
    ]);
    const diff = compareSourcingSnapshots(old, current);
    expect(diff.status).toBe("ok");
    expect(diff.mode).toBe("synthetic");
    expect(diff.rows.map(({ eventId, status }) => [eventId, status])).toEqual([
      ["proof-change", "changed"],
      ["new-observation", "new"],
      ["known", "unchanged"],
    ]);
    expect(diff.rows[0].materialChanges).toEqual(["evidence-anchor"]);
    expect(diff.rows[0].evidenceDelta).toMatchObject({
      priorOnly: [{ sha256: "b".repeat(64) }],
      currentOnly: [{ sha256: "d".repeat(64) }],
    });
    expect(diff.rows[2].materialChanges).toEqual([]);
    expect(diff.rows[2].priorityDrift!.scoreAfter).toBeLessThan(
      diff.rows[2].priorityDrift!.scoreBefore,
    );
    expect(
      compareSourcingSnapshots(
        snapshot("prior", priorAsOf, [same, change]),
        snapshot("later", currentAsOf, [same, currentChange, onlyNew]),
      ),
    ).toEqual(diff);
  });

  it("distinguishes expiry from missing evidence without inferring a withdrawal", () => {
    const aged = evidenceVariant(
      event("aged", {
        eventOn: "2026-11-01",
        publishedOn: "2026-11-02",
        availableOn: "2026-11-02",
      }),
      "b",
    );
    const missing = event("not-supplied");
    const diff = compareSourcingSnapshots(
      snapshot("prior", priorAsOf, [aged, missing]),
      snapshot("later", currentAsOf, []),
    );
    expect(
      diff.rows.map(({ status, reason, after }) => [status, reason, after]),
    ).toEqual([
      ["not-reobserved", "aged-out", null],
      ["not-reobserved", "not-found-in-current-window", null],
    ]);
    expect(diff.boundary).toMatch(/does not mean withdrawn/i);
  });

  it("never calls a row new or missing across a truncated or partial snapshot", () => {
    const onlyPrior = event("prior-event", { companyId: "fixture-a" });
    const onlyCurrent = evidenceVariant(
      event("current-event", { companyId: "fixture-b" }),
      "b",
    );
    const old = snapshot("prior", priorAsOf, [onlyPrior, onlyCurrent], {
      limit: 1,
    });
    const current = snapshot("later", currentAsOf, [onlyCurrent], {
      intakeStatus: "partial",
    });
    const diff = compareSourcingSnapshots(old, current);
    expect(diff.prior?.coverage).toBe("bounded");
    expect(diff.current?.coverage).toBe("partial");
    expect(
      diff.rows.map(({ eventId, status, reason }) => [eventId, status, reason]),
    ).toEqual([
      ["prior-event", "not-visible-in-slice", "current-coverage-limited"],
      ["current-event", "not-visible-in-slice", "prior-coverage-limited"],
    ]);
    expect(
      compareSourcingSnapshots(
        {
          ...old,
          intakeStatus: undefined,
          report: snapshot("prior", priorAsOf, []).report,
        },
        current,
      ).rows[0].reason,
    ).toBe("prior-coverage-limited");
  });

  it("does not infer novelty or absence when the ranker hid a possible prior anchor", () => {
    const known = event("known");
    const many = Array.from({ length: 7 }, (_, i) =>
      evidenceVariant(known, String(i)),
    );
    const prior = snapshot("prior", priorAsOf, many);
    expect(prior.report.candidates[0].trigger.evidence).toHaveLength(6);
    const after = snapshot("later", currentAsOf, [
      { ...many[6], eventId: "new-label" },
    ]);
    const comparison = compareSourcingSnapshots(prior, after);
    expect(comparison.prior?.coverage).toBe("bounded");
    expect(
      comparison.rows.map(({ eventId, status, reason }) => [
        eventId,
        status,
        reason,
      ]),
    ).toEqual([
      ["known", "not-visible-in-slice", "prior-coverage-limited"],
      ["new-label", "not-visible-in-slice", "prior-coverage-limited"],
    ]);
  });

  it("routes an exact pinned witness reused under a different ID to review, not two independent signals", () => {
    const original = event("original");
    const alias = {
      ...original,
      eventId: "alias",
      evidence: {
        ...original.evidence,
        locator: original.evidence.locator.toUpperCase(),
      },
    };
    const distinct = evidenceVariant(
      event("separate"),
      "a",
      "Another heading from the same document",
    );
    const diff = compareSourcingSnapshots(
      snapshot("prior", priorAsOf, [original]),
      snapshot("later", currentAsOf, [distinct, alias]),
    );
    expect(
      diff.rows.map(({ eventId, status, reason }) => [eventId, status, reason]),
    ).toEqual([
      ["alias", "review", "cross-snapshot-evidence-alias"],
      ["original", "review", "cross-snapshot-evidence-alias"],
      ["separate", "new", "first-seen-in-snapshot"],
    ]);
    expect(diff.rows[0].after?.trigger.evidence[0].sha256).toBe(
      original.evidence.sha256,
    );
  });

  it("does not treat a renamed witness held in the prior snapshot as a new event", () => {
    const held = event("held");
    const old = snapshot("prior", priorAsOf, [
      held,
      { ...held, kind: "divestiture" },
    ]);
    const renamed = { ...held, eventId: "renamed" };
    const comparison = compareSourcingSnapshots(
      old,
      snapshot("later", currentAsOf, [renamed]),
    );
    expect(
      comparison.rows.map(({ eventId, status, reason }) => [
        eventId,
        status,
        reason,
      ]),
    ).toEqual([
      ["held", "review", "cross-snapshot-evidence-alias"],
      ["renamed", "review", "cross-snapshot-evidence-alias"],
    ]);
    expect(comparison.rows[0].beforeReview).not.toBeNull();
    expect(comparison.rows[1].after).not.toBeNull();
    expect(
      compareSourcingSnapshots(old, snapshot("later", currentAsOf, [held]))
        .rows[0].reason,
    ).toBe("previously-in-review");
  });

  it("routes a changed occurrence on the same pin to review but makes new-pin material changes visible", () => {
    const before = event("same-key");
    const shifted = { ...before, eventOn: "2026-11-25" };
    const old = snapshot("prior", priorAsOf, [before]);
    expect(
      compareSourcingSnapshots(old, snapshot("later", currentAsOf, [shifted]))
        .rows[0],
    ).toMatchObject({
      status: "review",
      reason: "cross-snapshot-evidence-conflict",
      materialChanges: ["event-date"],
    });
    expect(
      compareSourcingSnapshots(
        old,
        snapshot("later", currentAsOf, [evidenceVariant(shifted, "b")]),
      ).rows[0],
    ).toMatchObject({
      status: "changed",
      reason: "material-change",
      materialChanges: ["event-date", "evidence-anchor"],
    });
  });

  it("carries existing report conflicts as review and describes a prior-only review separately", () => {
    const one = event("under-review");
    const conflicting = { ...one, kind: "divestiture" as const };
    const earlier = snapshot("prior", priorAsOf, [one]);
    const later = snapshot("later", currentAsOf, [one, conflicting]);
    expect(compareSourcingSnapshots(earlier, later).rows[0]).toMatchObject({
      status: "review",
      reason: "current-review",
      after: null,
      afterReview: { reason: "conflicting-event-identity" },
    });
    expect(
      compareSourcingSnapshots(
        snapshot("prior", priorAsOf, [one, conflicting]),
        snapshot("later", currentAsOf, [one]),
      ).rows[0],
    ).toMatchObject({
      status: "changed",
      reason: "previously-in-review",
      materialChanges: ["review-status"],
    });
  });

  it("admits a witness only after its exact UTC availability and rejects inconsistent comparisons", () => {
    const visible = event("visible-after-cutoff", {
      availableOn: "2026-12-17T09:00:00.001Z",
    });
    const p = snapshot("prior", "2026-12-17T09:00:00.000Z", [visible]);
    const n = snapshot("later", "2026-12-17T09:00:00.001Z", [visible]);
    expect(compareSourcingSnapshots(p, n).rows[0].status).toBe("new");
    expect(compareSourcingSnapshots(n, p).issue).toBe("cutoff-not-increasing");
    expect(compareSourcingSnapshots(p, { ...n, scopeId: "other" }).issue).toBe(
      "different-scope",
    );
    expect(
      compareSourcingSnapshots(p, { ...n, snapshotId: p.snapshotId }).issue,
    ).toBe("duplicate-snapshot-id");
    expect(
      compareSourcingSnapshots(p, {
        ...n,
        report: { ...n.report, lookbackDays: 15 },
      }).issue,
    ).toBe("different-lookback");
    const filing = snapshot("filing", currentAsOf, []);
    filing.report.mode = "filing";
    expect(compareSourcingSnapshots(p, filing).issue).toBe("different-mode");
    // A report unable to preserve its own cutoff is not a valid input snapshot.
    expect(
      compareSourcingSnapshots(p, {
        ...n,
        report: { ...n.report, asOf: "2026-12-17T09:00:00.000Z" },
      }).issue,
    ).toBe("invalid-snapshot");
  });
});
