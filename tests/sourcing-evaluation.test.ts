import { describe, expect, it } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing";
import { runSyntheticScorecard } from "./fixtures/sourcing-scorecard";
import {
  AS_OF,
  LOOKBACK_DAYS,
  NEXT_AS_OF,
  expected,
  futureRelevant,
  signal,
  universe,
} from "./fixtures/sourcing-universe";

const options = { mode: "synthetic", lookbackDays: LOOKBACK_DAYS } as const;
const run = (rows = universe, asOf = AS_OF) =>
  rankSourcingSignals(asOf, rows, options);
const queue = (report = run()) =>
  report.candidates
    .filter((item) => item.confidence === "primary-source")
    .map((item) => [item.companyId, item.trigger.eventId]);
const expectedQueue = expected.map((item) => [item.companyId, item.eventId]);

describe("independent synthetic sourcing holdout", () => {
  it("surfaces only the hand-labeled primary-evidenced opportunities visible at the cutoff", () => {
    const report = run();
    expect(report.status).toBe("ok");
    expect(report.mode).toBe("synthetic");
    expect(report.boundary).toMatch(/not .* investment recommendation/i);
    expect(queue(report)).toHaveLength(expectedQueue.length);
    expect(queue(report)).toEqual(expect.arrayContaining(expectedQueue));
    expect(report.counts.invalid).toBeGreaterThanOrEqual(4);
    expect(report.counts.future).toBe(3);
    expect(report.counts.stale).toBe(1);
  });

  it("recovers a deliberately withheld positive only after its first available date", () => {
    expect(queue()).not.toContainEqual([
      futureRelevant.companyId,
      futureRelevant.eventId,
    ]);
    expect(queue(run(universe, NEXT_AS_OF))).toContainEqual([
      futureRelevant.companyId,
      futureRelevant.eventId,
    ]);
    expect(queue(run(universe, "2026-12-17T23:59:59.999Z"))).not.toContainEqual(
      [futureRelevant.companyId, futureRelevant.eventId],
    );
  });

  it("does not let a future conflict affect a historical shortlist or review queue", () => {
    const current = run();
    const pruned = run(universe.filter((item) => item.availableOn <= AS_OF));
    expect(current.candidates).toEqual(pruned.candidates);
    expect(current.review).toEqual(pruned.review);
    expect(queue(current)).toContainEqual([
      "fixture-z-north",
      "control-filing",
    ]);
    const later = run(universe, NEXT_AS_OF);
    expect(queue(later)).not.toContainEqual([
      "fixture-z-north",
      "control-filing",
    ]);
    expect(later.review).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          companyId: "fixture-z-north",
          reason: "conflicting-event-identity",
          eventKinds: ["divestiture", "ownership-change"],
        }),
      ]),
    );
  });

  it("preserves earliest awareness and score when a witness is duplicated or repeated later", () => {
    const full = run();
    const edge = full.candidates.find(
      (item) => item.companyId === "fixture-z-edge",
    )!;
    const uniqueRows = universe.filter(
      (item, index) => index !== 1 && index !== 2,
    );
    expect(
      run(uniqueRows).candidates.find(
        (item) => item.companyId === edge.companyId,
      ),
    ).toEqual(edge);
    expect(edge.trigger.firstAvailableOn).toBe("2026-12-12T00:00:00.000Z");
    expect(edge.trigger.evidenceCount).toBe(2);
    expect(
      edge.trigger.evidence.filter((item) => item.kind === "primary"),
    ).toHaveLength(1);
    expect(full.counts.duplicate).toBeGreaterThanOrEqual(2);
    expect(
      full.candidates.some((item) => item.companyId === "fixture-a-archived"),
    ).toBe(false);
  });

  it("quarantines a copied historical event re-dated on a fresh witness, not just true type disputes", () => {
    const copied = signal(
      "fixture-a-archived",
      "old-plan",
      "strategic-review",
      "2026-12-17",
      "2026-12-17",
      "2026-12-17",
      "archived-redated",
    );
    const report = run([...universe, copied]);
    expect(
      report.candidates.some((item) => item.companyId === copied.companyId),
    ).toBe(false);
    expect(report.review).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          companyId: copied.companyId,
          eventDates: ["2026-09-12T00:00:00.000Z", "2026-12-17T00:00:00.000Z"],
        }),
      ]),
    );
  });

  it("does not let an exact archived witness rank under a fresh event alias", () => {
    const archived = universe.find(
      (item) => item.companyId === "fixture-a-archived",
    )!;
    const alias = {
      ...archived,
      eventId: "new-alias",
      eventOn: AS_OF,
      publishedOn: AS_OF,
      availableOn: AS_OF,
    };
    const genuinelySeparateNotice = {
      ...alias,
      eventId: "distinct-locator",
      evidence: {
        ...alias.evidence,
        locator: "fixture appendix page 3, other event",
      },
    };
    const report = run([...universe, alias, genuinelySeparateNotice]);
    const candidate = report.candidates.find(
      (item) => item.companyId === archived.companyId,
    )!;
    expect(candidate.triggers.map((item) => item.eventId)).toEqual([
      "distinct-locator",
    ]);
    expect(
      report.review
        .filter((item) => item.companyId === archived.companyId)
        .every((item) => item.reason === "conflicting-evidence-alias"),
    ).toBe(true);
    expect(
      report.review
        .filter((item) => item.companyId === archived.companyId)
        .map((item) => item.eventId)
        .sort(),
    ).toEqual(["new-alias", "old-plan"]);
  });

  it("withholds a future same-witness alias conflict until that exact receipt is available", () => {
    const earliest = universe[0];
    const lateAlias = {
      ...earliest,
      eventId: "late-alias",
      publishedOn: NEXT_AS_OF,
      availableOn: NEXT_AS_OF,
    };
    const past = run([...universe, lateAlias]);
    expect(past.candidates).toEqual(run().candidates);
    expect(past.review).toEqual(run().review);
    const later = run([...universe, lateAlias], NEXT_AS_OF);
    expect(
      later.candidates.some((item) => item.companyId === earliest.companyId),
    ).toBe(false);
    expect(
      later.review
        .filter((item) => item.companyId === earliest.companyId)
        .map((item) => item.eventId)
        .sort(),
    ).toEqual(["asset-separation", "late-alias"]);
  });

  it("keeps rumour separate, ties reasons to each ranked event, and gives no source a live synthetic URL", () => {
    const report = run();
    const rumour = report.candidates.find(
      (item) => item.companyId === "fixture-g-rumour",
    )!;
    expect(rumour.confidence).toBe("secondary-source-only");
    expect(rumour.whyNow.join(" ")).toMatch(/find the primary document/i);
    for (const candidate of report.candidates) {
      const { trigger } = candidate;
      expect(candidate.score).toBe(
        trigger.components.trigger +
          trigger.components.recency +
          trigger.components.evidence,
      );
      expect(candidate.whyNow.join(" ")).toContain(
        trigger.eventOn.slice(0, 10),
      );
      expect(candidate.whyNow.join(" ")).toContain(trigger.firstAvailableOn);
      expect(
        trigger.evidence.every(
          (item) => item.url === null && item.availableOn <= report.asOf!,
        ),
      ).toBe(true);
    }
  });

  it("keeps result and reason order deterministic even if input order changes", () => {
    const original = run();
    const reversed = run([...universe].reverse());
    expect(reversed).toEqual(original);
  });

  it("applies the analyst's explicit universe, rather than silently ranking off-scope issuers", () => {
    const report = rankSourcingSignals(AS_OF, universe, {
      ...options,
      companyIds: ["fixture-z-eddy", "fixture-z-gasket"],
    });
    expect(queue(report)).toEqual([["fixture-z-eddy", "board-mandate"]]);
    expect(report.counts.outOfScope).toBeGreaterThan(0);
    expect(report.counts.future).toBe(1);
  });

  it("compares rank quality and simulated triage to a time-aware, issuer-deduplicated recency baseline", () => {
    const score = runSyntheticScorecard();
    expect(score.shortlist.evidence.hits).toBe(expected.length);
    expect(score.shortlist.evidence.wrongEntries).toBe(0);
    expect(score.shortlist.evidence.unfilledSlots).toBe(1);
    expect(score.shortlist.evidence.precisionAtK).toBeGreaterThan(
      score.shortlist.recency.precisionAtK,
    );
    expect(score.shortlist.evidence.eligibleRecall).toBeGreaterThan(
      score.shortlist.recency.eligibleRecall,
    );
    expect(score.simulatedTriage.evidence.relevantSeen).toBe(expected.length);
    expect(score.simulatedTriage.evidence.prematureReviews).toBe(0);
    expect(score.simulatedTriage.evidence.wrongReviews).toBeLessThan(
      score.simulatedTriage.recency.wrongReviews,
    );
    expect(
      score.simulatedTriage.evidence.medianDetectedDelayDays,
    ).toBeGreaterThanOrEqual(0);
  });
});
