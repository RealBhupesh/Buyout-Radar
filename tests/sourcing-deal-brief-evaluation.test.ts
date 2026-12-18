import { describe, expect, it } from "vitest";
import {
  buildOfflineDealBrief,
  sha256DealBriefInput,
} from "../pipeline/sourcing/deal-brief.ts";
import {
  CURRENT_AS_OF,
  LATE_AVAILABILITY,
  MARKET_HOST,
  PRIOR_AS_OF,
  SHA,
  SCOPE_ID,
  TEXT_NOT_FOR_BRIEF,
  WRONG_SCOPE,
  aged,
  aliasRenamed,
  boundedHoldout,
  changedBefore,
  conflict,
  foreign,
  hearsay,
  holdout,
  key,
  missing,
  notPresentKey,
  pass,
  revisedPrimary,
  revisedSecondary,
  separatelyNew,
  stale,
} from "./fixtures/sourcing-deal-brief-holdout.ts";

type Input = Parameters<typeof buildOfflineDealBrief>[0];
type Outcome = Awaited<ReturnType<typeof buildOfflineDealBrief>>;
type Brief = Extract<Outcome, { status: "ready" }>;

function ready(result: Outcome): Brief {
  expect(result.status).toBe("ready");
  if (result.status !== "ready") throw new Error(JSON.stringify(result));
  return result;
}
const input = (
  data: Pick<
    ReturnType<typeof holdout>,
    "shortlistJson" | "expectedShortlistSha256" | "snapshotId"
  >,
  dedupeKey: string,
  overrides: Partial<Input> = {},
): Input => ({
  shortlistJson: data.shortlistJson,
  expectedShortlistSha256: data.expectedShortlistSha256,
  scopeId: SCOPE_ID,
  currentSnapshotId: data.snapshotId,
  dedupeKey,
  ...overrides,
});

