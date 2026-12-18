import { describe, expect, it } from "vitest";
import {
  planOfflineCollection,
  type ApprovedCollectionSource,
  type CollectionCheckpoint,
} from "../pipeline/sourcing/collection-policy";

const now = "2026-12-17T09:00:00Z";
const source: ApprovedCollectionSource = {
  sourceId: "fictitious-archive",
  companyId: "fictitious-issuer",
  url: "https://issuer.example.test/results/quarter.html",
  kind: "financial-table",
  sourceKind: "primary",
  approval: {
    status: "approved",
    reviewedAt: "2026-12-01T00:00:00Z",
    expiresAt: "2027-01-01T00:00:00Z",
  },
  robots: {
    status: "allowed",
    checkedAt: "2026-12-17T00:00:00Z",
    expiresAt: "2026-12-18T00:00:00Z",
  },
  minIntervalSeconds: 300,
  retry: { baseSeconds: 600, maxSeconds: 1200, maxConsecutiveFailures: 4 },
};
const sleep = (clock: string, seconds: number) =>
  new Date(Date.parse(clock) + seconds * 1000).toISOString();
const request = (current = now, previous?: CollectionCheckpoint | null) => ({
  sourceId: source.sourceId,
  now: current,
  previous,
});
const initial = () => {
  const choice = planOfflineCollection(request(), [source]);
  if (choice.status !== "ready") throw Error("Expected valid test approval");
  return choice;
};
const checkpoint = (
  extra: Partial<CollectionCheckpoint> = {},
): CollectionCheckpoint => ({
  sourceId: source.sourceId,
  url: source.url,
  policySha256: initial().source.policySha256,
  lastAttemptAt: now,
  lastOutcome: "succeeded",
  consecutiveFailures: 0,
  ...extra,
});

