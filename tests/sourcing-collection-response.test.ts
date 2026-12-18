import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { parseCorporateHtml } from "../pipeline/sourcing/corporate-html.ts";
import { validateOfflineCollectionResponse } from "../pipeline/sourcing/collection-response.ts";

const sourceUrl = "https://exchange.example.test/notices/fixture-foundry.html";
const fetchedOn = "2026-12-17T07:00:00.000Z";
const expected = { sourceUrl, fetchedOn };
const html =
  '\uFEFF<!doctype html>\r\n<html><head><title>Fixture Foundry · résumé</title></head><body><main><article><time itemprop="datePublished" datetime="2026-12-16T06:00:00Z">16 Dec 2026</time><p>Fixture Foundry announced a strategic review.</p></article></main></body></html>';

function delivered(overrides: Record<string, unknown> = {}) {
  return {
    kind: "delivered",
    sourceUrl,
    fetchedOn,
    status: 200,
    contentType: 'TEXT/HTML; charset="UTF-8"',
    body: Buffer.from(html, "utf8"),
    robots: "allowed",
    redirected: false,
    authenticated: false,
    ...overrides,
  };
}

const check = (overrides: Record<string, unknown>) =>
  validateOfflineCollectionResponse(expected, delivered(overrides));

describe("offline collection response validation", () => {
  it("preserves the exact byte view including BOM, CRLF and multibyte content, matching the saved parser digest", () => {
    const full = Buffer.from(`a${html}z`, "utf8");
    const view = full.subarray(1, -1);
    const result = check({ body: view });
    expect(result).toEqual({
      status: "accepted",
      sourceUrl,
      fetchedOn,
      contentType: "text/html",
      bodyText: html,
      sha256: createHash("sha256").update(view).digest("hex"),
      byteCount: view.byteLength,
    });
    if (result.status !== "accepted") throw new Error(result.reason);
    const parsed = parseCorporateHtml(
      {
        sourceUrl: result.sourceUrl,
        fetchedOn: result.fetchedOn,
        html: result.bodyText,
        kind: "press-release",
      },
      { allowedHosts: ["exchange.example.test"] },
    );
    expect(parsed.status).toBe("parsed");
    expect(parsed.source?.sha256).toBe(result.sha256);
  });

  it("blocks unapproved gates or mismatched final URL without retaining received values", () => {
    for (const [input, reason] of [
      [{ robots: "denied" }, "robots-not-approved"],
      [{ robots: "unknown" }, "robots-not-approved"],
      [{ redirected: true }, "redirect-not-allowed"],
      [{ authenticated: true }, "authentication-not-allowed"],
      [
        { sourceUrl: "https://exchange.example.test/notices/other.html" },
        "source-url-mismatch",
      ],
      [{ fetchedOn: "2026-12-17T07:00:01.000Z" }, "capture-time-mismatch"],
      [{ status: 304 }, "unsupported-status"],
      [{ status: "200" }, "unsupported-status"],
      [{ contentType: "text/plain" }, "unsupported-content-type"],
      [
        { contentType: "text/html; charset=iso-8859-1" },
        "unsupported-content-type",
      ],
      [
        { contentType: "text/html; charset=utf-8; profile=print" },
        "unsupported-content-type",
      ],
    ] as const)
      expect(check(input)).toEqual({ status: "held", reason });
  });

  it("requires a canonical expected public-source URL shape and immutable explicit timestamp", () => {
    for (const url of [
      "http://exchange.example.test/notices/fixture-foundry.html",
      "https://exchange.example.test:443/notices/fixture-foundry.html",
      `${sourceUrl}?view=print`,
      `${sourceUrl}#announcements`,
      "https://exchange.example.test/notices/../fixture-foundry.html",
    ]) {
      expect(
        validateOfflineCollectionResponse(
          { ...expected, sourceUrl: url },
          delivered({ sourceUrl: url }),
        ),
      ).toEqual({ status: "held", reason: "invalid-expectation" });
    }
    for (const time of [
      "2026-12-17",
      "2026-12-17T07:00:00Z",
      "2026-02-30T07:00:00.000Z",
    ]) {
      expect(
        validateOfflineCollectionResponse(
          { ...expected, fetchedOn: time },
          delivered({ fetchedOn: time }),
        ),
      ).toEqual({ status: "held", reason: "invalid-expectation" });
    }
  });

  it("enforces the actual byte ceiling before receiving an accepted body", () => {
    const exact = Buffer.alloc(512 * 1024, 97);
    const outcome = check({ body: exact, contentType: "text/html" });
    expect(outcome.status).toBe("accepted");
    if (outcome.status !== "accepted") throw new Error(outcome.reason);
    expect(outcome.byteCount).toBe(exact.length);
    expect(check({ body: Buffer.alloc(exact.length + 1, 97) })).toEqual({
      status: "held",
      reason: "body-too-large",
    });
  });

  it("rejects invalid UTF-8, empty or shared-memory bodies rather than substituting content", () => {
    expect(check({ body: Uint8Array.of(0xc3, 0x28) })).toEqual({
      status: "held",
      reason: "invalid-utf8",
    });
    for (const body of [
      new Uint8Array(),
      Buffer.from(" \r\n"),
      new Uint8Array(new SharedArrayBuffer(4)),
      html,
      [65],
    ]) {
      expect(check({ body })).toEqual({
        status: "held",
        reason: "invalid-body",
      });
    }
  });

  it("accepts only precise synthetic hold reasons and does not echo unknown receipt data", () => {
    for (const reason of ["unavailable", "timeout", "permission-denied"]) {
      expect(
        validateOfflineCollectionResponse(expected, { kind: "held", reason }),
      ).toEqual({ status: "held", reason });
    }
    expect(
      validateOfflineCollectionResponse(expected, {
        kind: "held",
        reason: "fixture detail",
      }),
    ).toEqual({ status: "held", reason: "invalid-response" });
    expect(check({ additionalNote: "fixture detail" })).toEqual({
      status: "held",
      reason: "invalid-response",
    });
  });

  it("does not read inherited properties or invoke receipt getters", () => {
    const value = delivered();
    const getter = vi.fn(() => Buffer.from(html));
    Object.defineProperty(value, "body", { enumerable: true, get: getter });
    expect(validateOfflineCollectionResponse(expected, value)).toEqual({
      status: "held",
      reason: "invalid-response",
    });
    expect(getter).not.toHaveBeenCalled();
    expect(
      validateOfflineCollectionResponse(expected, Object.create(delivered())),
    ).toEqual({ status: "held", reason: "invalid-response" });
  });
});
