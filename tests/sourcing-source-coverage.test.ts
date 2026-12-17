import { describe, expect, it } from "vitest";
import {
  planOfflineCollection,
  type ApprovedCollectionSource,
} from "../pipeline/sourcing/collection-policy";
import {
  summarizeSourceCoverage,
  type SourceCoverageInput,
  type SourceCoverageObservation,
} from "../pipeline/sourcing/source-coverage";

const asOf = "2026-12-17T12:00:00Z";
function source(id: string): ApprovedCollectionSource {
  return {
    sourceId: id,
    companyId: "fictional-company-" + id,
    url: "https://issuer.example.test/" + id + "/observations",
    kind: "financial-table",
    sourceKind: "primary",
    approval: {
      status: "approved",
      reviewedAt: "2026-12-01T00:00:00Z",
      expiresAt: "2027-01-01T00:00:00Z",
    },
    robots: {
      status: "allowed",
      checkedAt: "2026-12-01T00:00:00Z",
      expiresAt: "2026-12-18T00:00:00Z",
    },
    minIntervalSeconds: 300,
    retry: { baseSeconds: 600, maxSeconds: 1200, maxConsecutiveFailures: 4 },
  };
}
const a = source("alpha"),
  b = source("bravo"),
  c = source("charlie");
function observation(
  s: ApprovedCollectionSource,
  change: Partial<SourceCoverageObservation> = {},
): SourceCoverageObservation {
  const policy = planOfflineCollection({ sourceId: s.sourceId, now: asOf }, [
    s,
  ]);
  if (policy.status !== "ready")
    throw Error("Expected approved fictional source");
  return {
    sourceId: s.sourceId,
    companyId: s.companyId,
    sourceUrl: s.url,
    policySha256: policy.source.policySha256,
    provenance: "synthetic",
    publishedOn: "2026-12-16T12:00:00Z",
    availableOn: asOf,
    eligibility: "eligible",
    evidenceSha256: "a".repeat(64),
    ...change,
  };
}
function input(
  sources: ApprovedCollectionSource[],
  observations: SourceCoverageObservation[],
  override: Partial<SourceCoverageInput> = {},
): SourceCoverageInput {
  return {
    scopeId: "fictional-portfolio",
    provenance: "synthetic",
    asOf,
    visibility: "complete",
    observations,
    expected: sources.map(({ sourceId }) => ({ sourceId, freshnessHours: 24 })),
    ...override,
  };
}

