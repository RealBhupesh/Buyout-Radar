import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  buildOfflineDealBrief,
  sha256DealBriefInput,
  type OfflineDealBriefInput,
} from "../pipeline/sourcing/deal-brief";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots";
import { exportSourcingShortlist } from "../pipeline/sourcing/shortlist-export";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../packages/engine/src/sourcing";

const scopeId = "fictional-scope";
const currentSnapshotId = "current-fixture";
const dedupeKey = "fictitious-company/review-id";
const seed: SourcingSignal = {
  companyId: "fictitious-company",
  eventId: "review-id",
  kind: "strategic-review",
  eventOn: "2026-12-10",
  publishedOn: "2026-12-11T01:23:45Z",
  availableOn: "2026-12-11T01:24:00Z",
  evidence: {
    kind: "primary",
    sourceId: "fictional-circular",
    sha256: "a".repeat(64),
    title: "Do not echo exact stored document title",
    locator: "Heading 2 / p. 4",
    url: null,
  },
};
function shortlist(
  before: SourcingSignal[],
  after: SourcingSignal[],
  options: { mode?: "synthetic" | "filing"; exportId?: string } = {},
) {
  const input = { mode: options.mode ?? "synthetic", lookbackDays: 30 };
  const comparison = compareSourcingSnapshots(
    {
      snapshotId: "prior-fixture",
      scopeId,
      intakeStatus: "ok",
      report: rankSourcingSignals("2026-12-12", before, input),
    },
    {
      snapshotId: currentSnapshotId,
      scopeId,
      intakeStatus: "ok",
      report: rankSourcingSignals("2026-12-17", after, input),
    },
  );
  const out = exportSourcingShortlist(
    comparison,
    [
      {
        scopeId,
        snapshotId: currentSnapshotId,
        decision: "watch",
        dedupeKey: options.exportId ?? dedupeKey,
      },
    ],
    { format: "json" },
  );
  if (out.status !== "ok") throw Error(out.issue);
  return out.text;
}
async function request(text: string): Promise<OfflineDealBriefInput> {
  return {
    shortlistJson: text,
    expectedShortlistSha256: await sha256DealBriefInput(text),
    scopeId,
    currentSnapshotId,
    dedupeKey,
  };
}
async function rewrite(input: OfflineDealBriefInput, op: (obj: any) => void) {
  const data = JSON.parse(input.shortlistJson);
  op(data);
  return request(JSON.stringify(data));
}

