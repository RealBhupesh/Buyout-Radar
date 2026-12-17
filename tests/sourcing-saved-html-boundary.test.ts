import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCorporateHtml } from "../pipeline/sourcing/corporate-html.ts";

const allowedHost = "exchange.example.test";
const sourceUrl = `https://${allowedHost}/notices/fixture-foundry.html`;
const policy = { allowedHosts: [allowedHost] };
const publication = "2026-12-11T09:30:00.000Z";
const fetchedOn = "2026-12-17T07:00:00.000Z";
const publishedParagraph =
  "Fixture Foundry announced a strategic review of its distribution business.";

function page(
  extra = "",
  date = `<time itemprop="datePublished" datetime="${publication}">11 December 2026</time>`,
) {
  return `<!DOCTYPE html><html><head><title>Fixture Foundry announcement</title></head><body><main><article><h1>Fixture Foundry notice</h1>${date}<p>${publishedParagraph}</p>${extra}</article></main></body></html>`;
}

const sha256 = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

function parse(html: string, url = sourceUrl) {
  return parseCorporateHtml(
    { sourceUrl: url, html, kind: "press-release", fetchedOn },
    policy,
  );
}

function refuse(result: ReturnType<typeof parse>, code: string) {
  expect(result.status).toBe("invalid");
  expect(result.warnings.map((warning) => warning.code)).toContain(code);
  expect(result.source).toBeNull();
  expect(result.passages).toEqual([]);
  expect(result.facts).toEqual([]);
}

afterEach(() => vi.unstubAllGlobals());