describe("explicitly scoped sourcing coverage", () => {
  it("counts exact boundary timestamps as fresh; emits a source and policy reference, not its URL", () => {
    const result = summarizeSourceCoverage(input([a], [observation(a)]), [
      a,
      b,
    ]);
    expect(result).toMatchObject({
      status: "ready",
      provenance: "synthetic",
      counts: { requested: 1, expected: 1, fresh: 1 },
    });
    expect(result.rows[0]).toMatchObject({
      sourceId: "alpha",
      status: "fresh",
      reason: "within-freshness-horizon",
      policySha256: observation(a).policySha256,
      latest: {
        publishedOn: "2026-12-16T12:00:00.000Z",
        availableOn: "2026-12-17T12:00:00.000Z",
        lastObservedOn: "2026-12-17T12:00:00.000Z",
      },
    });
    expect(JSON.stringify(result)).not.toContain(a.url);
    expect(result.boundary).toMatch(/not market coverage/);
  });

  it("distinguishes stale, late, and undated, and never substitutes a recent read for publication", () => {
    const report = summarizeSourceCoverage(
      input(
        [c, a, b],
        [
          observation(a, {
            publishedOn: "2026-12-14T01:00:00Z",
            availableOn: "2026-12-14T02:00:00Z",
          }),
          observation(a, {
            publishedOn: "2026-12-14T01:00:00Z",
            availableOn: asOf,
          }),
          observation(b, { publishedOn: "2026-12-14T01:00:00Z" }),
          observation(c, { publishedOn: null }),
        ],
      ),
      [b, a, c],
    );
    expect(report.status).toBe("review-required");
    expect(
      report.rows.map(({ sourceId, status }) => [sourceId, status]),
    ).toEqual([
      ["alpha", "stale"],
      ["bravo", "late"],
      ["charlie", "held"],
    ]);
    expect(report.rows[0].latest).toMatchObject({
      publishedOn: "2026-12-14T01:00:00.000Z",
      availableOn: "2026-12-14T02:00:00.000Z",
      lastObservedOn: "2026-12-17T12:00:00.000Z",
    });
    expect(report.rows[2]).toMatchObject({
      reason: "publication-time-unknown",
      latest: { publishedOn: null },
    });
  });

  it("makes future exclusions an audit count without changing the historical classification", () => {
    const later = observation(a, {
      availableOn: "2026-12-17T12:00:00.001Z",
      publishedOn: "2026-12-17T12:00:00.001Z",
      sourceUrl: "https://outside.example.test/opaque-should-not-echo",
      eligibility: "held",
    });
    const baseline = summarizeSourceCoverage(input([a], [observation(a)]), [a]);
    const withFuture = summarizeSourceCoverage(
      input([a], [later, observation(a)]),
      [a],
    );
    expect(withFuture.status).toBe(baseline.status);
    expect(
      withFuture.rows.map(({ ignoredAfterCutoff, ...row }) => row),
    ).toEqual(baseline.rows.map(({ ignoredAfterCutoff, ...row }) => row));
    expect(withFuture.counts.ignoredAfterCutoff).toBe(1);
    expect(withFuture.rows[0].ignoredAfterCutoff).toBe(1);
    expect(JSON.stringify(withFuture)).not.toContain("opaque-should-not-echo");
    expect(JSON.stringify(withFuture)).not.toContain("12:00:00.001Z");
    expect(
      summarizeSourceCoverage(input([a], [later]), [a]).rows[0].status,
    ).toBe("missing");
  });

  it("keeps a newer publication when an older pin is reread, but a later hold interrupts readiness", () => {
    const recent = observation(a, {
      publishedOn: "2026-12-17T03:00:00Z",
      availableOn: "2026-12-17T04:00:00Z",
    });
    const archived = observation(a, {
      publishedOn: "2026-12-05T01:00:00Z",
      availableOn: "2026-12-17T06:00:00Z",
      evidenceSha256: "b".repeat(64),
    });
    const accepted = summarizeSourceCoverage(input([a], [recent, archived]), [
      a,
    ]);
    expect(accepted.rows[0]).toMatchObject({
      status: "fresh",
      latest: { evidenceSha256: recent.evidenceSha256 },
    });
    const hold = observation(a, {
      eligibility: "held",
      publishedOn: null,
      evidenceSha256: null,
    });
    expect(
      summarizeSourceCoverage(input([a], [recent, archived, hold]), [a])
        .rows[0],
    ).toMatchObject({
      status: "held",
      reason: "observation-held",
      latest: { eligibility: "held" },
    });
  });

  it("does not turn incomplete visibility into absence or global readiness", () => {
    const mixed = summarizeSourceCoverage(
      input([a, b], [observation(a)], { visibility: "bounded" }),
      [a, b],
    );
    expect(mixed.rows.map(({ status }) => status)).toEqual([
      "fresh",
      "not-visible-in-slice",
    ]);
    expect(mixed.counts.missing).toBe(0);
    const single = summarizeSourceCoverage(
      input([a], [observation(a)], { visibility: "partial" }),
      [a],
    );
    expect(single.rows[0].status).toBe("fresh");
    expect(single.status).toBe("review-required");
    const none = summarizeSourceCoverage(input([], [observation(a)]), [a]);
    expect(none).toMatchObject({
      status: "review-required",
      issue: "no-expected-sources",
      counts: { expected: 0, requested: 0, outOfScopeObservations: 1 },
      rows: [],
    });
  });

  it("never promotes cached observations under a revoked policy or mismatched policy pin", () => {
    const revoked = {
      ...a,
      approval: { status: "revoked", reviewedAt: null, expiresAt: null },
    } satisfies ApprovedCollectionSource;
    expect(
      summarizeSourceCoverage(input([a], [observation(a)]), [revoked]),
    ).toMatchObject({
      counts: { expected: 0, notEligible: 1 },
      rows: [
        {
          status: "not-eligible",
          reason: "approval-not-granted",
          latest: null,
          policySha256: null,
        },
      ],
    });
    const renewed = { ...a, minIntervalSeconds: 900 };
    expect(
      summarizeSourceCoverage(input([a], [observation(a)]), [renewed]).rows[0],
    ).toMatchObject({
      status: "held",
      reason: "observation-policy-mismatch",
      latest: null,
    });
  });

  it("holds conflicting claimed identities, same-pin publications, and mixed current dispositions", () => {
    const issuerMismatch = observation(a, {
      companyId: "fictional-other-issuer",
    });
    expect(
      summarizeSourceCoverage(input([a], [issuerMismatch]), [a]).rows[0],
    ).toMatchObject({ status: "held", reason: "source-identity-mismatch" });
    const exact = observation(a);
    const contradiction = observation(a, {
      availableOn: "2026-12-17T11:00:00Z",
      publishedOn: "2026-12-16T10:00:00Z",
    });
    expect(
      summarizeSourceCoverage(input([a], [exact, contradiction]), [a]).rows[0],
    ).toMatchObject({ status: "held", reason: "conflicting-observations" });
    expect(
      summarizeSourceCoverage(
        input(
          [a],
          [
            observation(a, {
              eligibility: "not-eligible",
              publishedOn: null,
              evidenceSha256: null,
            }),
            exact,
          ],
        ),
        [a],
      ).rows[0],
    ).toMatchObject({ status: "held", reason: "conflicting-observations" });
  });

  it("excludes unsolicited sources and times with no exact validated availability", () => {
    const malformed = observation(a, { availableOn: "2026-12-17" });
    const observed = summarizeSourceCoverage(
      input([a], [malformed, observation(c)]),
      [a, b, c],
    );
    expect(observed).toMatchObject({
      visibility: "partial",
      counts: {
        expected: 1,
        invalidObservations: 1,
        outOfScopeObservations: 1,
      },
    });
    expect(observed.rows[0]).toMatchObject({
      status: "held",
      reason: "invalid-source-observation",
      latest: null,
    });
    expect(summarizeSourceCoverage(input([a, a], []), [a]).status).toBe(
      "invalid",
    );
    expect(summarizeSourceCoverage(input([a], []), [a, a]).issue).toBe(
      "invalid-registry",
    );
  });
});
