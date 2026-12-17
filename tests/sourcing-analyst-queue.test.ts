import { describe, expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing.ts";
import {
  planSourcingAnalystQueue,
  type DatedSourcingWatch,
  type SourcingAnalystPlanInput,
} from "../pipeline/sourcing/analyst-queue.ts";
import {
  compareSourcingSnapshots,
  type SourcingSnapshot,
} from "../pipeline/sourcing/compare-snapshots.ts";

const scopeId = "fictional-analyst";
const priorCutoff = "2026-11-03T12:00:00.000Z";
const currentCutoff = "2026-11-15T12:00:00.000Z";
const oneMsLater = "2026-11-15T12:00:00.001Z";

function signal(
  companyId: string,
  changes: Partial<SourcingSignal> = {},
): SourcingSignal {
  return {
    companyId,
    eventId: "event-a",
    kind: "strategic-review",
    eventOn: "2026-10-30",
    publishedOn: "2026-10-31",
    availableOn: "2026-11-01",
    evidence: {
      sourceId: "bulletin",
      kind: "primary",
      title: "Fictional bulletin",
      locator: "table 1, row 2",
      sha256: "a".repeat(64),
      url: null,
    },
    ...changes,
  };
}

function side(
  name: "prior" | "current",
  events: readonly SourcingSignal[],
  extra: { limit?: number; intakeStatus?: "ok" | "partial" } = {},
): SourcingSnapshot {
  return {
    scopeId,
    snapshotId: "fixture-" + name,
    intakeStatus: extra.intakeStatus ?? "ok",
    report: rankSourcingSignals(
      name === "prior" ? priorCutoff : currentCutoff,
      events,
      { mode: "synthetic", lookbackDays: 30, limit: extra.limit },
    ),
  };
}

function watch(
  event: SourcingSignal,
  changes: Partial<DatedSourcingWatch> = {},
): DatedSourcingWatch {
  const { sourceId, sha256, locator } = event.evidence;
  return {
    scopeId,
    snapshotId: "fixture-prior",
    dedupeKey: event.companyId + "/" + event.eventId,
    decision: "watch",
    authorizedOn: "2026-11-04T12:00:00.000Z",
    dueOn: currentCutoff,
    anchor: { sourceId, sha256, locator },
    ...changes,
  };
}

function plan(input: SourcingAnalystPlanInput) {
  const result = planSourcingAnalystQueue(input);
  if (result.status !== "ok") throw new Error(result.issue);
  return result;
}

describe("optional analyst queues", () => {
  it("leaves canonical ranks, clocks and confidence unchanged with no options", () => {
    const current = side("current", [
      signal("fictional-a"),
      signal("fictional-b", { kind: "management-transition" }),
      signal("fictional-c", { kind: "refinancing" }),
      signal("fictional-d", { kind: "divestiture" }),
      signal("fictional-e", { kind: "ownership-change" }),
      signal("fictional-f", { kind: "refinancing" }),
      signal("fictional-unavailable", {
        availableOn: oneMsLater,
      }),
    ]);
    const originalReport = JSON.stringify(current.report);
    const result = plan({ current });
    expect(result.discovery).toMatchObject({
      diversified: false,
      maxPerSector: null,
      budget: 5,
      visibleCandidates: 6,
      eligibleCompanies: 6,
      displaced: [],
    });
    expect(result.discovery.selected).toEqual(
      current.report.candidates.slice(0, 5).map((entry, i) => ({
        companyId: entry.companyId,
        dedupeKey: entry.trigger.dedupeKey,
        originalRank: i + 1,
        score: entry.score,
        confidence: entry.confidence,
        eventOn: entry.trigger.eventOn,
        firstAvailableOn: entry.trigger.firstAvailableOn,
        sectorId: null,
      })),
    );
    expect(JSON.stringify(current.report)).toBe(originalReport);
    expect(result.boundary).toMatch(/^Synthetic examples\./);
    expect(result.followUp).toMatchObject({
      selected: [],
      held: [],
      overlapCompanyIds: [],
    });
  });

  it("caps each declared sector and the unknown bucket without inventing assignments", () => {
    const items = ["a", "b", "c", "d", "e", "f"].map((id) =>
      signal("fictional-" + id),
    );
    const current = side("current", items);
    const comparison = compareSourcingSnapshots(side("prior", items), current);
    const result = plan({
      current,
      comparison,
      discoveryBudget: 4,
      diversification: {
        maxPerSector: 1,
        assignments: [
          { companyId: "fictional-a", sectorId: "software" },
          { companyId: "fictional-b", sectorId: "software" },
          { companyId: "fictional-e", sectorId: "equipment" },
        ],
      },
    });
    expect(
      result.discovery.selected.map(({ companyId, originalRank, sectorId }) => [
        companyId,
        originalRank,
        sectorId,
      ]),
    ).toEqual([
      ["fictional-a", 1, "software"],
      ["fictional-c", 3, null],
      ["fictional-e", 5, "equipment"],
    ]);
    expect(result.discovery.displaced).toEqual([
      {
        companyId: "fictional-b",
        dedupeKey: "fictional-b/event-a",
        originalRank: 2,
        sectorId: "software",
        reason: "sector-cap",
      },
      {
        companyId: "fictional-d",
        dedupeKey: "fictional-d/event-a",
        originalRank: 4,
        sectorId: null,
        reason: "sector-cap",
      },
    ]);
    expect(result.discovery.selected[2].score).toBe(
      current.report.candidates[4].score,
    );
  });

  it("keeps exactly due historical separate from fresh discovery", () => {
    const aged = signal("fictional-old", {
      eventOn: "2026-10-09",
      publishedOn: "2026-10-10",
      availableOn: "2026-10-11",
    });
    const live = signal("fictional-now");
    const prior = side("prior", [aged, live]);
    const current = side("current", [live, aged]);
    const comparison = compareSourcingSnapshots(prior, current);
    const opts = { current, comparison, discoveryBudget: 1, followUpBudget: 1 };
    const result = plan({
      ...opts,
      watches: [
        watch(live),
        watch(aged, { dueOn: "2026-11-14T12:00:00.000Z" }),
      ],
    });
    expect(result.discovery.selected.map((x) => x.companyId)).toEqual([
      "fictional-now",
    ]);
    expect(result.followUp.selected).toMatchObject([
      {
        companyId: "fictional-old",
        evidenceStatus: "historical-only",
        notReobservedReason: "aged-out",
      },
    ]);
    expect(result.followUp.deferred).toMatchObject([
      {
        companyId: "fictional-now",
        evidenceStatus: "current-snapshot",
        dueOn: currentCutoff,
      },
    ]);
    expect(result.followUp.overlapCompanyIds).toEqual([]);
    const withBoth = plan({
      ...opts,
      followUpBudget: 2,
      watches: [watch(live), watch(aged)],
    });
    expect(withBoth.followUp.selected.map((row) => row.companyId)).toEqual([
      "fictional-now",
      "fictional-old",
    ]);
    expect(withBoth.followUp.overlapCompanyIds).toEqual(["fictional-now"]);
    expect(JSON.stringify(withBoth)).not.toContain(live.evidence.locator);
    expect(JSON.stringify(withBoth)).not.toMatch(/withdrawn|for sale/i);
  });

  it("validates authorizations, not just their chronological due date", () => {
    const item = signal("fictional-a");
    const prior = side("prior", [item]);
    const current = side("current", [item]);
    const comparison = compareSourcingSnapshots(prior, current);
    const authorized = watch(item);
    const futureWatch = watch(item, {
      authorizedOn: oneMsLater,
      dueOn: oneMsLater,
    });
    const result = plan({
      current,
      comparison,
      watches: [futureWatch, authorized, authorized],
    });
    expect(result.followUp).toMatchObject({
      selected: [{ dedupeKey: authorized.dedupeKey }],
      futureAuthorizationCount: 1,
      held: [],
    });
    const notYet = plan({
      current,
      comparison,
      watches: [watch(item, { dueOn: oneMsLater })],
    });
    expect(notYet.followUp).toMatchObject({
      selected: [],
      nextDueOn: oneMsLater,
      upcomingCount: 1,
    });
    const beforePrior = plan({
      current,
      comparison,
      watches: [watch(item, { authorizedOn: "2026-11-03T11:59:59.999Z" })],
    });
    expect(beforePrior.followUp.held).toEqual([
      { dedupeKey: authorized.dedupeKey, reason: "authorization-too-early" },
    ]);
    const conflicting = plan({
      current,
      comparison,
      watches: [
        watch(item),
        watch(item, { dueOn: "2026-11-14T12:00:00.000Z" }),
      ],
    });
    expect(conflicting.followUp).toMatchObject({
      selected: [],
      held: [{ dedupeKey: authorized.dedupeKey, reason: "ambiguous-watch" }],
    });
  });

  it("binds the watch to an exact comparison, selected snapshot and locatable witness", () => {
    const item = signal("fictional-a");
    const prior = side("prior", [item]);
    const current = side("current", [item]);
    const comparison = compareSourcingSnapshots(prior, current);
    const authorized = watch(item);
    const row = (options: Partial<DatedSourcingWatch>) =>
      plan({
        current,
        comparison,
        watches: [watch(item, options)],
      }).followUp;
    expect(
      row({ anchor: { ...authorized.anchor, locator: "table 1, row 3" } }).held,
    ).toMatchObject([{ reason: "anchor-unavailable" }]);
    expect(row({ scopeId: "not-this-scope" }).held).toEqual([
      { dedupeKey: null, reason: "outside-scope" },
    ]);
    expect(row({ snapshotId: "not-this-snapshot" }).held).toMatchObject([
      { reason: "snapshot-mismatch" },
    ]);
    expect(
      row({ snapshotId: current.snapshotId, authorizedOn: currentCutoff })
        .selected,
    ).toMatchObject([{ boundSnapshotId: current.snapshotId }]);
    expect(
      plan({
        current: { ...current, snapshotId: "othersnapshot" },
        comparison,
        watches: [authorized],
      }).followUp.held,
    ).toMatchObject([{ reason: "comparison-unavailable" }]);
    expect(plan({ current, watches: [authorized] }).followUp.selected).toEqual(
      [],
    );
  });

  it("does not interpret incomplete visibility, review, or the reuse of an anchor as an active lead", () => {
    const known = signal("fictional-known");
    const other = signal("fictional-ahead");
    const prior = side("prior", [known]);
    for (const [label, current] of [
      ["partial", side("current", [], { intakeStatus: "partial" })],
      ["clipped", side("current", [known, other], { limit: 1 })],
      ["review", side("current", [known, { ...known, kind: "divestiture" }])],
      ["aliased", side("current", [{ ...known, eventId: "new-alias" }])],
      [
        "anchor replaced",
        side("current", [
          { ...known, evidence: { ...known.evidence, sha256: "b".repeat(64) } },
        ]),
      ],
    ] as const) {
      const result = plan({
        current,
        comparison: compareSourcingSnapshots(prior, current),
        watches: [watch(known)],
      });
      expect(result.followUp.selected, label).toEqual([]);
      expect(result.followUp.deferred, label).toEqual([]);
      expect(result.followUp.held, label).toMatchObject([
        { reason: "current-evidence-held" },
      ]);
    }
  });

  it("records absence only as not reobserved for an exact known prior watch", () => {
    const known = signal("fictional-known");
    const prior = side("prior", [known]);
    const current = side("current", []);
    const result = plan({
      current,
      comparison: compareSourcingSnapshots(prior, current),
      watches: [watch(known)],
    });
    expect(result.followUp.selected).toMatchObject([
      {
        evidenceStatus: "historical-only",
        notReobservedReason: "not-found-in-current-window",
      },
    ]);
    expect(result.discovery.selected).toEqual([]);
  });

  it("enforces caps without forced filler or disclosure of invalid watch data", () => {
    const item = signal("fictional-a");
    const current = side("current", [item]);
    expect(planSourcingAnalystQueue({ current, discoveryBudget: 6 })).toEqual({
      status: "invalid-request",
      issue: "invalid-options",
    });
    expect(
      planSourcingAnalystQueue({
        current,
        diversification: {
          maxPerSector: 1,
          assignments: [
            { companyId: item.companyId, sectorId: "sector-a" },
            { companyId: item.companyId, sectorId: "sector-b" },
          ],
        },
      }),
    ).toMatchObject({ status: "invalid-request", issue: "invalid-options" });
    expect(
      planSourcingAnalystQueue({
        current,
        watches: Array(201).fill(watch(item)),
      }),
    ).toMatchObject({ status: "invalid-request", issue: "invalid-options" });
    const privacy = plan({
      current,
      discoveryBudget: 0,
      followUpBudget: 0,
      watches: [
        watch(item, {
          dueOn: "2026-11-15",
          dedupeKey: "nonpublic-email@example.invalid",
        }),
      ],
    });
    expect(privacy.discovery.selected).toEqual([]);
    expect(privacy.followUp.held).toEqual([
      { reason: "invalid-watch", dedupeKey: null },
    ]);
    expect(JSON.stringify(privacy)).not.toContain("nonpublic-email");
  });

  it("names only trusted comparison rows in held watch diagnostics", () => {
    const item = signal("fictional-a");
    const current = side("current", [item]);
    const comparison = compareSourcingSnapshots(side("prior", [item]), current);
    const unbound = watch(item, { dedupeKey: "fictional-unbound/nonexistent" });
    const opts = { current, comparison };
    const selected = plan({ ...opts, watches: [unbound] });
    expect(selected.followUp.held).toEqual([
      { dedupeKey: null, reason: "current-evidence-held" },
    ]);
    const ambiguity = plan({
      ...opts,
      watches: [unbound, { ...unbound, dueOn: "2026-11-14T12:00:00.000Z" }],
    });
    expect(ambiguity.followUp.held).toEqual([
      { dedupeKey: null, reason: "ambiguous-watch" },
    ]);
    expect(JSON.stringify([selected, ambiguity])).not.toContain(
      unbound.dedupeKey,
    );
    expect(plan({ current, watches: [watch(item)] }).followUp.held).toEqual([
      { dedupeKey: null, reason: "comparison-unavailable" },
    ]);
    expect(
      plan({
        ...opts,
        watches: [
          watch(item, {
            anchor: { ...watch(item).anchor, sha256: "b".repeat(64) },
          }),
        ],
      }).followUp.held,
    ).toEqual([
      { dedupeKey: "fictional-a/event-a", reason: "anchor-unavailable" },
    ]);
  });

  it("holds a comparator-review alias only in optional discovery and does not substitute an issuer trigger", () => {
    const old = signal("fictional-alpha", {
      eventId: "archived-id",
      eventOn: "2026-10-09",
      publishedOn: "2026-10-10",
      availableOn: "2026-10-11",
    });
    const renamed = { ...signal(old.companyId), eventId: "renamed-id" };
    const substitute = {
      ...signal(old.companyId, {
        kind: "management-transition",
        eventId: "different-event",
      }),
      evidence: { ...old.evidence, locator: "table 2, row 2" },
    };
    const safe = signal("fictional-beta", { kind: "refinancing" });
    const prior = side("prior", [old, safe]);
    const current = side("current", [renamed, substitute, safe]);
    const comparison = compareSourcingSnapshots(prior, current);
    expect(
      comparison.rows.find((row) => row.id === "fictional-alpha/renamed-id"),
    ).toMatchObject({
      status: "review",
      reason: "cross-snapshot-evidence-alias",
    });
    const baseline = plan({ current });
    const legacy = plan({ current, comparison });
    expect(JSON.stringify(legacy)).toEqual(JSON.stringify(baseline));
    expect(legacy.discovery.selected[0]).toMatchObject({
      dedupeKey: "fictional-alpha/renamed-id",
      originalRank: 1,
    });
    const optional = plan({
      current,
      comparison,
      discoveryBudget: 5,
      diversification: { maxPerSector: 1, assignments: [] },
    });
    expect(optional.discovery.selected.map((entry) => entry.dedupeKey)).toEqual(
      ["fictional-beta/event-a"],
    );
    expect(optional.discovery.selected[0]).toMatchObject({ originalRank: 2 });
    expect(optional.discovery.comparisonGate).toEqual({
      status: "matched",
      held: [
        {
          companyId: "fictional-alpha",
          dedupeKey: "fictional-alpha/renamed-id",
          originalRank: 1,
          reason: "review",
        },
      ],
    });
    expect(optional.discovery.displaced).toEqual([]);
  });

  it("does not use unmatched comparisons, limited prior visibility or unsupported anchors to fill optional slots", () => {
    const item = signal("fictional-a");
    const current = side("current", [item]);
    const diversification = { maxPerSector: 2, assignments: [] };
    const limited = compareSourcingSnapshots(
      side("prior", [], { intakeStatus: "partial" }),
      current,
    );
    expect(limited.rows[0]?.status).toBe("not-visible-in-slice");
    const regular = compareSourcingSnapshots(side("prior", [item]), current);
    for (const comparison of [
      undefined,
      { ...regular, scopeId: "different-scope" },
      {
        ...regular,
        current: regular.current && { ...regular.current, snapshotId: "other" },
      },
    ]) {
      expect(
        plan({ current, comparison, diversification }).discovery,
      ).toMatchObject({
        selected: [],
        comparisonGate: { status: "unavailable", held: [] },
      });
    }
    expect(
      plan({ current, comparison: limited, diversification }).discovery,
    ).toMatchObject({
      selected: [],
      comparisonGate: {
        status: "matched",
        held: [{ reason: "not-visible-in-slice" }],
      },
    });
    expect(
      plan({ current, comparison: { ...regular, rows: [] }, diversification })
        .discovery,
    ).toMatchObject({
      selected: [],
      comparisonGate: {
        status: "matched",
        held: [{ reason: "not-in-comparison" }],
      },
    });
    // A different report reusing the same metadata isn't the original anchor.
    const other = side("current", [
      { ...item, evidence: { ...item.evidence, sha256: "e".repeat(64) } },
    ]);
    expect(
      plan({ current: other, comparison: regular, diversification }).discovery,
    ).toMatchObject({
      selected: [],
      comparisonGate: {
        status: "matched",
        held: [{ reason: "not-in-comparison" }],
      },
    });
  });

  it("is byte-for-byte stable across finite watch and assignment list reorderings", () => {
    const a = signal("fictional-a");
    const b = signal("fictional-b");
    const prior = side("prior", [a, b]);
    const current = side("current", [b, a]);
    const comparison = compareSourcingSnapshots(prior, current);
    const assignments = [
      { companyId: "fictional-a", sectorId: "services" },
      { companyId: "fictional-b", sectorId: "hardware" },
    ];
    const watches = [watch(a), watch(b), watch(a)];
    const first = plan({
      current,
      comparison,
      watches,
      diversification: { maxPerSector: 1, assignments },
    });
    const reordered = plan({
      current,
      comparison,
      watches: [...watches].reverse(),
      diversification: {
        maxPerSector: 1,
        assignments: [...assignments].reverse(),
      },
    });
    expect(JSON.stringify(first)).toBe(JSON.stringify(reordered));
  });
});
