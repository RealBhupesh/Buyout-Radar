import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SourceLineage } from "../apps/web/components/source-lineage";
import { assessEvidenceLineage } from "../pipeline/sourcing/evidence-lineage";

const asOf = "2026-12-17T00:00:00Z";
const fixture = {
  schemaVersion: 1,
  subject: "artifact",
  origin: "synthetic-fixture",
  scopeId: "fictional-scope",
  artifactSha256: "a".repeat(64),
  availableOn: null,
} as const;
const artifact = { ...fixture, origin: "operator-artifact" } as const;
const replay = {
  schemaVersion: 1,
  subject: "source-capture",
  origin: "offline-replay",
  scopeId: "fictional-scope",
  sourceId: "fictional-archive",
  companyId: "fictional-issuer",
  sourceUrl: "https://issuer.example.test/results.html",
  artifactSha256: "a".repeat(64),
  excerptSha256: "b".repeat(64),
  policySha256: "c".repeat(64),
  receiptSha256: "d".repeat(64),
  capturedOn: "2026-12-16T09:00:00Z",
  availableOn: "2026-12-16T11:00:00Z",
} as const;

function render(lineage: ReturnType<typeof assessEvidenceLineage>) {
  return renderToStaticMarkup(createElement(SourceLineage, { lineage }));
}

const cases = [
  [fixture, "Fictional fixture", "test the workflow"],
  [
    artifact,
    "Explicitly supplied artifact",
    "Compare the supplied artifact and its stated reference",
  ],
  [
    replay,
    "Offline replay",
    "Inspect the saved capture and its paired receipt",
  ],
] as const;

describe("source lineage read-only presentation", () => {
  it.each(cases)(
    "renders a bounded origin and useful action for %o",
    (known, label, action) => {
      const lineage = assessEvidenceLineage(
        { ...known },
        { purpose: "offline-review", asOf, expected: known },
      );
      expect(lineage.status).toBe("offline-review-only");
      const html = render(lineage);
      expect(html).toContain('role="group" aria-label="Evidence lineage"');
      expect(html).toContain(`<strong>${label}</strong>`);
      expect(html).toContain("For offline review only.");
      expect(html).toContain(action);
      expect(html).toContain(
        "does not authenticate a publisher, confirm live retrieval, or approve the evidence for use",
      );
      expect(html).not.toMatch(
        /issuer\.example\.test|\b[a-f0-9]{64}\b|<a\s|<button|<input/,
      );
    },
  );

  it("distinguishes missing lineage from a mismatched artifact", () => {
    const context = {
      purpose: "offline-review",
      asOf,
      expected: replay,
    } as const;
    const missing = assessEvidenceLineage(undefined, context);
    const mismatch = assessEvidenceLineage(
      { ...replay, artifactSha256: "f".repeat(64) },
      context,
    );
    expect(missing.status).toBe("held");
    expect(mismatch.status).toBe("held");
    expect(render(missing)).toContain("Lineage unknown");
    expect(render(mismatch)).toContain("Lineage held");
    expect(render(mismatch)).toContain(
      "Compare the evidence fingerprint and dates with the expected local record",
    );
    expect(render(mismatch)).not.toContain("<strong>Offline replay</strong>");
  });

  it("suggests an explicit later cutoff without rendering future evidence", () => {
    const lineage = assessEvidenceLineage(
      { ...replay },
      {
        purpose: "offline-review",
        asOf: "2026-12-16T10:00:00Z",
        expected: replay,
      },
    );
    expect(lineage.status).toBe("held");
    const html = render(lineage);
    expect(html).toContain(
      "Review a later cutoff separately. Do not backdate availability.",
    );
    expect(html).not.toContain(replay.availableOn);
  });

  it("does not present a self-asserted attestation as evidence lineage", () => {
    const forged = {
      ...replay,
      publisherSignatureVerified: true,
      signer: "asserted-example-signer",
    };
    const lineage = assessEvidenceLineage(forged, {
      purpose: "offline-review",
      asOf,
      expected: replay,
    });
    expect(lineage.status).toBe("held");
    const html = render(lineage);
    expect(html).toContain("Lineage held");
    expect(html).not.toMatch(
      /For offline review only|asserted-example-signer|publisherSignatureVerified/,
    );
  });

  it("holds a bounded replay for real-pilot use without advertising a verified origin", () => {
    const lineage = assessEvidenceLineage(
      { ...replay },
      { purpose: "real-pilot", asOf, expected: replay },
    );
    expect(lineage.status).toBe("held");
    const html = render(lineage);
    expect(html).toContain("Lineage held");
    expect(html).toContain(
      "Get independent evidence review before using this in a real pilot",
    );
    expect(html).not.toMatch(
      /<strong>Offline replay<\/strong>|issuer\.example\.test|<a\s|<button/,
    );
  });
});