describe("saved public HTML boundaries", () => {
  it("pins the original saved HTML and the separately bounded visible evidence", () => {
    const original = page();
    const first = parse(original);
    const withTrailingNewline = parse(original + "\n");
    expect(first.status).toBe("parsed");
    expect(first.source).toMatchObject({
      url: sourceUrl,
      sha256: sha256(original),
      publishedOn: "2026-12-11",
      publishedAt: publication,
      fetchedOn,
    });
    expect(withTrailingNewline.source?.sha256).toBe(sha256(original + "\n"));
    expect(withTrailingNewline.source?.sha256).not.toBe(first.source?.sha256);
    expect(first.passages).toHaveLength(1);
    expect(first.passages[0]).toMatchObject({
      excerpt: publishedParagraph,
      excerptSha256: sha256(publishedParagraph),
      locator: {
        kind: "passage",
        container: "article",
        paragraphIndex: 1,
        heading: "Fixture Foundry notice",
      },
    });
    expect(withTrailingNewline.passages).toEqual([
      { ...first.passages[0], source: withTrailingNewline.source },
    ]);
  });

  it("requires an exact operator-approved source host and does not broaden accepted URL shapes", () => {
    expect(parse(page()).source?.url).toBe(sourceUrl);
    refuse(
      parse(
        page(),
        "https://archive.exchange.example.test/notices/fixture-foundry.html",
      ),
      "unapproved-source-url",
    );
    refuse(parse(page(), `${sourceUrl}?view=print`), "unapproved-source-url");
    refuse(
      parse(page(), `https://${allowedHost}:443/notices/fixture-foundry.html`),
      "unapproved-source-url",
    );
    expect(
      parseCorporateHtml(
        { sourceUrl, html: page(), kind: "press-release" },
        { allowedHosts: [] },
      ).status,
    ).toBe("invalid");
  });

  it("applies the byte ceiling to real UTF-8 content, before accepting any records", () => {
    const exact = page(
      `<!--${"a".repeat(512 * 1024 - Buffer.byteLength(page("<!---->")))}-->`,
    );
    expect(Buffer.byteLength(exact, "utf8")).toBe(512 * 1024);
    expect(parse(exact).status).toBe("parsed");
    const payload = page(`<!--${"é".repeat(256 * 1024)}-->`);
    expect(payload.length).toBeLessThan(512 * 1024);
    expect(Buffer.byteLength(payload, "utf8")).toBeGreaterThan(512 * 1024);
    refuse(parse(payload), "html-too-large");
  });

  it("refuses oversized node count and deep layout below the byte ceiling without partial evidence", () => {
    const broad = page("<span>Fixture layout</span>".repeat(15_001));
    const deep = page(
      "<div>".repeat(65) + "Fixture layout" + "</div>".repeat(65),
    );
    for (const html of [broad, deep]) {
      expect(Buffer.byteLength(html)).toBeLessThan(512 * 1024);
      refuse(parse(html), "unsupported-html-structure");
    }
  });

  it("does not fetch page resources or promote non-rendered element text to evidence", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const resource = "https://assets.example.test/figure.png";
    const withInertContent = page(`
      <img src="${resource}" alt="Illustration">
      <script type="application/json">{"caption":"Fixture script metadata"}</script>
      <template><p>Fixture template text</p></template>
      <noscript><p>Fixture fallback text</p></noscript>
      <iframe src="${resource}"><p>Fixture framed text</p></iframe>
      <svg><desc>Fixture diagram description</desc></svg>
      <style>/* Fixture stylesheet note */</style>
    `).replace(
      "</head>",
      `<base href="https://assets.example.test/"><link rel="canonical" href="https://assets.example.test/notice"></head>`,
    );
    const output = parse(withInertContent);
    expect(output.status).toBe("parsed");
    expect(fetch).not.toHaveBeenCalled();
    expect(output.source?.url).toBe(sourceUrl);
    expect(output.passages).toHaveLength(1);
    expect(output.passages[0].excerpt).toBe(publishedParagraph);
    expect(output.facts).toEqual([]);
    expect(JSON.stringify(output)).not.toMatch(
      /assets\.example|template text|fallback text|framed text|script metadata|diagram description|stylesheet note/,
    );
  });

  it("requires review for absent publication evidence rather than substituting a saved timestamp", () => {
    for (const date of [
      "",
      `<time itemprop="dateModified" datetime="${publication}">Updated 11 December 2026</time>`,
    ]) {
      const result = parse(page("", date));
      expect(result.status).toBe("review");
      expect(result.source).toMatchObject({
        url: sourceUrl,
        fetchedOn,
        publishedOn: null,
        publishedAt: null,
      });
      expect(result.facts).toEqual([]);
      expect(result.warnings.length).toBeGreaterThan(0);
    }
  });

  it("withholds oversized fields and caps the evidence list instead of silently treating it as complete", () => {
    const overlongTitle = "é".repeat(91);
    const overlongExcerpt = "A".repeat(641);
    const saved = page(
      `<p>${overlongExcerpt}</p>` +
        Array.from(
          { length: 42 },
          (_, i) => `<p>Fixture observation ${i + 1}.</p>`,
        ).join(""),
    ).replace("Fixture Foundry announcement", overlongTitle);
    const output = parse(saved);
    expect(output.status).toBe("review");
    expect(output.source?.title).toBeNull();
    expect(output.passages).toHaveLength(40);
    expect(
      output.passages.some((item) => item.excerpt === overlongExcerpt),
    ).toBe(false);
    expect(output.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "unsupported-title-size",
        "unsupported-passage-size",
        "passage-limit",
      ]),
    );
  });

  it("flags a supplied capture time earlier than publication instead of trusting its chronology", () => {
    const earlier = "2026-12-10T07:00:00.000Z";
    const output = parseCorporateHtml(
      { sourceUrl, html: page(), kind: "press-release", fetchedOn: earlier },
      policy,
    );
    expect(output.status).toBe("review");
    expect(output.warnings.map((warning) => warning.code)).toContain(
      "fetch-before-publication",
    );
    expect(output.source).toMatchObject({
      publishedAt: publication,
      fetchedOn: earlier,
    });
  });
});
