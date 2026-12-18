import { describe, expect, it } from "vitest";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing";

const asOf = "2026-12-17T09:00:00Z";
const event: SourcingSignal = {
  companyId: "fictional-kestrel",
  eventId: "review-1",
  kind: "strategic-review",
  eventOn: "2026-12-10",
  publishedOn: "2026-12-11T08:00:00Z",
  availableOn: "2026-12-11T08:15:00Z",
  evidence: {
    sourceId: "synthetic-filing",
    kind: "primary",
    sha256: "a".repeat(64),
    title: "Fictional company event",
    locator: "page 4 / section 2",
    url: null,
  },
};

describe("read-only sourcing signals", () => {
  it("normalizes the issuer and evidence only once; republishing cannot reset priority", () => {
    const copy = {
      ...event,
      companyId: " Fictional-Kestrel ",
      publishedOn: "2026-12-17",
      availableOn: "2026-12-17T01:00:00Z",
      evidence: { ...event.evidence, locator: " Page   4 / Section 2 " },
    };
    const before = rankSourcingSignals(asOf, [event]);
    const after = rankSourcingSignals(asOf, [copy, event, event]);
    expect(after.candidates).toEqual(before.candidates);
    expect(after.candidates[0].trigger).toMatchObject({
      dedupeKey: "fictional-kestrel/review-1",
      ageDays: 7,
      firstAvailableOn: "2026-12-11T08:15:00.000Z",
      evidenceCount: 1,
    });
    expect(after.counts).toMatchObject({
      duplicate: 2,
      reportsCollapsed: 2,
      eligibleEvents: 1,
      eligibleCompanies: 1,
    });

    const old = { ...event, eventOn: "2026-10-01" };
    const stale = rankSourcingSignals(
      asOf,
      [old, { ...copy, eventOn: old.eventOn }],
      { lookbackDays: 30 },
    );
    expect(stale.candidates).toEqual([]);
    expect(stale.counts.stale).toBe(1);
  });

  it("uses analyst availability, not just event or publication time", () => {
    const delayed = {
      ...event,
      eventId: "delayed",
      publishedOn: "2026-12-17T08:15:00Z",
      availableOn: "2026-12-17T09:00:00.001Z",
    };
    const future = {
      ...event,
      eventId: "future",
      eventOn: "2026-12-17T09:00:01Z",
      publishedOn: "2026-12-17T09:00:02Z",
      availableOn: "2026-12-17T09:00:03Z",
    };
    const exact = {
      ...event,
      eventId: "exact-cutoff",
      publishedOn: asOf,
      availableOn: asOf,
    };
    const report = rankSourcingSignals(asOf, [delayed, future, exact]);
    expect(report.counts.future).toBe(2);
    expect(report.candidates[0].trigger.eventId).toBe("exact-cutoff");
  });

  it("keeps conflicting event assertions in review, but not before they are known", () => {
    const laterConflict = {
      ...event,
      kind: "divestiture",
      eventOn: "2026-12-09",
      availableOn: "2026-12-18T00:00:00Z",
      evidence: {
        ...event.evidence,
        sha256: "b".repeat(64),
        title: "Fictional correction",
      },
    };
    expect(
      rankSourcingSignals(asOf, [laterConflict, event]).candidates,
    ).toHaveLength(1);
    const report = rankSourcingSignals("2026-12-18", [laterConflict, event]);
    expect(report.candidates).toEqual([]);
    expect(report.review).toMatchObject([
      {
        dedupeKey: "fictional-kestrel/review-1",
        reason: "conflicting-event-identity",
        eventKinds: ["divestiture", "strategic-review"],
        eventDates: ["2026-12-09T00:00:00.000Z", "2026-12-10T00:00:00.000Z"],
      },
    ]);
    expect(report.review[0].observations).toHaveLength(2);
    expect(rankSourcingSignals("2026-12-18", [event, laterConflict])).toEqual(
      report,
    );
  });

  it("quarantines a stale exact witness re-keyed under a new event ID, not a distinct source location", () => {
    const archived = {
      ...event,
      eventOn: "2026-10-10",
      publishedOn: "2026-10-10",
      availableOn: "2026-10-11",
    };
    const alias = { ...event, eventId: "relabelled-as-new" };
    const distinctLocation = {
      ...event,
      eventId: "different-event",
      evidence: { ...event.evidence, locator: "page 4 / section 8" },
    };
    const futureAlias = {
      ...alias,
      publishedOn: "2026-12-18",
      availableOn: "2026-12-18",
    };
    const options = { lookbackDays: 30 };
    const report = rankSourcingSignals(
      asOf,
      [alias, distinctLocation, archived],
      options,
    );
    expect(report.candidates[0].trigger.eventId).toBe("different-event");
    expect(report.candidates[0].triggerCount).toBe(1);
    expect(report.review).toHaveLength(2);
    for (const item of report.review) {
      expect(item.reason).toBe("conflicting-evidence-alias");
      expect(item.observations.map(({ eventId }) => eventId).sort()).toEqual([
        "relabelled-as-new",
        "review-1",
      ]);
    }
    expect(
      rankSourcingSignals(asOf, [archived, distinctLocation, alias], options),
    ).toEqual(report);
    const omittedFuture = rankSourcingSignals(
      asOf,
      [event, futureAlias],
      options,
    );
    expect(omittedFuture.review).toEqual([]);
    expect(omittedFuture.candidates).toHaveLength(1);
  });

  it("shows exactly which components drive rank, fairly labels secondary-only, and sorts ties", () => {
    const secondary = {
      ...event,
      companyId: "fictional-harbor",
      evidence: { ...event.evidence, kind: "secondary" as const },
    };
    const a = { ...event, companyId: "fictional-a" };
    const z = { ...event, companyId: "fictional-z" };
    const management = {
      ...event,
      companyId: "fictional-cedar",
      kind: "management-transition",
    };
    const result = rankSourcingSignals(asOf, [management, z, secondary, a]);
    expect(
      result.candidates.map(({ companyId }) => companyId).slice(0, 2),
    ).toEqual(["fictional-a", "fictional-z"]);
    const weak = result.candidates.find(
      ({ companyId }) => companyId === secondary.companyId,
    )!;
    expect(weak.confidence).toBe("secondary-source-only");
    expect(weak.whyNow[2]).toMatch(/primary document/);
    for (const candidate of result.candidates)
      expect(candidate.score).toBe(
        Object.values(candidate.trigger.components).reduce((sum, v) => sum + v),
      );
    expect(rankSourcingSignals(asOf, [a, secondary, z, management])).toEqual(
      result,
    );
  });

  it("fails closed on unbound evidence, impossible dates/chronology, and invalid scope", () => {
    const report = rankSourcingSignals(
      asOf,
      [
        { ...event, eventOn: "2026-02-30" },
        { ...event, availableOn: "2026-12-11T08:10:00+05:30" },
        { ...event, availableOn: "2026-12-09" },
        { ...event, evidence: { ...event.evidence, locator: "" } },
        { ...event, evidence: { ...event.evidence, sha256: "not pinned" } },
        {
          ...event,
          evidence: {
            ...event.evidence,
            url: "https://example.invalid/source.pdf",
          },
        },
        null,
        event,
      ],
      { companyIds: ["fictional-other"] },
    );
    expect(report.counts).toMatchObject({ invalid: 7, outOfScope: 1 });
    expect(report.candidates).toEqual([]);
    expect(rankSourcingSignals("2026-12-17T24:00:00Z", [event]).status).toBe(
      "invalid-request",
    );
    expect(rankSourcingSignals(asOf, [], { lookbackDays: 1000 }).status).toBe(
      "invalid-request",
    );
  });

  it("does not assume an intraday availability timestamp for a pinned public record", () => {
    const pinned = {
      ...event,
      evidence: {
        ...event.evidence,
        url: "https://example.invalid/pinned.pdf#page=4",
      },
    };
    const ambiguous = {
      ...pinned,
      eventId: "ambiguous",
      publishedOn: "2026-12-11",
    };
    const report = rankSourcingSignals(asOf, [pinned, ambiguous], {
      mode: "filing",
    });
    expect(report.counts.invalid).toBe(1);
    expect(report.candidates[0].trigger.eventId).toBe(event.eventId);
    expect(report.boundary).not.toContain("Synthetic examples.");
    expect(rankSourcingSignals(asOf, [event]).boundary).toContain(
      "Synthetic examples.",
    );
  });

  it("does not accumulate score for every report or every trigger", () => {
    const child: SourcingSignal = {
      ...event,
      eventId: "refinance-2",
      kind: "refinancing",
      evidence: {
        ...event.evidence,
        sha256: "c".repeat(64),
        locator: "page 8",
      },
    };
    const independentWitness = {
      ...event,
      evidence: {
        ...event.evidence,
        sha256: "b".repeat(64),
        sourceId: "synthetic-followup",
      },
    };
    const single = rankSourcingSignals(asOf, [event]).candidates[0];
    const crowded = rankSourcingSignals(asOf, [
      child,
      independentWitness,
      event,
    ]).candidates[0];
    expect(crowded.score).toBe(single.score);
    expect(crowded.triggerCount).toBe(2);
    expect(crowded.trigger.evidenceCount).toBe(2);
  });
});
