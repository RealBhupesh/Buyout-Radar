import { describe, expect, it } from "vitest";
import {
  assessEvidenceLineage,
  type ArtifactLineage,
  type EvidenceLineageContext,
  type EvidenceLineageRecord,
  type OfflineReplayLineage,
  type OperatorSourceArtifactLineage,
} from "../pipeline/sourcing/evidence-lineage";

const asOf = "2026-12-17T00:00:00Z";
const scopeId = "fictional-scope";
const artifact: ArtifactLineage = {
  schemaVersion: 1,
  subject: "artifact",
  origin: "synthetic-fixture",
  scopeId,
  artifactSha256: "a".repeat(64),
  availableOn: null,
};
const replay: OfflineReplayLineage = {
  schemaVersion: 1,
  subject: "source-capture",
  origin: "offline-replay",
  scopeId,
  sourceId: "archived-notice",
  companyId: "fictional-issuer",
  sourceUrl: "https://issuer.example.test/opaque-collection-path/notice.html",
  artifactSha256: "a".repeat(64),
  excerptSha256: "b".repeat(64),
  policySha256: "c".repeat(64),
  receiptSha256: "d".repeat(64),
  capturedOn: "2026-12-16T09:00:00Z",
  availableOn: "2026-12-16T11:00:00Z",
};
function context(
  expected: EvidenceLineageRecord,
  overrides: Partial<EvidenceLineageContext> = {},
): EvidenceLineageContext {
  return { purpose: "offline-review", asOf, expected, ...overrides };
}

