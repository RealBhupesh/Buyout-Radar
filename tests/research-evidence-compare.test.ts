import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compareResearchEvidence,
  type EvidenceSnapshot,
} from "../pipeline/research/compare";
import { runResearchWorkflow } from "../pipeline/research/workflow";

const scope = {
  companyId: "fixture-foundry",
  mode: "synthetic",
  basis: "Standalone",
} as const;
const sha = (json: string) =>
  createHash("sha256").update(json, "utf8").digest("hex");

async function snapshot(years: number[] = [2026]): Promise<EvidenceSnapshot> {
  return {
    schemaVersion: 1,
    scope,
    report: await runResearchWorkflow({
      ...scope,
      years,
      metrics: ["revenue"],
    }),
  };
}

function compare(prior: EvidenceSnapshot, current: EvidenceSnapshot) {
  const priorJson = JSON.stringify(prior);
  return compareResearchEvidence({
    priorJson,
    priorSha256: sha(priorJson),
    currentJson: JSON.stringify(current),
  });
}

describe("read-only evidence drift against an exact pinned report", () => {
  it("accepts unchanged verified facts independently of order and timestamps outside the proof", async () => {
    const prior = await snapshot([2025, 2026]);
    const current = structuredClone(prior);
    current.report.claims.reverse();
    const result = compare(prior, current);
    expect(result).toMatchObject({
      status: "unchanged",
      humanReviewRequired: false,
      issues: [],
    });
    expect(result.currentSnapshotSha256).not.toBe(result.priorSnapshotSha256);
    expect(prior.report.claims[0].year).toBe(2025);
  });

  it("rejects even a whitespace-only baseline change before considering current evidence", async () => {
    const priorJson = JSON.stringify(await snapshot());
    const result = compareResearchEvidence({
      priorJson: priorJson + "\n",
      priorSha256: sha(priorJson),
      currentJson: priorJson,
    });
    expect(result).toMatchObject({
      status: "review_required",
      humanReviewRequired: true,
      currentSnapshotSha256: null,
      issues: [{ code: "prior_snapshot_hash_mismatch" }],
    });
  });

  it("routes a changed cited source fingerprint even if amount and locator agree", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.report.claims[0].citation!.sha256 = "a".repeat(64);
    expect(compare(prior, current)).toMatchObject({
      humanReviewRequired: true,
      issues: [{ code: "source_hash_changed", metric: "revenue", year: 2026 }],
    });
  });

  it("separately identifies changes to source locator and printed or PDF page", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    Object.assign(current.report.claims[0].citation!, {
      sourceId: "synthetic-reissue",
      pdfPage: 2,
      printedPage: "synthetic page 2",
      row: "Restated revenue",
    });
    const change = compare(prior, current);
    expect(change.issues).toEqual([
      {
        code: "source_locator_changed",
        metric: "revenue",
        year: 2026,
        fields: ["sourceId", "pdfPage", "printedPage", "row"],
      },
    ]);
  });

  it("cannot treat moving the identical amount to another fiscal year as unchanged", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    const moved = current.report.claims[0];
    moved.year = 2025;
    moved.citation!.header = "2024-25";
    expect(moved.amount).toEqual(prior.report.claims[0].amount);
    const change = compare(prior, current);
    expect(change.humanReviewRequired).toBe(true);
    expect(change.issues).toEqual([
      {
        code: "fiscal_year_scope_changed",
        metric: "revenue",
        priorYears: [2026],
        currentYears: [2025],
      },
      { code: "claim_added", metric: "revenue", year: 2025 },
      { code: "claim_missing", metric: "revenue", year: 2026 },
    ]);
  });

  it("detects a citation header moved to the wrong year even when the report still claims verification", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.report.claims[0].citation!.header = "2024-25";
    expect(compare(prior, current).issues).toEqual([
      { code: "citation_fiscal_year_mismatch", metric: "revenue", year: 2026 },
      {
        code: "source_locator_changed",
        fields: ["header"],
        metric: "revenue",
        year: 2026,
      },
    ]);
    expect(compare(current, prior).issues[0].code).toBe(
      "prior_citation_fiscal_year_mismatch",
    );
  });

  it("requires official receipt link fragments to match the recorded PDF page", () => {
    const priorJson = readFileSync(
      "docs/examples/shanthi-evidence-receipt.json",
      "utf8",
    );
    const pinned = {
      priorJson,
      priorSha256: sha(priorJson),
      currentJson: priorJson,
    };
    expect(compareResearchEvidence(pinned).status).toBe("unchanged");

    const wrongPage: EvidenceSnapshot = JSON.parse(priorJson);
    const claim = wrongPage.report.claims[0];
    const { metric, year } = claim;
    const citation = claim.citation!;
    const wrongLink = new URL(citation.url!);
    wrongLink.hash = "page=" + (citation.pdfPage + 1);
    citation.url = wrongLink.href;

    expect(
      compareResearchEvidence({
        ...pinned,
        currentJson: JSON.stringify(wrongPage),
      }),
    ).toMatchObject({
      humanReviewRequired: true,
      issues: [
        { code: "citation_pdf_page_mismatch", metric, year },
        { code: "source_locator_changed", fields: ["url"], metric, year },
      ],
    });
    // A digest binds exact bytes, but cannot make an inconsistent link valid.
    expect(compare(wrongPage, wrongPage)).toMatchObject({
      humanReviewRequired: true,
      currentSnapshotSha256: null,
      issues: [{ code: "prior_citation_pdf_page_mismatch", metric, year }],
    });

    wrongLink.hash = "";
    citation.url = wrongLink.href;
    expect(compare(wrongPage, wrongPage).status).toBe("unchanged");
  });

  it("rejects one verified source cell reused across metrics even under a valid pin", () => {
    const raw = readFileSync(
      "docs/examples/shanthi-evidence-receipt.json",
      "utf8",
    );
    const before: EvidenceSnapshot = JSON.parse(raw);
    const after = structuredClone(before);
    const revenue = after.report.claims.find(
      ({ year, metric }) => year === 2026 && metric === "revenue",
    )!;
    const pat = after.report.claims.find(
      ({ year, metric }) => year === 2026 && metric === "pat",
    )!;
    pat.citation = {
      ...revenue.citation!,
      sourceId: "another-alias-for-the-same-bytes",
      row: "  " + revenue.citation!.row.replaceAll(" ", "  ") + "  ",
      header: revenue.citation!.header.replace("-", "–"),
    };

    const duplicateCellClaims = [
      { metric: "pat", year: 2026 },
      { metric: "revenue", year: 2026 },
    ];
    expect(compare(before, before).status).toBe("unchanged");
    expect(
      compare(before, after).issues.filter(
        ({ code }) => code === "citation_cell_reused",
      ),
    ).toEqual(
      duplicateCellClaims.map((claim) => ({
        ...claim,
        code: "citation_cell_reused",
      })),
    );
    expect(compare(after, after)).toMatchObject({
      status: "review_required",
      humanReviewRequired: true,
      currentSnapshotSha256: null,
      issues: duplicateCellClaims.map((claim) => ({
        ...claim,
        code: "prior_citation_cell_reused",
      })),
    });
  });

  it("allows the same filing and row across fiscal columns, and aliases that do not reuse a cell", () => {
    const prior: EvidenceSnapshot = JSON.parse(
      readFileSync("docs/examples/shanthi-evidence-receipt.json", "utf8"),
    );
    const aliased = structuredClone(prior);
    const claim = aliased.report.claims[0];
    claim.citation!.sourceId = "another-name-for-the-same-filing";
    expect(compare(aliased, aliased).issues).toEqual([]);
    expect(compare(prior, aliased).issues).toEqual([
      {
        code: "source_locator_changed",
        metric: claim.metric,
        year: claim.year,
        fields: ["sourceId"],
      },
    ]);
  });

  it("routes a later source mismatch and verification regression without exposing a number", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.report.status = "review";
    current.report.claims[0] = {
      year: 2026,
      metric: "revenue",
      status: "review",
      reason: "filing_fingerprint_mismatch",
    };
    const change = compare(prior, current);
    expect(change.humanReviewRequired).toBe(true);
    expect(change.issues.map((issue) => issue.code)).toEqual([
      "report_status_changed",
      "current_source_hash_mismatch",
      "verification_status_changed",
      "verification_reason_changed",
      "source_locator_changed",
    ]);
    expect(JSON.stringify(change.issues)).not.toContain("12345.67");
  });

  it("does not clear human review merely because two abstentions agree", async () => {
    const prior = await snapshot([2021]);
    expect(compare(prior, prior)).toMatchObject({
      humanReviewRequired: true,
      issues: [
        { code: "current_claim_unverified", currentStatus: "abstained" },
      ],
    });
  });

  it("isolates company and reporting basis even with the same amount or fingerprint", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.scope.companyId = "fixture-other";
    current.scope.basis = "Consolidated";
    expect(compare(prior, current).issues).toEqual([
      { code: "scope_changed", fields: ["companyId", "basis"] },
    ]);
  });

  it("isolates the real versus synthetic mode even under equal scoped amounts", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.scope.mode = "filing";
    current.report.mode = "filing";
    current.report.claims[0].citation!.kind = "official-filing";
    current.report.claims[0].citation!.url =
      "https://example.test/synthetic-testing-only.pdf#page=1";
    expect(compare(prior, current).issues).toEqual([
      { code: "scope_changed", fields: ["mode"] },
    ]);
  });

  it("detects a revised amount even on the same pinned source/page", async () => {
    const prior = await snapshot();
    const current = structuredClone(prior);
    current.report.claims[0].amount = {
      raw: 14000,
      crore: 140,
      unit: "INR lakh",
    };
    expect(compare(prior, current).issues).toEqual([
      {
        code: "amount_changed",
        fields: ["raw", "crore"],
        metric: "revenue",
        year: 2026,
      },
    ]);
  });

  it("rejects missing pins, malformed JSON, oversize snapshots, duplicate claims and inconsistent statuses", async () => {
    expect(compareResearchEvidence(null).issues[0].code).toBe(
      "invalid_prior_pin",
    );
    const prior = await snapshot();
    const priorJson = JSON.stringify(prior);
    const priorSha256 = sha(priorJson);
    expect(
      compareResearchEvidence({
        priorJson,
        priorSha256: "",
        currentJson: priorJson,
      }).issues[0].code,
    ).toBe("invalid_prior_pin");
    expect(
      compareResearchEvidence({
        priorJson: "{}0",
        priorSha256: sha("{}0"),
        currentJson: priorJson,
      }).issues[0].code,
    ).toBe("invalid_prior_snapshot");
    expect(
      compareResearchEvidence({
        priorJson,
        priorSha256,
        currentJson: "₹".repeat(44_000),
      }).issues[0].code,
    ).toBe("invalid_current_snapshot");
    const duplicate = structuredClone(prior);
    duplicate.report.claims.push(duplicate.report.claims[0]);
    expect(compare(prior, duplicate).issues[0].code).toBe(
      "invalid_current_snapshot",
    );
    const mixed = structuredClone(prior);
    mixed.report.status = "abstained";
    expect(compare(prior, mixed).issues[0].code).toBe(
      "invalid_current_snapshot",
    );
  });
});
