import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";

function run(input: string | undefined, ...args: string[]) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "pipeline/research-review.ts", ...args],
    { encoding: "utf8", timeout: 10_000, input },
  );
  if (result.error) throw result.error;
  return result;
}

it("replays the exact pinned evidence while withholding an under-supported model", () => {
  const captured = run(undefined, "record");
  expect(captured.status).toBe(0);
  const saved = JSON.parse(captured.stdout);
  expect(saved.scope).toEqual({
    companyId: "fixture-foundry",
    mode: "synthetic",
    basis: "Standalone",
  });
  const pin = createHash("sha256").update(captured.stdout).digest("hex");
  const review = run(captured.stdout, "review", "--prior-sha256=" + pin);
  expect(review.status).toBe(3);
  const result = JSON.parse(review.stdout);
  expect(result).toMatchObject({
    status: "review_required",
    comparison: { status: "unchanged", humanReviewRequired: false },
    snapshotSha256: pin,
    modelRun: false,
    admission: { status: "abstained", base: null },
  });
  expect(
    result.admission.included.map((claim: { metric: string }) => claim.metric),
  ).toEqual(["revenue", "pat"]);
  expect(result.admission.missing).toHaveLength(12);
  expect(result.fiscalYearEnd).toBe("2026-03-31");
  const modified = run(
    captured.stdout + " ",
    "review",
    "--prior-sha256=" + pin,
  );
  expect(modified.status).toBe(3);
  expect(JSON.parse(modified.stdout).comparison).toMatchObject({
    status: "review_required",
    issues: [{ code: "prior_snapshot_hash_mismatch" }],
  });
}, 25_000);

it("reports a recorded locator difference even where the amount stayed the same", () => {
  const captured = run(undefined, "record");
  expect(captured.status).toBe(0);
  const alternate = JSON.parse(captured.stdout);
  alternate.report.claims[0].citation.pdfPage = 2;
  const prior = JSON.stringify(alternate);
  const pin = createHash("sha256").update(prior).digest("hex");
  const review = run(prior, "review", "--prior-sha256=" + pin);
  expect(review.status).toBe(3);
  const result = JSON.parse(review.stdout);
  expect(result.comparison).toMatchObject({
    status: "review_required",
    issues: [{ code: "source_locator_changed", fields: ["pdfPage"] }],
  });
  expect(result.admission.base).toBeNull();
  expect(result.modelRun).toBe(false);
}, 20_000);

it("routes a pinned filing receipt with an inconsistent PDF deep link to review", () => {
  const receipt = JSON.parse(
    readFileSync("docs/examples/shanthi-evidence-receipt.json", "utf8"),
  );
  const { metric, year, citation } = receipt.report.claims[0];
  const wrongLink = new URL(citation.url);
  wrongLink.hash = "page=" + (citation.pdfPage + 1);
  citation.url = wrongLink.href;

  const raw = JSON.stringify(receipt);
  const pin = createHash("sha256").update(raw).digest("hex");
  const review = run(raw, "review", "--filing", "--prior-sha256=" + pin);
  expect(review.status).toBe(3);
  expect(JSON.parse(review.stdout)).toMatchObject({
    status: "review_required",
    modelRun: false,
    comparison: {
      status: "review_required",
      currentSnapshotSha256: null,
      issues: [{ code: "prior_citation_pdf_page_mismatch", metric, year }],
    },
  });
}, 20_000);

it("routes a pinned receipt citing the same source cell for two metrics to review", () => {
  const receipt = JSON.parse(
    readFileSync("docs/examples/shanthi-evidence-receipt.json", "utf8"),
  );
  const [revenue, pat] = receipt.report.claims;
  pat.citation = { ...revenue.citation };
  const raw = JSON.stringify(receipt);
  const pin = createHash("sha256").update(raw).digest("hex");
  const review = run(raw, "review", "--filing", "--prior-sha256=" + pin);
  expect(review.status).toBe(3);
  expect(JSON.parse(review.stdout)).toMatchObject({
    status: "review_required",
    modelRun: false,
    comparison: {
      status: "review_required",
      currentSnapshotSha256: null,
      issues: [
        { code: "prior_citation_cell_reused", metric: "pat", year: 2025 },
        { code: "prior_citation_cell_reused", metric: "revenue", year: 2025 },
      ],
    },
  });
}, 20_000);

it("pins the documented public replay example to these exact UTF-8 bytes", () => {
  const raw = readFileSync("docs/examples/shanthi-evidence-receipt.json");
  expect(createHash("sha256").update(raw).digest("hex")).toBe(
    "413fdbeaa14ab8d0618c78b51d401677112e506f1f3ff50ecbed04f16a7ad62b",
  );
  const snapshot = JSON.parse(raw.toString("utf8"));
  expect(snapshot.scope).toEqual({
    companyId: "pilot-shanthi-gears",
    mode: "filing",
    basis: "Standalone",
  });
  for (const observed of snapshot.report.claims) {
    expect(observed).toMatchObject({
      status: "verified",
      citation: { pdfPage: 24 },
    });
  }
});