describe("fail-closed offline evidence lineage", () => {
  it("labels fixture and operator artifact separately without inventing availability", () => {
    const operator: ArtifactLineage = {
      ...artifact,
      origin: "operator-artifact",
    };
    for (const [entry, reason] of [
      [artifact, "fixture-not-source-evidence"],
      [operator, "operator-artifact-not-authenticated"],
    ] as const) {
      const report = assessEvidenceLineage(entry, context(entry));
      expect(report).toMatchObject({
        schemaVersion: 1,
        purpose: "offline-review",
        status: "offline-review-only",
        reason,
        origin: entry.origin,
        asOf: "2026-12-17T00:00:00.000Z",
        binding: {
          subject: "artifact",
          artifactSha256: entry.artifactSha256,
          availableOn: null,
        },
        authenticity: "not-verified",
        realPilotEligible: false,
      });
    }
  });

  it("binds receipt and policy separately from artifact and excerpt and never echoes retrieval coordinates", () => {
    const ready = assessEvidenceLineage(
      replay,
      context({ ...replay, capturedOn: "2026-12-16T09:00:00.000Z" }),
    );
    expect(ready).toMatchObject({
      status: "offline-review-only",
      reason: "replay-not-authenticated",
      origin: "offline-replay",
      binding: {
        scopeId,
        sourceId: replay.sourceId,
        companyId: replay.companyId,
        artifactSha256: replay.artifactSha256,
        excerptSha256: replay.excerptSha256,
        policySha256: replay.policySha256,
        receiptSha256: replay.receiptSha256,
        capturedOn: "2026-12-16T09:00:00.000Z",
        availableOn: "2026-12-16T11:00:00.000Z",
      },
      realPilotEligible: false,
      authenticity: "not-verified",
    });
    expect(JSON.stringify(ready)).not.toContain(replay.sourceUrl);
    expect(JSON.stringify(ready)).not.toContain("opaque-collection-path");
  });

  it("compares all normalized fields to independently supplied expected metadata", () => {
    for (const mutation of [
      { ...replay, scopeId: "new-scope" },
      { ...replay, sourceId: "source-other" },
      { ...replay, companyId: "other-issuer" },
      { ...replay, sourceUrl: "https://issuer.example.test/other.html" },
      { ...replay, artifactSha256: "e".repeat(64) },
      { ...replay, excerptSha256: "e".repeat(64) },
      { ...replay, policySha256: "e".repeat(64) },
      { ...replay, receiptSha256: "e".repeat(64) },
      { ...replay, availableOn: "2026-12-16T10:00:00Z" },
      { ...replay, origin: "operator-artifact" },
    ])
      expect(assessEvidenceLineage(mutation, context(replay))).toMatchObject({
        status: "held",
        reason: "lineage-binding-mismatch",
        origin: "unknown",
        binding: null,
        realPilotEligible: false,
      });
  });

  it("does not accept relabeled fixtures, unverifiable assertions, or unknown legacy rows", () => {
    const claims = [
      null,
      undefined,
      { ...artifact, verified: true },
      { ...replay, origin: "independently-attested" },
      { ...replay, signature: "self-asserted-proof" },
      { ...replay, receiptSha256: null },
      { ...replay, artifactSha256: replay.artifactSha256.slice(1) + "\\n" },
      { ...replay, availableOn: "2026-12-16" },
    ];
    for (const claim of claims) {
      const verdict = assessEvidenceLineage(claim, context(replay));
      expect(verdict).toMatchObject({
        status: "held",
        origin: "unknown",
        binding: null,
        authenticity: "not-verified",
      });
      expect(verdict.reason).toBe(
        claim == null ? "lineage-missing" : "invalid-lineage",
      );
    }
  });

  it("holds every real attempt without reading actor, signature, or credential assertions", () => {
    let inspected = false;
    const fake = {
      get subject() {
        inspected = true;
        throw Error("Do not inspect a purported attestation");
      },
    };
    for (const claim of [
      null,
      artifact,
      replay,
      { verified: true, signature: "self-issued" },
      fake,
    ]) {
      expect(
        assessEvidenceLineage(
          claim,
          context(replay, { purpose: "real-pilot" }),
        ),
      ).toMatchObject({
        status: "held",
        reason: "independent-verification-unavailable",
        purpose: "real-pilot",
        origin: "unknown",
        binding: null,
        authenticity: "not-verified",
        realPilotEligible: false,
      });
    }
    expect(inspected).toBe(false);
  });

  it("requires explicit UTC and never promotes a source beyond the selected cutoff", () => {
    expect(
      assessEvidenceLineage(
        replay,
        context(replay, { asOf: "2026-12-16T11:00:00Z" }),
      ).status,
    ).toBe("offline-review-only");
    expect(
      assessEvidenceLineage(
        replay,
        context(replay, { asOf: "2026-12-16T10:59:59.999Z" }),
      ),
    ).toMatchObject({
      status: "held",
      reason: "after-cutoff",
      origin: "unknown",
      binding: null,
    });
    const inconsistent = { ...replay, availableOn: "2026-12-16T08:59:59Z" };
    expect(assessEvidenceLineage(inconsistent, context(replay)).reason).toBe(
      "invalid-lineage",
    );
    expect(
      assessEvidenceLineage(
        replay,
        context(replay, { asOf: "2026-12-16T11:00:00+00:00" }),
      ).reason,
    ).toBe("invalid-expectation");
  });

  it("allows exactly identified operator source metadata without fabricating capture/approval times", () => {
    const known: OperatorSourceArtifactLineage = {
      ...replay,
      origin: "operator-artifact",
      sourceUrl: null,
      policySha256: null,
      receiptSha256: null,
      capturedOn: null,
    };
    const verdict = assessEvidenceLineage(known, context(known));
    expect(verdict).toMatchObject({
      status: "offline-review-only",
      reason: "operator-artifact-not-authenticated",
      binding: {
        subject: "source-capture",
        capturedOn: null,
        receiptSha256: null,
        policySha256: null,
      },
      authenticity: "not-verified",
      realPilotEligible: false,
    });
    expect(
      assessEvidenceLineage({ ...known, availableOn: null }, context(known))
        .reason,
    ).toBe("invalid-lineage");
  });

  it("rejects accessors and unsupported URL metadata without disclosure", () => {
    let accessed = false;
    const fake = {
      ...replay,
      get artifactSha256() {
        accessed = true;
        return replay.artifactSha256;
      },
    };
    expect(assessEvidenceLineage(fake, context(replay)).reason).toBe(
      "invalid-lineage",
    );
    expect(accessed).toBe(false);
    const secret = {
      ...replay,
      sourceUrl: replay.sourceUrl + "?opaque=should-not-appear",
    };
    const denied = assessEvidenceLineage(secret, context(replay));
    expect(denied.reason).toBe("invalid-lineage");
    expect(JSON.stringify(denied)).not.toContain("should-not-appear");
  });
});