describe("offline source collection policy", () => {
  it("produces a deterministic non-redirecting plan from explicit current trusted permissions", () => {
    const first = initial();
    expect(first.now).toBe("2026-12-17T09:00:00.000Z");
    expect(first.source).toMatchObject({
      url: source.url,
      companyId: source.companyId,
      redirect: "error",
    });
    expect(first.source.policySha256).toMatch(/^[a-f0-9]{64}$/);
    const equivalent = {
      ...source,
      robots: {
        expiresAt: "2026-12-18T00:00:00.000Z",
        checkedAt: "2026-12-17T00:00:00.000Z",
        status: "allowed",
      },
    } satisfies ApprovedCollectionSource;
    expect(planOfflineCollection(request(), [equivalent])).toEqual(first);
    expect(JSON.stringify(first)).not.toContain("credentials");
  });

  it("requires independent approval and robots decisions valid at this instant", () => {
    const previous = checkpoint();
    expect(
      planOfflineCollection(request(now, previous), [
        {
          ...source,
          approval: { status: "revoked", reviewedAt: null, expiresAt: null },
        },
      ]),
    ).toEqual({ status: "held", reason: "approval-not-granted" });
    expect(
      planOfflineCollection(request(now, previous), [
        {
          ...source,
          robots: { status: "disallowed", checkedAt: null, expiresAt: null },
        },
      ]),
    ).toEqual({ status: "held", reason: "robots-not-allowed" });
    expect(
      planOfflineCollection(request("2026-12-17T00:00:00Z"), [source]).status,
    ).toBe("ready");
    expect(
      planOfflineCollection(request("2026-12-16T23:59:59.999Z"), [source]),
    ).toEqual({ status: "held", reason: "robots-not-current" });
    expect(
      planOfflineCollection(request(source.robots.expiresAt!, previous), [
        source,
      ]),
    ).toEqual({ status: "held", reason: "robots-not-current" });
    expect(
      planOfflineCollection(request(source.approval.expiresAt!, previous), [
        source,
      ]),
    ).toEqual({ status: "held", reason: "approval-not-current" });
  });

  it("does not consider a future-dated or same-second historical checkpoint as clearance", () => {
    expect(
      planOfflineCollection(
        request(now, checkpoint({ lastAttemptAt: sleep(now, 1) })),
        [source],
      ),
    ).toEqual({ status: "held", reason: "checkpoint-in-future" });
    expect(
      planOfflineCollection(
        request(now, checkpoint({ lastAttemptAt: "2026-12-16T23:59:59.999Z" })),
        [source],
      ),
    ).toEqual({ status: "held", reason: "checkpoint-outside-policy-window" });
    expect(planOfflineCollection(request(now, checkpoint()), [source])).toEqual(
      {
        status: "held",
        reason: "minimum-interval",
        nextEligibleAt: sleep(now, 300),
      },
    );
  });

  it("enforces the source minimum interval even after not-modified", () => {
    const p = checkpoint({ lastOutcome: "not-modified" });
    expect(
      planOfflineCollection(request(sleep(now, 299), p), [source]),
    ).toEqual({
      status: "held",
      reason: "minimum-interval",
      nextEligibleAt: sleep(now, 300),
    });
    expect(
      planOfflineCollection(request(sleep(now, 300), p), [source]).status,
    ).toBe("ready");
  });

  it("backs off transient failures, caps interval growth and holds a depleted retry budget", () => {
    for (const [consecutiveFailures, delay] of [
      [1, 600],
      [2, 1200],
      [3, 1200],
    ]) {
      const p = checkpoint({
        lastOutcome: "transient-failure",
        consecutiveFailures,
      });
      expect(
        planOfflineCollection(request(sleep(now, delay - 1), p), [source]),
      ).toEqual({
        status: "held",
        reason: "retry-backoff",
        nextEligibleAt: sleep(now, delay),
      });
      expect(
        planOfflineCollection(request(sleep(now, delay), p), [source]).status,
      ).toBe("ready");
    }
    const p = checkpoint({
      lastOutcome: "transient-failure",
      consecutiveFailures: 4,
    });
    expect(
      planOfflineCollection(request(sleep(now, 3600), p), [source]),
    ).toEqual({ status: "held", reason: "retry-budget-exhausted" });
  });

  it("does not publish a next-attempt time at or after the authority expires", () => {
    const nearExpiry = "2026-12-17T23:55:00Z";
    expect(
      planOfflineCollection(
        request(nearExpiry, checkpoint({ lastAttemptAt: nearExpiry })),
        [source],
      ),
    ).toEqual({ status: "held", reason: "policy-expires-before-next-attempt" });
  });

  it("binds the previous state to the exact URL, source and policy digest", () => {
    const before = checkpoint();
    const editedUrl = {
      ...source,
      url: source.url + "/different-archived-file",
    };
    const editedPolicy = { ...source, minIntervalSeconds: 1800 };
    for (const policy of [editedUrl, editedPolicy]) {
      expect(planOfflineCollection(request(now, before), [policy])).toEqual({
        status: "held",
        reason: "checkpoint-policy-mismatch",
      });
      expect(planOfflineCollection(request(), [policy]).status).toBe("ready");
    }
    expect(
      planOfflineCollection(
        request(now, checkpoint({ sourceId: "different" })),
        [source],
      ),
    ).toEqual({ status: "held", reason: "checkpoint-policy-mismatch" });
    expect(
      planOfflineCollection(
        request(
          now,
          checkpoint({
            lastOutcome: "permanent-failure",
            consecutiveFailures: 1,
          }),
        ),
        [source],
      ),
    ).toEqual({ status: "held", reason: "permanent-failure" });
    expect(
      planOfflineCollection(
        request(
          now,
          checkpoint({ lastOutcome: "succeeded", consecutiveFailures: 1 }),
        ),
        [source],
      ),
    ).toEqual({ status: "held", reason: "invalid-checkpoint" });
  });

  it("refuses unresolved, noncanonical or ambiguous destinations without contacting them", () => {
    for (const url of [
      "http://issuer.example.test/results/",
      "https://username:password@issuer.example.test/results/",
      "https://issuer.example.test:443/results/",
      "https://issuer.example.test/results?session=secret",
      "https://issuer.example.test/results/#part",
      "https://issuer.example.test/a/../results/",
      "https://issuer.example.test/result%2fextra/",
      "https://issuer.example.test/%72esults/quarter.html",
      "https://issuer.example.test/results/saved%3bindex.html",
      "https://127.0.0.1/private",
      "https://host.internal/path",
    ])
      expect(planOfflineCollection(request(), [{ ...source, url }])).toEqual({
        status: "held",
        reason: "invalid-registry",
      });
  });

  it("validates list bounds, duplicate IDs, fixed cooldown and a literal UTC clock", () => {
    expect(planOfflineCollection(request(), [source, source])).toEqual({
      status: "held",
      reason: "invalid-registry",
    });
    expect(
      planOfflineCollection(
        request(),
        Array.from({ length: 65 }, (_, i) => ({
          ...source,
          sourceId: "fixture-" + i,
        })),
      ),
    ).toEqual({ status: "held", reason: "invalid-registry" });
    expect(
      planOfflineCollection(request(), [{ ...source, minIntervalSeconds: 0 }]),
    ).toEqual({ status: "held", reason: "invalid-registry" });
    expect(
      planOfflineCollection({ sourceId: "unknown", now }, [source]),
    ).toEqual({ status: "held", reason: "unknown-source" });
    for (const invalid of [
      "2026-12-17",
      "2026-12-17T09:00:00+00:00",
      "2026-02-30T00:00:00Z",
      "2026-12-17T09:00:00Z\n",
    ])
      expect(planOfflineCollection(request(invalid), [source])).toEqual({
        status: "held",
        reason: "invalid-request",
      });
  });

  it("does not create a second cooldown bucket for the same fixed URL", () => {
    expect(
      planOfflineCollection(request(), [
        source,
        { ...source, sourceId: "another-id" },
      ]),
    ).toEqual({ status: "held", reason: "invalid-registry" });
    expect(
      planOfflineCollection(request(), [
        source,
        {
          ...source,
          sourceId: "encoded-alias",
          url: "https://issuer.example.test/%72esults/quarter.html",
        },
      ]),
    ).toEqual({ status: "held", reason: "invalid-registry" });
  });

  it("rejects accessor-backed and inherited registry policy without invoking getters", () => {
    let accessed = false;
    const unread = {
      ...source,
      get robots() {
        accessed = true;
        return source.robots;
      },
    };
    expect(planOfflineCollection(request(), [unread])).toEqual({
      status: "held",
      reason: "invalid-registry",
    });
    expect(accessed).toBe(false);
    expect(planOfflineCollection(request(), [Object.create(source)])).toEqual({
      status: "held",
      reason: "invalid-registry",
    });
  });
});