describe("independent exact-event source-backed deal brief", () => {
  it("gives each watched event an isolated brief even when a single issuer has two watched candidates", async () => {
    const data = holdout();
    const revised = ready(
      await buildOfflineDealBrief(input(data, key(revisedPrimary))),
    );
    const newEvent = ready(
      await buildOfflineDealBrief(input(data, key(separatelyNew))),
    );
    const revisedText = JSON.stringify(revised);
    const newText = JSON.stringify(newEvent);
    expect(revisedText).toContain(key(revisedPrimary));
    expect(revisedText).not.toContain(separatelyNew.sourceId);
    expect(revisedText).not.toContain(separatelyNew.eventId);
    expect(newText).toContain(key(separatelyNew));
    expect(newText).not.toContain(revisedPrimary.sourceId);
    expect(newText).not.toContain(changedBefore.sourceId);
    expect(newText).not.toContain(revisedPrimary.eventId);
    expect(newText).toContain(LATE_AVAILABILITY);
  });

  it("preserves known cited source ID, hash, locator, publication and availability without leaking raw notes or URLs", async () => {
    const data = holdout("filing");
    const result = ready(
      await buildOfflineDealBrief(input(data, key(revisedPrimary))),
    );
    expect(result.brief.references).toEqual(
      [revisedPrimary, revisedSecondary].map((expected) => ({
        sourceId: expected.sourceId,
        sha256: SHA(expected.excerpt),
        kind: expected.primary ? "primary" : "secondary",
        locator: expected.filingLocator,
        publishedOn: expected.publishedOn,
        availableOn: expected.availableOn,
      })),
    );
    expect(result.brief.observation).toMatchObject({
      kind: "strategic-review",
      eventOn: revisedPrimary.eventOn,
      firstAvailableOn: revisedPrimary.availableOn,
      sourceBasis: "primary-source",
      sourceCount: 2,
    });
    expect(result.brief.comparison).toMatchObject({
      status: "changed",
      reason: "material-change",
    });
    expect(result.brief.prior.asOf).toBe(PRIOR_AS_OF);
    expect(result.brief.current.asOf).toBe(CURRENT_AS_OF);
    expect(result.brief.differences.length).toBeGreaterThan(0);
    expect(result.brief.triage.rank).toBeGreaterThan(0);
    expect(result.brief.triage.score).toBeGreaterThan(0);
    const artifacts = JSON.stringify(result);
    for (const expected of [revisedPrimary, revisedSecondary]) {
      for (const value of [
        expected.sourceId,
        SHA(expected.excerpt),
        expected.filingLocator,
        expected.publishedOn,
        expected.availableOn,
      ]) {
        expect(artifacts).toContain(value);
      }
    }
    expect(artifacts).not.toContain(TEXT_NOT_FOR_BRIEF);
    expect(artifacts).not.toContain("1777 fictional units");
    expect(artifacts).not.toContain(MARKET_HOST);
    expect(artifacts).not.toContain("https://");
    expect(artifacts).toContain(PRIOR_AS_OF);
    expect(artifacts).toContain(CURRENT_AS_OF);
    expect(artifacts.toLowerCase()).not.toContain("sale confirmed");
  });

  it("never silently rescues a held, passed, prior-snapshot or wrong-scope selection", async () => {
    const data = holdout();
    const held = data.comparison.rows.find((r) => r.id === key(conflict));
    expect(held).toMatchObject({ status: "review", reason: "current-review" });
    expect(held?.afterReview).toBeTruthy();
    const renamed = data.comparison.rows.find(
      (r) => r.id === key(aliasRenamed),
    );
    expect(renamed).toMatchObject({
      status: "review",
      reason: "cross-snapshot-evidence-alias",
    });
    expect(renamed?.after?.trigger.evidence[0].sha256).toBe(
      SHA(aliasRenamed.excerpt),
    );
    for (const k of [
      key(conflict),
      key(aliasRenamed),
      key(stale),
      key(foreign),
      key(pass),
      notPresentKey,
    ]) {
      expect(
        data.shortlist.rows.some(
          (r: { dedupeKey: string }) => r.dedupeKey === k,
        ),
      ).toBe(false);
      const result = await buildOfflineDealBrief(input(data, k));
      expect(result).toMatchObject({
        status: "invalid",
        reason: "selection-not-found",
      });
      expect(result).not.toHaveProperty("markdown");
      expect(result).not.toHaveProperty("brief");
    }
  });

  it("keeps historical-only watches distinct from an absent selection, without calling them withdrawn", async () => {
    const data = holdout();
    const absent = await buildOfflineDealBrief(input(data, notPresentKey));
    for (const [fact, comparisonReason] of [
      [missing, "not-found-in-current-window"],
      [aged, "aged-out"],
    ] as const) {
      const chosen = data.shortlist.rows.find(
        (r: { dedupeKey: string }) => r.dedupeKey === key(fact),
      );
      expect(chosen).toMatchObject({
        comparisonStatus: "not-reobserved",
        comparisonReason,
        evidenceStatus: "historical-only",
        after: null,
      });
      const historical = await buildOfflineDealBrief(input(data, key(fact)));
      expect(historical).toMatchObject({
        status: "review-required",
        reason: "historical-only",
      });
      expect(historical).not.toEqual(absent);
      expect(historical).not.toHaveProperty("markdown");
    }
  });

  it("does not create a brief from an incomplete current citation list even if this event was watched", async () => {
    const raw = boundedHoldout();
    expect(raw.shortlist.rows).toHaveLength(1);
    expect(raw.shortlist.rows[0].after.sourceCount).toBe(7);
    expect(raw.shortlist.rows[0].after.sources).toHaveLength(6);
    const result = await buildOfflineDealBrief(input(raw, raw.dedupeKey));
    expect(result).toMatchObject({
      status: "review-required",
      reason: "insufficient-current-evidence",
    });
    expect(result).not.toHaveProperty("markdown");
  });

  it("uses current complete citations without falsely filling a clipped prior reference list", async () => {
    const raw = boundedHoldout("prior");
    const selected = raw.shortlist.rows[0];
    expect(selected.before.sourceCount).toBe(7);
    expect(selected.before.sources).toHaveLength(6);
    expect(
      selected.before.firstAvailableOn < selected.before.sources[0].availableOn,
    ).toBe(true);
    const result = ready(
      await buildOfflineDealBrief(input(raw, raw.dedupeKey)),
    );
    expect(result.brief.prior.coverage).toBe("bounded");
    expect(result.brief.references.map((r) => r.sourceId)).toEqual([
      selected.after.sources[0].sourceId,
    ]);
    expect(result.brief.observation.firstAvailableOn).toBe(
      selected.after.sources[0].availableOn,
    );
  });

  it("does not overstate first availability when every retained current reference is later", async () => {
    const data = holdout();
    const malformed = structuredClone(data.shortlist);
    const chosen = malformed.rows.find(
      (r: { dedupeKey: string }) => r.dedupeKey === key(revisedPrimary),
    );
    expect(chosen.after.sourceCount).toBe(chosen.after.sources.length);
    chosen.after.firstAvailableOn = new Date(
      Date.parse(revisedPrimary.availableOn) - 1,
    ).toISOString();
    const shortlistJson = JSON.stringify(malformed, null, 2) + "\n";
    const outcome = await buildOfflineDealBrief(
      input(data, key(revisedPrimary), {
        shortlistJson,
        expectedShortlistSha256: SHA(shortlistJson),
      }),
    );
    expect(outcome).toMatchObject({
      status: "invalid",
      reason: "invalid-shortlist",
    });
    expect(outcome).not.toHaveProperty("brief");
  });

  it("labels a secondary-only watch without elevating it, and leaves genuine unchanged evidence unchanged", async () => {
    const data = holdout();
    const result = ready(
      await buildOfflineDealBrief(input(data, key(hearsay))),
    );
    expect(result.brief.comparison).toMatchObject({
      status: "unchanged",
      reason: "same-visible-evidence",
    });
    expect(result.brief.observation.sourceBasis).toBe("secondary-source-only");
    expect(result.brief.differences).toEqual([]);
    const replayed = data.comparison.rows.find((r) => r.id === key(hearsay));
    expect(replayed?.priorityDrift).not.toBeNull();
    expect(result.brief.priorityDrift).toEqual(replayed?.priorityDrift);
    expect(result.markdown).toContain(
      "Triage movement only (not new evidence)",
    );
    expect(result.brief.references).toEqual([
      {
        sourceId: hearsay.sourceId,
        sha256: SHA(hearsay.excerpt),
        kind: "secondary",
        locator: hearsay.locator,
        publishedOn: hearsay.publishedOn,
        availableOn: hearsay.availableOn,
      },
    ]);
    expect(
      result.brief.openQuestions.some((question) => /primary/i.test(question)),
    ).toBe(true);
  });

  it("pins exact shortlist bytes, trusted scope, and current snapshot independently", async () => {
    const data = holdout();
    expect(await sha256DealBriefInput(data.shortlistJson)).toBe(
      data.expectedShortlistSha256,
    );
    const oldSnapshotId = data.comparison.prior!.snapshotId;
    for (const mismatch of [
      { shortlistJson: data.shortlistJson + "\n" },
      { scopeId: WRONG_SCOPE },
      { currentSnapshotId: oldSnapshotId },
    ]) {
      const result = await buildOfflineDealBrief(
        input(data, key(revisedPrimary), mismatch),
      );
      expect(result.status).toBe("invalid");
      expect(result).not.toHaveProperty("brief");
      expect(result).not.toHaveProperty("markdown");
    }
  });

  it("is byte-stable after valid equivalent source, comparison-row, and decision reordering", async () => {
    for (const mode of ["synthetic", "filing"] as const) {
      const first = holdout(mode);
      const reordered = holdout(mode, true);
      expect(reordered.snapshotId).toBe(first.snapshotId);
      expect(reordered.shortlistJson).toBe(first.shortlistJson);
      for (const selected of [revisedPrimary, separatelyNew]) {
        const a = ready(
          await buildOfflineDealBrief(input(first, key(selected))),
        );
        const b = ready(
          await buildOfflineDealBrief(input(reordered, key(selected))),
        );
        expect(JSON.stringify(b.brief)).toBe(JSON.stringify(a.brief));
        expect(b.markdown).toBe(a.markdown);
      }
    }
  });
});
