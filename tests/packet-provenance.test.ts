import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createPacketSourceValidator,
  validatePacketSource,
  type PacketSourceContext,
} from "../pipeline/sourcing/packet-provenance";

const synthetic: PacketSourceContext = { mode: "synthetic", allowedHosts: [] };
const filing: PacketSourceContext = {
  mode: "filing",
  allowedHosts: ["issuer.example"],
};
const hash = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const excerpt = "FY2026: ₹5 crore.\r\nDeuxième\u0301 ligne.";
const original = {
  sourceId: "example-board-notice",
  kind: "primary",
  title: "Fictional issuer notice",
  url: null,
  excerpt,
  sha256: hash(excerpt),
  publishedOn: "2026-12-17",
};
const filingSource = {
  ...original,
  url: "https://issuer.example/filing.pdf#page=2",
  publishedOn: "2026-12-17T08:30:00Z",
};

describe("offline source provenance", () => {
  it("verifies the exact UTF-8 excerpt, including Unicode and CRLF, and normalizes synthetic dates", () => {
    expect(validatePacketSource(original, synthetic)).toEqual({
      ok: true,
      source: { ...original, publishedOn: "2026-12-17T00:00:00.000Z" },
    });
    expect(
      validatePacketSource(
        { ...original, excerpt: excerpt.replace("\r\n", "\n") },
        synthetic,
      ),
    ).toEqual({ ok: false, reason: "source-fingerprint-mismatch" });
    expect(
      validatePacketSource(
        { ...original, excerpt: excerpt.normalize("NFC") },
        synthetic,
      ),
    ).toEqual({ ok: false, reason: "source-fingerprint-mismatch" });
  });

  it("accepts only the canonical data fields, without executing a getter", () => {
    let fired = false;
    const accessor = {
      ...original,
      get title() {
        fired = true;
        return "unsafe storage";
      },
    };
    const { excerpt: _missing, ...incomplete } = original;
    for (const row of [
      null,
      [],
      incomplete,
      Object.create(original),
      accessor,
      { ...original, sourcePath: "/not/an/input" },
      { ...original, [Symbol("extra")]: 1 },
    ]) {
      expect(validatePacketSource(row, synthetic)).toEqual({
        ok: false,
        reason: "invalid-source-shape",
      });
    }
    expect(fired).toBe(false);
  });

  it.each([
    ["sourceId", " Example ", "invalid-source-id"],
    ["sourceId", "example-notice\n", "invalid-source-id"],
    ["sourceId", "a".repeat(71), "invalid-source-id"],
    ["sourceId", "issuer.example", "invalid-source-id"],
    ["kind", "verified", "invalid-source-kind"],
    ["title", "Résumé".repeat(23), "invalid-source-title"],
    ["title", "First line\nSecond line", "invalid-source-title"],
    ["title", "only spaces    ".replace(/[a-z]/g, " "), "invalid-source-title"],
    ["excerpt", "\uD800", "invalid-source-excerpt"],
    ["excerpt", "nonprinting\u0000record", "invalid-source-excerpt"],
    ["excerpt", "₹".repeat(1366), "invalid-source-excerpt"],
    ["sha256", original.sha256.toUpperCase(), "invalid-source-fingerprint"],
    ["sha256", "0".repeat(64) + "\n", "invalid-source-fingerprint"],
    ["sha256", "0".repeat(64), "source-fingerprint-mismatch"],
    ["publishedOn", "2026-02-29", "invalid-publication-time"],
    ["publishedOn", "2026-12-17\n", "invalid-publication-time"],
    ["publishedOn", "2026-12-17T24:00:00Z", "invalid-publication-time"],
    ["publishedOn", "2026-12-17T08:30:00+05:30", "invalid-publication-time"],
    ["publishedOn", "2026-12-17T08:30:00", "invalid-publication-time"],
    ["url", "https://issuer.example/filing.pdf", "invalid-source-url"],
  ])(
    "rejects bad %s without echoing supplied content",
    (key, value, reason) => {
      expect(
        validatePacketSource({ ...original, [key]: value }, synthetic),
      ).toEqual({ ok: false, reason });
    },
  );

  it("accepts exactly 4096 UTF-8 bytes and leap-day time where valid", () => {
    const bounded = "₹".repeat(1365) + "x";
    const result = validatePacketSource(
      {
        ...original,
        excerpt: bounded,
        sha256: hash(bounded),
        publishedOn: "2024-02-29T12:34:56.7Z",
      },
      synthetic,
    );
    expect(result).toMatchObject({
      ok: true,
      source: { excerpt: bounded, publishedOn: "2024-02-29T12:34:56.700Z" },
    });
  });

  it("requires an actual UTC time and a separate exact host for filing mode", () => {
    expect(validatePacketSource(filingSource, filing)).toEqual({
      ok: true,
      source: { ...filingSource, publishedOn: "2026-12-17T08:30:00.000Z" },
    });
    expect(
      validatePacketSource(
        { ...filingSource, publishedOn: "2026-12-17" },
        filing,
      ),
    ).toEqual({ ok: false, reason: "invalid-publication-time" });
    expect(
      validatePacketSource(filingSource, { ...filing, allowedHosts: [] }),
    ).toEqual({ ok: false, reason: "invalid-context" });
    expect(
      validatePacketSource(filingSource, {
        ...filing,
        allowedHosts: ["*.example"],
      }),
    ).toEqual({ ok: false, reason: "invalid-context" });
    expect(
      validatePacketSource(filingSource, {
        ...filing,
        allowedHosts: Array.from(
          { length: 9 },
          (_, i) => "issuer" + i + ".example",
        ),
      }),
    ).toEqual({ ok: false, reason: "invalid-context" });
  });

  it.each([
    "http://issuer.example/report.pdf",
    "https://issuer.example:443/report.pdf",
    "https://example-person@issuer.example/report.pdf",
    "https://issuer.example/report.pdf?",
    "https://issuer.example/report.pdf?opaque=value",
    "https://issuer.example/report.pdf#opaque",
    "https://issuer.example:8443/report.pdf",
    "https://issuer.example/report.pdf\n",
    "https://issuer.example/some/../report.pdf",
    "https://issuer.example/some/%2e%2e/report.pdf",
    "https://issuer.example/report%QZ.pdf",
    "https://issuer.example./report.pdf",
    "https://127.0.0.1/report.pdf",
    "https://localhost/report.pdf",
    "https://issuer.example\\report.pdf",
  ])("rejects unsupported URL syntax before host checking: %s", (url) => {
    expect(validatePacketSource({ ...filingSource, url }, filing)).toEqual({
      ok: false,
      reason: "invalid-source-url",
    });
  });

  it.each([
    "sub.issuer.example",
    "issuer.example.invalid",
    "different.example",
  ])(
    "does not inherit trust from an allowed host or similarly named host: %s",
    (host) => {
      expect(
        validatePacketSource(
          { ...filingSource, url: "https://" + host + "/report.pdf" },
          filing,
        ),
      ).toEqual({ ok: false, reason: "unapproved-source-host" });
    },
  );

  it("keeps domain comparison exact and case-insensitive for the citation URL only", () => {
    expect(
      validatePacketSource(
        { ...filingSource, url: "https://Issuer.Example/report.pdf" },
        filing,
      ),
    ).toMatchObject({
      ok: true,
      source: { url: "https://issuer.example/report.pdf" },
    });
  });

  it("snapshots operator host policy once per packet without sharing it across packets", () => {
    const context = {
      mode: "filing" as const,
      allowedHosts: ["issuer.example"],
    };
    const validateFirstPacket = createPacketSourceValidator(context);
    context.allowedHosts[0] = "other.example";
    const validateSecondPacket = createPacketSourceValidator(context);
    expect(validateFirstPacket(filingSource)).toMatchObject({ ok: true });
    expect(validateSecondPacket(filingSource)).toEqual({
      ok: false,
      reason: "unapproved-source-host",
    });
    expect(
      validateFirstPacket({
        ...filingSource,
        url: "https://other.example/report.pdf",
      }),
    ).toEqual({ ok: false, reason: "unapproved-source-host" });
  });

  it("refuses a sparse allowlist rather than treating holes as trusted hosts", () => {
    expect(
      createPacketSourceValidator({
        mode: "filing",
        allowedHosts: new Array<string>(1),
      })(filingSource),
    ).toEqual({ ok: false, reason: "invalid-context" });
  });
});
