import { describe, expect, it, vi } from "vitest";
import { readFilingCell } from "../pipeline/research/table";
import { runResearchWorkflow } from "../pipeline/research/workflow";

const request = {
  mode: "synthetic",
  companyId: "fixture-foundry",
  basis: "Standalone",
  years: [2025, 2026],
  metrics: ["revenue", "pat"],
};
const official = {
  ...request,
  mode: "filing",
  companyId: "pilot-shanthi-gears",
};

describe("bounded filing research workflow", () => {
  it("plans and cites all requested facts in the offline synthetic demo", async () => {
    const loadFiling = vi.fn();
    const result = await runResearchWorkflow(request, { loadFiling });
    expect(loadFiling).not.toHaveBeenCalled();
    expect(result.status).toBe("answered");
    expect(result.boundary).toMatch(/synthetic/i);
    expect(result.trace).toEqual([
      { stage: "plan", outcome: "bounded_claim_set", count: 4 },
      { stage: "discover", outcome: "approved_source_found", count: 1 },
      { stage: "inspect", outcome: "synthetic_table_loaded" },
      { stage: "route", outcome: "answered", count: 4 },
    ]);
    expect(result.claims).toMatchObject([
      { metric: "revenue", year: 2025, amount: { crore: 100 } },
      { metric: "pat", year: 2025, amount: { crore: 7 } },
      {
        metric: "revenue",
        year: 2026,
        amount: { raw: 12345.67, unit: "INR lakh", crore: 123.4567 },
        citation: { kind: "synthetic", url: null, header: "2025-26" },
      },
      { metric: "pat", year: 2026, amount: { raw: -250.5, crore: -2.505 } },
    ]);
    for (const claim of result.claims)
      expect(claim.citation?.sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("routes an amount from the wrong fiscal column for review even if it occurs on the same page", async () => {
    const result = await runResearchWorkflow({
      ...request,
      companyId: "fixture-disagreement",
    });
    expect(result.status).toBe("review");
    expect(result.claims[2]).toMatchObject({
      year: 2026,
      metric: "revenue",
      status: "review",
      reason: "reviewed_amount_disagrees",
      citation: { header: "2025-26" },
    });
    expect(result.claims[2]).not.toHaveProperty("amount");
    expect(
      result.claims.filter((claim) => claim.status === "verified"),
    ).toHaveLength(3);
  });

  it("returns partial coverage without inventing an unlisted year", async () => {
    const result = await runResearchWorkflow({
      ...request,
      years: [2024, 2025],
    });
    expect(result.status).toBe("partial");
    expect(result.claims[0]).toMatchObject({
      status: "abstained",
      reason: "period_not_in_manifest",
    });
    expect(result.claims[0]).not.toHaveProperty("amount");
  });

  it.each([
    { ...request, metrics: ["revenue", "revenue"] },
    { ...request, years: [2026, 2026] },
    { ...request, years: [2019, 2020, 2021, 2022, 2023, 2024] },
    { ...request, metrics: ["ebitda"] },
    { ...official, url: "https://example.org/unreviewed" },
    { ...official, years: ["2026"] },
  ])(
    "rejects malformed or unbounded input %j before consulting a loader",
    async (input) => {
      const loadFiling = vi.fn();
      const result = await runResearchWorkflow(input, { loadFiling });
      expect(result.status).toBe("invalid-request");
      expect(result.claims).toEqual([]);
      expect(loadFiling).not.toHaveBeenCalled();
    },
  );

  it.each([
    { ...official, companyId: "fixture-foundry" },
    { ...official, companyId: "pilot-racl-geartech" },
    { ...official, basis: "Consolidated" },
    { ...official, years: [2021] },
  ])(
    "does not load sources outside the approved company/basis/year scope",
    async (input) => {
      const loadFiling = vi.fn();
      const result = await runResearchWorkflow(input, { loadFiling });
      expect(result.status).toBe("abstained");
      expect(result.claims.every((claim) => claim.amount === undefined)).toBe(
        true,
      );
      expect(loadFiling).not.toHaveBeenCalled();
    },
  );

  it("does not relabel manifest-only numbers as newly verified if there is no local file", async () => {
    const result = await runResearchWorkflow(official);
    expect(result.status).toBe("abstained");
    expect(result.claims[0]).toMatchObject({ reason: "missing_local_filing" });
    expect(result.claims[0]).not.toHaveProperty("amount");
  });

  it("loads only the fixed source once and routes changed bytes to review", async () => {
    const loadFiling = vi.fn(async () => new Uint8Array([1, 2, 3]));
    const result = await runResearchWorkflow(official, { loadFiling });
    expect(loadFiling).toHaveBeenCalledExactlyOnceWith("shanthi-2026");
    expect(result.status).toBe("review");
    expect(result.claims[0]).toMatchObject({
      reason: "filing_fingerprint_mismatch",
    });
    expect(result.claims[0]).not.toHaveProperty("amount");
  });

  it("bounds file size and never reports loader messages", async () => {
    const tooLarge = await runResearchWorkflow(official, {
      loadFiling: async () => new Uint8Array(25_000_001),
    });
    expect(tooLarge.claims[0].reason).toBe("filing_exceeds_limit");

    const failed = await runResearchWorkflow(official, {
      loadFiling: async () => {
        throw new Error("operator-private failure detail");
      },
    });
    expect(failed.claims[0].reason).toBe("filing_unavailable");
    expect(JSON.stringify(failed)).not.toContain("operator-private");
  });
});

describe("strict filing-year column matching", () => {
  const page = [
    "10 YEAR FINANCIAL HIGHLIGHTS",
    "(₹ Crores)",
    "Particulars\t2025-26\t2024-25\t2023-24",
    "OPERATING RESULTS",
    "Revenue (Excluding excise duty)\t50.5\t60.0\t70.0",
    "Profit before Tax (PBT)\t35.0\t40.0\t45.0",
    "Profit after Tax (PAT)\t(25.5)\t30.0\t31",
    "SOURCES AND APPLICATION",
  ].join("\n");
  it("chooses the exact year and label, not a nearby profit item or first number", () => {
    expect(readFilingCell(page, 2025, "pat")).toMatchObject({
      amount: 30,
      header: "2024-25",
    });
    expect(readFilingCell(page, 2026, "pat")).toMatchObject({
      amount: -25.5,
      unit: "INR crore",
    });
    expect(readFilingCell(page, 2024, "revenue")?.amount).toBe(70);
  });
  it.each([
    page.replace("2024-25", "2025-26"),
    page.replace("2024-25", "2024-26"),
    page.replace("(₹ Crores)", "(USD millions)"),
    page.replace("OPERATING RESULTS", "CASH FLOW"),
    page.replace("SOURCES AND APPLICATION", "UNSUPPORTED FOOTER"),
    page.replace("(₹ Crores)", "(₹ Crores)\n(₹ Lakhs)"),
    page.replace("50.5\t60.0", "50.5"),
    page.replace("50.5", "5,0.5"),
    page.replace("50.5", "5e1"),
    page.replace("Revenue (Excluding excise duty)", "Other income"),
    page.replace(
      "SOURCES AND APPLICATION",
      "Revenue (Excluding excise duty)\t99\t99\t99\nSOURCES AND APPLICATION",
    ),
  ])("fails closed on wrong or ambiguous page structure %#", (text) => {
    expect(readFilingCell(text, 2026, "revenue")).toBeNull();
  });
});
