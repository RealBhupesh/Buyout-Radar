import { expect, it } from "vitest";
import {
  planOfflineCollection,
  type ApprovedCollectionSource,
} from "../pipeline/sourcing/collection-policy.ts";
import {
  summarizeSourceCoverage,
  type SourceCoverageInput,
  type SourceCoverageObservation,
} from "../pipeline/sourcing/source-coverage.ts";
import {
  APPROVED_POLICY,
  HOST,
  sha256,
} from "./fixtures/sourcing-offline-collection-holdout.ts";

const asOf = "2027-02-16T12:00:00.000Z";
const availableOn = "2027-02-16T10:00:00.000Z";
const publishedOn = "2027-02-16T09:00:00.000Z";
const scopeId = "fictional-source-coverage";

function source(label: string): ApprovedCollectionSource {
  return {
    ...APPROVED_POLICY,
    sourceId: `fixture-${label}`,
    companyId: `issuer-${label}`,
    url: `https://${HOST}/notices/fictional-${label}-coordinate.html`,
  };
}

function pinned(policy: ApprovedCollectionSource): SourceCoverageObservation {
  const plan = planOfflineCollection({ sourceId: policy.sourceId, now: asOf }, [
    policy,
  ]);
  if (plan.status !== "ready")
    throw new Error("fixture policy is not approved");
  return {
    sourceId: policy.sourceId,
    companyId: policy.companyId,
    sourceUrl: policy.url,
    policySha256: plan.source.policySha256,
    availableOn,
    publishedOn,
    provenance: "offline-replay",
    eligibility: "eligible",
    evidenceSha256: sha256(`fictional saved evidence ${policy.sourceId}`),
  };
}

function review(
  sources: ApprovedCollectionSource[],
  observations: SourceCoverageObservation[],
  visibility: SourceCoverageInput["visibility"] = "complete",
) {
  return {
    scopeId,
    asOf,
    provenance: "offline-replay" as const,
    visibility,
    expected: sources.map(({ sourceId }) => ({ sourceId, freshnessHours: 24 })),
    observations,
  };
}

it("never promotes cached coverage for withdrawn or unapproved sources, or serializes their source coordinates", () => {
  const active = source("active");
  const wasApproved = source("revoked");
  const wasAllowed = source("robots-blocked");
  const pending = source("pending");
  const unregistered = source("unregistered");
  const requested = [active, wasApproved, wasAllowed, pending, unregistered];
  const observations = requested.map(pinned);
  const report = summarizeSourceCoverage(review(requested, observations), [
    active,
    {
      ...wasApproved,
      approval: { ...wasApproved.approval, status: "revoked" },
    },
    { ...wasAllowed, robots: { ...wasAllowed.robots, status: "disallowed" } },
    { ...pending, approval: { ...pending.approval, status: "pending" } },
  ]);

  const rows = Object.fromEntries(
    report.rows.map((row) => [row.sourceId, row]),
  );
  expect(report).toMatchObject({
    status: "review-required",
    counts: { requested: 5, expected: 1, fresh: 1, notEligible: 4 },
  });
  expect(rows[active.sourceId]).toMatchObject({
    status: "fresh",
    latest: { evidenceSha256: observations[0].evidenceSha256 },
  });
  for (const [id, reason] of [
    [wasApproved.sourceId, "approval-not-granted"],
    [wasAllowed.sourceId, "robots-not-allowed"],
    [pending.sourceId, "approval-not-granted"],
    [unregistered.sourceId, "unknown-source"],
  ])
    expect(rows[id]).toMatchObject({
      status: "not-eligible",
      reason,
      latest: null,
    });

  const publicText = JSON.stringify(report);
  expect(publicText).not.toMatch(
    /https?:|sourceUrl|"url"|"approval"|"robots"|"retry"/,
  );
  for (const obs of observations.slice(1)) {
    expect(publicText).not.toContain(obs.policySha256);
    expect(publicText).not.toContain(obs.evidenceSha256);
  }
});

it("reports stale policy, absent and future slices without exposing discarded detail or declaring them fresh", () => {
  const changed = source("changed-policy");
  const printView = source("print-view");
  const later = source("future");
  const absent = source("absent");
  const previewOption = "fixture-operator-preview-only";
  const observations = [
    pinned(changed),
    {
      ...pinned(printView),
      sourceUrl: `${printView.url}?view=${previewOption}`,
    },
    { ...pinned(later), availableOn: "2027-02-16T12:00:00.001Z" },
  ];
  const report = summarizeSourceCoverage(
    review([changed, printView, later, absent], observations, "partial"),
    [
      { ...changed, minIntervalSeconds: changed.minIntervalSeconds + 60 },
      printView,
      later,
      absent,
    ],
  );
  const rows = Object.fromEntries(
    report.rows.map((row) => [row.sourceId, row]),
  );
  expect(report).toMatchObject({
    status: "review-required",
    visibility: "partial",
    counts: { fresh: 0, held: 2, notVisible: 2, ignoredAfterCutoff: 1 },
  });
  expect(rows[changed.sourceId]).toMatchObject({
    status: "held",
    reason: "observation-policy-mismatch",
    latest: null,
  });
  expect(rows[printView.sourceId]).toMatchObject({
    status: "held",
    reason: "source-identity-mismatch",
    latest: null,
  });
  expect(rows[later.sourceId]).toMatchObject({
    status: "not-visible-in-slice",
    latest: null,
    ignoredAfterCutoff: 1,
  });
  expect(rows[absent.sourceId]).toMatchObject({
    status: "not-visible-in-slice",
    latest: null,
    ignoredAfterCutoff: 0,
  });

  const publicText = JSON.stringify(report);
  expect(publicText).not.toMatch(/https?:|sourceUrl|2027-02-16T12:00:00\.001Z/);
  expect(publicText).not.toContain(previewOption);
  expect(publicText).not.toContain(observations[0].policySha256);
  for (const obs of observations)
    expect(publicText).not.toContain(obs.evidenceSha256);
});