describe("offline pinned deal brief", () => {
  it("projects exactly the deliberately selected current watch, not a newly inferred thesis", async () => {
    const raw = shortlist([], [seed]);
    const args = await request(raw);
    expect(args.expectedShortlistSha256).toBe(
      createHash("sha256").update(raw, "utf8").digest("hex"),
    );
    const result = await buildOfflineDealBrief(args);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.brief).toMatchObject({
      format: "buyout-radar-offline-deal-brief",
      version: 1,
      mode: "synthetic",
      scopeId,
      dedupeKey,
      prior: { snapshotId: "prior-fixture", asOf: "2026-12-12T00:00:00.000Z" },
      current: {
        snapshotId: currentSnapshotId,
        asOf: "2026-12-17T00:00:00.000Z",
      },
      comparison: { status: "new", reason: "first-seen-in-snapshot" },
      observation: {
        kind: seed.kind,
        sourceBasis: "primary-source",
        sourceCount: 1,
      },
      references: [
        {
          sourceId: seed.evidence.sourceId,
          sha256: seed.evidence.sha256,
          locator: seed.evidence.locator,
          availableOn: "2026-12-11T01:24:00.000Z",
        },
      ],
      differences: [],
      priorityDrift: null,
    });
    expect(result.markdown).toContain(
      "Fictional examples. Not real opportunities.",
    );
    expect(result.markdown).not.toContain(seed.evidence.title);
    expect(result.markdown).toContain("Open diligence questions");
    expect(await buildOfflineDealBrief(args)).toEqual(result);
  });

  it("keeps differences distinct from priority movement and excludes past reference content", async () => {
    const changed = {
      ...seed,
      evidence: {
        ...seed.evidence,
        sha256: "c".repeat(64),
        locator: "Current exhibit only",
      },
    };
    const result = await buildOfflineDealBrief(
      await request(shortlist([seed], [changed])),
    );
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.brief.comparison.status).toBe("changed");
      expect(result.brief.priorityDrift?.scoreAfter).toBeLessThan(
        result.brief.priorityDrift!.scoreBefore,
      );
      expect(result.brief.differences).toContainEqual({
        field: "Retained source references",
        before: "1 visible only in prior snapshot",
        after: "1 visible only in current snapshot; 0 changed reference labels",
      });
      expect(result.markdown).toContain("Current exhibit only");
      expect(result.markdown).not.toContain(seed.evidence.locator);
    }
  });

  it("holds a historical-only row and a current row with clipped source references", async () => {
    expect(
      await buildOfflineDealBrief(await request(shortlist([seed], []))),
    ).toEqual({
      status: "review-required",
      reason: "historical-only",
    });
    const several = Array.from({ length: 7 }, (_, i) => ({
      ...seed,
      evidence: {
        ...seed.evidence,
        sha256: String(i).repeat(64),
        locator: "Exhibit " + i,
      },
    }));
    expect(
      await buildOfflineDealBrief(await request(shortlist([], several))),
    ).toEqual({
      status: "review-required",
      reason: "insufficient-current-evidence",
    });
  });

  it("requires pin, same scope, same current cutoff ID, and explicit existing selection", async () => {
    const args = await request(shortlist([], [seed]));
    expect(
      await buildOfflineDealBrief({
        ...args,
        shortlistJson: args.shortlistJson + "\n",
      }),
    ).toEqual({ status: "invalid", reason: "shortlist-pin-mismatch" });
    expect(
      await buildOfflineDealBrief({ ...args, scopeId: "other-scope" }),
    ).toEqual({ status: "invalid", reason: "shortlist-scope-mismatch" });
    expect(
      await buildOfflineDealBrief({
        ...args,
        currentSnapshotId: "another-snapshot",
      }),
    ).toEqual({ status: "invalid", reason: "shortlist-snapshot-mismatch" });
    expect(
      await buildOfflineDealBrief({
        ...args,
        dedupeKey: "fictitious-company/another-event",
      }),
    ).toEqual({ status: "invalid", reason: "selection-not-found" });
  });

  it("keeps secondary-only filing references as questions and does not copy a source URL", async () => {
    const secondary = {
      ...seed,
      evidence: {
        ...seed.evidence,
        kind: "secondary" as const,
        locator: "PDF page 4",
        url: "https://fictional.example.test/attached-release.pdf",
      },
    };
    const result = await buildOfflineDealBrief(
      await request(shortlist([], [secondary], { mode: "filing" })),
    );
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.brief.mode).toBe("filing");
      expect(result.brief.observation.sourceBasis).toBe(
        "secondary-source-only",
      );
      expect(result.brief.openQuestions[0]).toMatch(/original primary source/);
      expect(JSON.stringify(result)).not.toContain(secondary.evidence.url);
    }
  });

  it("keeps display punctuation inert and rejects additional or duplicate schema fields", async () => {
    const escaped = {
      ...seed,
      evidence: {
        ...seed.evidence,
        locator: "Appendix [A] <marker> & *signed*",
      },
    };
    const args = await request(shortlist([], [escaped]));
    const result = await buildOfflineDealBrief(args);
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.brief.references[0].locator).toBe(escaped.evidence.locator);
      expect(result.markdown).toContain(
        "Appendix \\[A\\] &lt;marker&gt; &amp; \\*signed\\*",
      );
      expect(result.markdown).not.toContain("<marker>");
    }
    for (const change of [
      (s: any) => {
        s.hiddenNotes = "should not be carried";
      },
      (s: any) => {
        s.rows[0].after.sources[0].url = "https://example.test";
      },
      (s: any) => {
        s.rows[0].after.sources[0].locator = "https://example.test";
      },
      (s: any) => {
        s.rows[0].after.sources[0].availableOn = "2026-12-18T00:00:00.000Z";
      },
      (s: any) => {
        s.rows.push(s.rows[0]);
      },
    ])
      expect(await buildOfflineDealBrief(await rewrite(args, change))).toEqual({
        status: "invalid",
        reason: "invalid-shortlist",
      });
    const duplicate = args.shortlistJson.replace(
      '"version": 1',
      '"version": 1, "version": 1',
    );
    expect(await buildOfflineDealBrief(await request(duplicate))).toEqual({
      status: "invalid",
      reason: "invalid-shortlist",
    });
  });

  it("does not turn an old source event into current evidence by re-pinning malformed dates", async () => {
    const args = await request(shortlist([], [seed]));
    const invalid = await rewrite(args, (s) => {
      s.rows[0].after.eventOn = "2026-09-01T00:00:00.000Z";
      s.rows[0].after.firstAvailableOn = "2026-09-02T00:00:00.000Z";
    });
    expect(await buildOfflineDealBrief(invalid)).toEqual({
      status: "invalid",
      reason: "invalid-shortlist",
    });
  });

  it("requires complete reference sets to witness claimed first availability", async () => {
    const args = await request(shortlist([], [seed]));
    const altered = await rewrite(args, (s) => {
      s.rows[0].after.firstAvailableOn = "2026-12-10T23:00:00.000Z";
    });
    expect(await buildOfflineDealBrief(altered)).toEqual({
      status: "invalid",
      reason: "invalid-shortlist",
    });
  });

  it("fails closed when Web Crypto cannot verify the byte pin", async () => {
    const args = await request(shortlist([], [seed]));
    vi.stubGlobal("crypto", undefined);
    try {
      expect(await buildOfflineDealBrief(args)).toEqual({
        status: "invalid",
        reason: "hash-unavailable",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
