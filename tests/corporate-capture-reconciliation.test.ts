import { describe, expect, it } from "vitest";
import fixture from "../packages/engine/fixtures/corporate-captures.json";
import { compareCapturedFinancialFacts } from "../pipeline/sourcing/compare-corporate-captures";
import {
  parseCorporateHtml,
  type CorporateHtmlInput,
} from "../pipeline/sourcing/corporate-html";
import { prepareCorporatePacketWitness } from "../pipeline/sourcing/corporate-packet-witness";

const scope = {
  basis: "Standalone",
  periodEnd: "2026-09-30",
  durationMonths: 3,
  metrics: ["revenue-from-operations", "profit-before-tax"],
} as const;
const approved = {
  allowedHosts: ["nsearchives.nseindia.com", "www.shanthigears.com"],
};
const samples = fixture.captures.map(({ id, input }) => ({
  captureId: id,
  report: parseCorporateHtml(input as CorporateHtmlInput, approved),
}));
const issuer = { allowedHosts: ["issuer.invalid"] };
const passage = (when: string): CorporateHtmlInput => ({
  sourceUrl: "https://issuer.invalid/disclosures/statement",
  kind: "press-release",
  html:
    '<html><head><title>Fictional company press statement</title><meta property="article:published_time" content="' +
    when +
    '"></head><body><article><h1>Statement</h1><p>The board did not approve a sale and has not launched a strategic review.</p></article></body></html>',
  fetchedOn: "2026-12-18T11:00:00Z",
});

describe("reconstructed source reconciliation", () => {
  it("agrees only on exact quarter, basis, metric and equivalent original units", () => {
    expect(samples.map(({ report }) => report.status)).toEqual([
      "parsed",
      "parsed",
      "parsed",
    ]);
    const result = compareCapturedFinancialFacts(scope, samples.slice(0, 2));
    expect(result.status).toBe("consistent");
    expect(result.groups.map(({ amountCrore }) => amountCrore)).toEqual([
      127.99, 20.21,
    ]);
    expect(result.groups[0].observations.map((x) => x.raw)).toEqual([
      "12,799",
      "12,799",
    ]);
    expect(
      samples[1].report.facts.map((x) => x.amount.normalizedCrore),
    ).toEqual(expect.arrayContaining([243.48, 131.91]));
  });

  it("keeps the prose summary separate and withholds a consolidated result", () => {
    const result = compareCapturedFinancialFacts(scope, samples);
    expect(result.status).toBe("review");
    expect(result.issues).toContain("narrative-comparison-needs-review");
    expect(result.groups.map(({ amountCrore }) => amountCrore)).toEqual([
      null,
      null,
    ]);
    expect(samples[2].report.facts).toEqual([]);
    expect(samples[2].report.passages[0].text).toContain("INR 127.98 crore");
    expect(samples[2].report.passages[0].text).toContain("INR 20.20 crore");
    expect(samples[2].report.source?.publishedAt).toBeNull();
    expect(samples[2].report.source?.fetchedOn).toBeNull();
  });

  it("does not count a duplicated capture of one document as corroboration", () => {
    const duplicate = {
      captureId: "duplicate-results",
      report: samples[0].report,
    };
    const actual = compareCapturedFinancialFacts(scope, [
      samples[0],
      duplicate,
    ]);
    expect(actual.status).toBe("review");
    expect(actual.groups.every((x) => x.status === "single-source")).toBe(true);
    expect(actual.groups.every((x) => x.amountCrore === null)).toBe(true);
  });

  it("routes exact differing table amounts to review, never ordinary score drift", () => {
    const input = fixture.captures[1].input as CorporateHtmlInput;
    const report = parseCorporateHtml(
      { ...input, html: input.html.replace("12,799", "12,798") },
      approved,
    );
    const result = compareCapturedFinancialFacts(scope, [
      samples[0],
      { captureId: "changed", report },
    ]);
    expect(result.status).toBe("review");
    expect(result.groups[0].status).toBe("disagree");
    expect(result.groups[0].observations.map((x) => x.normalizedCrore)).toEqual(
      [127.99, 127.98],
    );
    expect(result.groups[0].amountCrore).toBeNull();
  });
});

describe("explicit source-witness handoff", () => {
  it("keeps an explicitly selected, pinned negated excerpt but emits no event", () => {
    const input = passage("2026-12-18T10:00:00Z");
    const report = parseCorporateHtml(input, issuer);
    const checked = prepareCorporatePacketWitness(
      input,
      { kind: "passage", index: 0 },
      {
        sourceId: "issuer-statement",
        evidenceKind: "primary",
        expectedCaptureSha256: report.source!.sha256,
        allowedHosts: issuer.allowedHosts,
      },
    );
    expect(checked.status).toBe("needs-event-review");
    if (checked.status !== "needs-event-review")
      throw Error("expected witness");
    expect(checked.source.excerpt).toContain("did not approve a sale");
    expect(checked.source.sha256).toBe(report.passages[0].excerptSha256);
    expect(checked.evidence.captureSha256).toBe(report.source!.sha256);
    expect(Object.keys(checked.source)).not.toContain("availableOn");
    expect(Object.keys(checked)).not.toContain("observation");
  });

  it("does not accept a mutable parsed report instead of the actual capture", () => {
    const input = passage("2026-12-18T10:00:00Z");
    const report = parseCorporateHtml(input, issuer);
    const pin = report.source!.sha256;
    report.passages[0].excerpt = "The board approved a sale.";
    expect(
      prepareCorporatePacketWitness(
        report as unknown as CorporateHtmlInput,
        { kind: "passage", index: 0 },
        {
          sourceId: "issuer-statement",
          evidenceKind: "primary",
          expectedCaptureSha256: pin,
          allowedHosts: issuer.allowedHosts,
        },
      ),
    ).toEqual({ status: "blocked", issue: "capture-review-required" });
  });

  it("abstains on a date-only source, pin mismatch or unapproved host", () => {
    const source = passage("2026-12-18");
    const policy = {
      sourceId: "issuer-statement",
      evidenceKind: "primary",
      expectedCaptureSha256: parseCorporateHtml(source, issuer).source!.sha256,
      allowedHosts: issuer.allowedHosts,
    } as const;
    const pick = { kind: "passage", index: 0 } as const;
    expect(prepareCorporatePacketWitness(source, pick, policy)).toEqual({
      status: "blocked",
      issue: "explicit-publication-time-required",
    });
    const timed = passage("2026-12-18T10:00:00Z");
    expect(prepareCorporatePacketWitness(timed, pick, policy)).toEqual({
      status: "blocked",
      issue: "wrong-capture-fingerprint",
    });
    expect(
      prepareCorporatePacketWitness(timed, pick, {
        ...policy,
        expectedCaptureSha256: parseCorporateHtml(timed, issuer).source!.sha256,
        allowedHosts: ["different.invalid"],
      }),
    ).toEqual({
      status: "blocked",
      issue: "capture-review-required",
    });
  });
});
