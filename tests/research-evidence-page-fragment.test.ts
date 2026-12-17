import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  compareResearchEvidence,
  type EvidenceSnapshot,
} from "../pipeline/research/compare.ts";

// The filing shape is intentional. The document, issuer, and content are
// fictional, and the comparator never opens the URL.
const documentUrl = "https://filing.example.invalid/fixture-annual-report.pdf";
const claim = { metric: "revenue", year: 2026 } as const;
const proof = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

function snapshot(
  fragment = "#page=24",
  mode: "filing" | "synthetic" = "filing",
): EvidenceSnapshot {
  return {
    schemaVersion: 1,
    scope: { companyId: "fictional-filing-fixture", mode, basis: "Standalone" },
    report: {
      mode,
      status: "answered",
      claims: [
        {
          ...claim,
          status: "verified",
          reason: "matched_reviewed_cell",
          amount: { raw: 100, unit: "INR lakh", crore: 1 },
          citation: {
            sourceId: "invented-filing-source",
            kind: mode === "filing" ? "official-filing" : "synthetic",
            sha256: proof("Fictional source content"),
            url: mode === "filing" ? documentUrl + fragment : null,
            pdfPage: 24,
            printedPage: "12",
            header: "2025-26",
            row: "Fixture revenue",
          },
        },
      ],
      trace: [{ stage: "route", outcome: "fixture" }],
      boundary: "Entirely fictional local test data.",
    },
  };
}

function compare(prior: EvidenceSnapshot, current: EvidenceSnapshot) {
  const priorJson = JSON.stringify(prior);
  return compareResearchEvidence({
    priorJson,
    priorSha256: proof(priorJson),
    currentJson: JSON.stringify(current),
  });
}

describe("physical filing page in a recorded permalink", () => {
  it("accepts the recorded physical page despite a different printed label, and keeps bare links document-only", () => {
    const pinned = snapshot();
    const bare = snapshot("");
    for (const receipt of [pinned, bare, snapshot("", "synthetic")]) {
      expect(compare(receipt, receipt)).toMatchObject({
        status: "unchanged",
        issues: [],
        humanReviewRequired: false,
      });
    }
    expect(compare(pinned, bare).issues).toEqual([
      { ...claim, code: "source_locator_changed", fields: ["url"] },
    ]);
  });

  it("holds a pinned prior using the printed label as its URL page even when current bytes match", () => {
    const wrong = snapshot("#page=12");
    const result = compare(wrong, wrong);
    expect(result).toEqual({
      status: "review_required",
      humanReviewRequired: true,
      priorSnapshotSha256: proof(JSON.stringify(wrong)),
      currentSnapshotSha256: null,
      issues: [{ ...claim, code: "prior_citation_pdf_page_mismatch" }],
    });
    expect(JSON.stringify(result)).not.toContain(documentUrl);
  });

  it.each(["#page=12", "#page=024", "#view=Fit", "#page=24&zoom=100"])(
    "routes an inconsistent or noncanonical current target %s to review",
    (fragment) => {
      const wrong = snapshot(fragment);
      const result = compare(snapshot(), wrong);
      expect(result).toMatchObject({
        status: "review_required",
        humanReviewRequired: true,
        currentSnapshotSha256: proof(JSON.stringify(wrong)),
        issues: [
          { ...claim, code: "citation_pdf_page_mismatch" },
          { ...claim, code: "source_locator_changed", fields: ["url"] },
        ],
      });
      expect(JSON.stringify(result)).not.toContain(documentUrl);
    },
  );

  it("keeps the earlier exact-byte pin and fiscal-year checks ahead of baseline page checking", () => {
    const wrongYearAndPage = snapshot("#page=12");
    wrongYearAndPage.report.claims[0].citation!.header = "2024-25";
    expect(compare(wrongYearAndPage, wrongYearAndPage).issues).toEqual([
      { ...claim, code: "prior_citation_fiscal_year_mismatch" },
    ]);
    expect(compare(snapshot(), wrongYearAndPage).issues).toEqual([
      { ...claim, code: "citation_fiscal_year_mismatch" },
      { ...claim, code: "citation_pdf_page_mismatch" },
      { ...claim, code: "source_locator_changed", fields: ["url", "header"] },
    ]);
    expect(
      compareResearchEvidence({
        priorJson: JSON.stringify(wrongYearAndPage),
        priorSha256: proof(JSON.stringify(snapshot())),
        currentJson: JSON.stringify(snapshot()),
      }).issues,
    ).toEqual([{ code: "prior_snapshot_hash_mismatch" }]);
  });

  it("does not invent a page complaint when an abstention has no citation", () => {
    const abstained = snapshot();
    abstained.report.status = "abstained";
    abstained.report.claims = [
      { ...claim, status: "abstained", reason: "missing_local_filing" },
    ];
    expect(compare(abstained, abstained).issues).toEqual([
      {
        ...claim,
        code: "current_claim_unverified",
        currentStatus: "abstained",
        currentReason: "missing_local_filing",
      },
    ]);
  });
});
