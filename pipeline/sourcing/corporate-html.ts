import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

export interface CorporateHtmlInput {
  sourceUrl: string;
  html: string;
  kind: "financial-table" | "press-release";
  fetchedOn?: string | null;
}
export interface CorporateHtmlOptions {
  allowedHosts: readonly string[];
}
export interface CorporateSource {
  url: string;
  title: string | null;
  publishedOn: string | null;
  /** Only present for an explicitly dated timestamp with offset or UTC. */
  publishedAt: string | null;
  fetchedOn: string | null;
  /** The exact supplied UTF-8 HTML, not the canonical excerpt. */
  sha256: string;
}
type Metric =
  | "revenue-from-operations"
  | "total-income"
  | "profit-before-tax"
  | "profit-after-tax";
type Basis = "Standalone" | "Consolidated";
type Unit = "INR lakh" | "INR crore";
type Months = 3 | 6 | 9 | 12;
type TableLocator = {
  kind: "table-cell";
  /** One-based in the saved document and logical table grid. */
  tableIndex: number;
  rowIndex: number;
  columnIndex: number;
  header: string;
  section: string;
  tableId: string | null;
};
export interface CorporateFact {
  metric: Metric;
  basis: Basis | null;
  period: { end: string; durationMonths: Months };
  amount: { raw: string; value: number; unit: Unit; normalizedCrore: number };
  locator: TableLocator;
  source: CorporateSource;
  /** Canonical excerpt from the named cells; not a literal byte slice. */
  excerpt: string;
  excerptSha256: string;
}
export interface CorporatePassage {
  locator: {
    kind: "passage";
    container: "article" | "main";
    paragraphIndex: number;
    heading: string | null;
  };
  text: string;
  source: CorporateSource;
  excerpt: string;
  excerptSha256: string;
}
export interface CorporateHtmlReport {
  status: "parsed" | "review" | "invalid";
  source: CorporateSource | null;
  facts: CorporateFact[];
  passages: CorporatePassage[];
  warnings: { code: string; locator: string | null }[];
  boundary: string;
}

const maxHtmlBytes = 512 * 1024;
const maxNodes = 15000;
const maxDepth = 64;
const boundary =
  "Offline extraction from supplied HTML. Hashes pin those bytes and canonical excerpts; they do not authenticate a filing, confirm interpretation, establish historical availability, or show a company is for sale.";
const sha = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const trim = (s: string) => s.replace(/\s+/gu, " ").trim();
const exactHost = (s: unknown): s is string =>
  typeof s === "string" &&
  s.length <= 253 &&
  s.trim() === s &&
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(
    s,
  );

function approvedUrl(input: unknown, options: CorporateHtmlOptions) {
  if (
    !Array.isArray(options?.allowedHosts) ||
    !options.allowedHosts.length ||
    options.allowedHosts.length > 8 ||
    !options.allowedHosts.every(exactHost) ||
    typeof input !== "string" ||
    input.length > 1024 ||
    /[^\x21-\x7e]|\\|%(?![0-9a-fA-F]{2})/.test(input)
  )
    return false;
  const parts = /^https:\/\/([A-Za-z0-9.-]+)(\/[^?#]*)?$/.exec(input);
  if (!parts || !exactHost(parts[1])) return false;
  const host = parts[1].toLowerCase();
  if (!options.allowedHosts.some((s) => s.toLowerCase() === host)) return false;
  try {
    const url = new URL(input);
    return url.hostname === host && url.pathname === (parts[2] ?? "/");
  } catch {
    return false;
  }
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  thinsp: " ",
  ndash: "–",
  mdash: "—",
  minus: "−",
  rupee: "₹",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
};
function decode(s: string) {
  return s.replace(
    /&(?:#([0-9]{1,8})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,15}));/g,
    (match, dec, hex, name) => {
      if (name) return Object.hasOwn(entities, name) ? entities[name] : match;
      const n = dec ? Number(dec) : Number.parseInt(hex, 16);
      return n > 0 && n < 0x110000 && !(n >= 0xd800 && n <= 0xdfff)
        ? String.fromCodePoint(n)
        : match;
    },
  );
}

type Node = {
  tag: string;
  attrs: Map<string, string | null>;
  children: (Node | string)[];
  hidden: boolean;
};
const rawText = new Set(["script", "style", "iframe", "noscript"]);
const inert = new Set(["template", "svg", "object", "math"]);
const voidTags = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const skipped = new Set([
  "nav",
  "footer",
  "aside",
  "form",
  "button",
  "select",
  "textarea",
]);
function attrs(text: string) {
  const result = new Map<string, string | null>();
  for (const m of text.matchAll(
    /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>\x60=]+)))?/g,
  )) {
    const name = m[1].toLowerCase();
    result.set(
      name,
      result.has(name) ? null : decode(m[2] ?? m[3] ?? m[4] ?? ""),
    );
  }
  return result;
}

/** Scan a tag at a known offset. Quotes cannot end a tag and the header is bounded. */
function tagEnd(html: string, start: number) {
  let quote = "";
  for (let i = start + 1; i < html.length && i - start <= 4096; i++) {
    const c = html[i];
    if (quote) {
      if (c === quote) quote = "";
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === ">") return i + 1;
    else if (c === "<") return null;
  }
  return null;
}

/** Non-rendering markup reader for a reviewed subset, not a browser. */
function markup(html: string): Node | null {
  const root: Node = {
    tag: "root",
    attrs: new Map(),
    children: [],
    hidden: false,
  };
  const stack = [root];
  let n = 1,
    at = 0;
  const closePrevious = (tests: Set<string>, stop: Set<string>) => {
    for (let i = stack.length - 1; i > 0; i--) {
      if (stop.has(stack[i].tag) || inert.has(stack[i].tag)) break;
      if (tests.has(stack[i].tag)) {
        stack.length = i;
        break;
      }
    }
  };
  const tableBoundary = new Set(["table"]);
  const rowBoundary = new Set(["tr", "table"]);
  const sectionTags = new Set(["thead", "tbody", "tfoot"]);
  const cellTags = new Set(["th", "td"]);
  const paragraph = new Set(["p"]);
  const paragraphBoundary = new Set([
    "div",
    "section",
    "article",
    "main",
    "td",
    "th",
    "table",
  ]);
  const closingP = new Set([
    "p",
    "div",
    "section",
    "article",
    "main",
    "table",
    "ul",
    "ol",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
  ]);
  const row = new Set(["tr"]);
  const addText = (value: string) => {
    if (stack.at(-1)!.hidden || !value) return true;
    if (++n > maxNodes) return false;
    stack.at(-1)!.children.push(decode(value));
    return true;
  };
  while (at < html.length) {
    const start = html.indexOf("<", at);
    if (start < 0) {
      if (!addText(html.slice(at))) return null;
      break;
    }
    if (!addText(html.slice(at, start))) return null;
    if (html.startsWith("<!--", start)) {
      const end = html.indexOf("-->", start + 4);
      if (end < 0) return null;
      at = end + 3;
      continue;
    }
    if (html.startsWith("<!", start)) {
      const end = tagEnd(html, start);
      if (!end) return null;
      at = end;
      continue;
    }
    const offset = start + 1 + (html[start + 1] === "/" ? 1 : 0);
    if (!/[a-z]/i.test(html[offset] ?? "")) {
      if (!addText("<")) return null;
      at = start + 1;
      continue;
    }
    const end = tagEnd(html, start);
    if (!end) return null;
    const head = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)>$/.exec(
      html.slice(start, end),
    );
    if (!head) return null;
    at = end;
    const [, close, rawTag, remainder] = head;
    const tag = rawTag.toLowerCase();
    const selfClosing = remainder.trimEnd().endsWith("/");
    if (close) {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === tag) {
          stack.length = i;
          break;
        }
        // A mismatched close outside an inert subtree cannot release its text.
        if (inert.has(stack[i].tag)) break;
      }
      continue;
    }
    if (++n > maxNodes) return null;
    if (rawText.has(tag)) {
      if (selfClosing) return null;
      const closeRaw = new RegExp("</" + tag + "\\s*>", "ig");
      closeRaw.lastIndex = at;
      if (!closeRaw.exec(html)) return null;
      at = closeRaw.lastIndex;
      continue;
    }
    if (selfClosing && inert.has(tag) && tag !== "svg" && tag !== "math")
      return null;
    if (closingP.has(tag)) closePrevious(paragraph, paragraphBoundary);
    if (cellTags.has(tag)) closePrevious(cellTags, rowBoundary);
    if (tag === "tr") closePrevious(row, tableBoundary);
    if (sectionTags.has(tag)) closePrevious(sectionTags, tableBoundary);
    const attributes = attrs(remainder);
    const hidden =
      stack.at(-1)!.hidden ||
      inert.has(tag) ||
      skipped.has(tag) ||
      attributes.has("hidden") ||
      attributes.get("aria-hidden")?.trim().toLowerCase() === "true" ||
      /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)(?:\s*!important)?\s*(?:;|$)/i.test(
        attributes.get("style") ?? "",
      );
    const node: Node = { tag, attrs: attributes, children: [], hidden };
    stack.at(-1)!.children.push(node);
    if (!voidTags.has(tag) && !selfClosing) {
      if (stack.length >= maxDepth + 1) return null;
      stack.push(node);
    }
  }
  if (stack.some((n) => inert.has(n.tag))) return null;
  return root;
}
function nodes(root: Node, tag?: string): Node[] {
  const out: Node[] = [];
  const walk = (n: Node) => {
    if (n.hidden) return;
    if (!tag || n.tag === tag) out.push(n);
    for (const child of n.children) if (typeof child !== "string") walk(child);
  };
  walk(root);
  return out;
}
const block = new Set([
  "br",
  "div",
  "p",
  "li",
  "section",
  "tr",
  "td",
  "th",
  "h1",
  "h2",
  "h3",
  "h4",
]);
function visible(n: Node): string {
  if (n.hidden) return "";
  if (n.tag === "br") return " ";
  return n.children
    .map((c) =>
      typeof c === "string"
        ? c
        : block.has(c.tag)
          ? " " + visible(c) + " "
          : visible(c),
    )
    .join("");
}
const text = (node: Node | undefined) => (node ? trim(visible(node)) : "");

const months = new Map(
  Object.entries({
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  }),
);
function calendar(value: string) {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const numerical = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const dn = /^(\d{1,2}) ([a-z]+)\.? (\d{4})$/i.exec(value);
  const nd = /^([a-z]+)\.? (\d{1,2}),? (\d{4})$/i.exec(value);
  if (iso) [y, m, d] = iso.slice(1).map(Number);
  else if (numerical) [d, m, y] = numerical.slice(1).map(Number);
  else if (dn || nd) {
    const named = dn ? dn[2] : nd![1];
    if (
      !/^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i.test(
        named,
      )
    )
      return null;
    m = months.get(named.toLowerCase().slice(0, 3)) ?? 0;
    d = Number(dn ? dn[1] : nd![2]);
    y = Number((dn ?? nd)![3]);
  } else return null;
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const result =
    String(y) +
    "-" +
    String(m).padStart(2, "0") +
    "-" +
    String(d).padStart(2, "0");
  const checked = new Date(result + "T00:00:00Z");
  return Number.isFinite(checked.getTime()) &&
    checked.toISOString().slice(0, 10) === result
    ? result
    : null;
}
const civilDate =
  /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\.?\s+\d{4}|[A-Za-z]{3,9}\.?\s+\d{1,2},?\s+\d{4})\b/g;
function disclosed(value: string) {
  const clean = trim(value);
  const part =
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(
      clean,
    );
  if (!part) {
    const date = calendar(clean);
    return date ? { date, instant: null } : null;
  }
  const date = calendar(part[1]);
  if (
    !date ||
    Number(part[2]) > 23 ||
    Number(part[3]) > 59 ||
    Number(part[4]) > 59
  )
    return null;
  const time = new Date(clean);
  return Number.isFinite(time.getTime())
    ? { date, instant: time.toISOString() }
    : null;
}
type Warn = (code: string, locator?: string) => void;
const heading = (n: Node) => /^h[1-6]$/.test(n.tag);
const explicitDate =
  /^(?:published(?:\s+on|\s+at)?|date of publication)\s*:?\s+/i;
function publication(all: Node[], warn: Warn) {
  const seen: string[] = [];
  for (const n of all) {
    if (n.tag === "meta") {
      const marker =
        n.attrs.get("property") ??
        n.attrs.get("name") ??
        n.attrs.get("itemprop");
      if (
        marker &&
        ["article:published_time", "datepublished"].includes(
          marker.toLowerCase(),
        )
      )
        seen.push(n.attrs.get("content") ?? "");
    }
    if (n.tag === "time") {
      const value = text(n);
      if (
        n.attrs.get("itemprop")?.toLowerCase() === "datepublished" ||
        explicitDate.test(value)
      )
        seen.push(n.attrs.get("datetime") ?? value.replace(explicitDate, ""));
    }
    if (n.tag === "p") {
      const value = text(n);
      if (explicitDate.test(value)) seen.push(value.replace(explicitDate, ""));
    }
  }
  if (!seen.length) {
    warn("missing-publication-date");
    return { date: null, instant: null };
  }
  const parsed = seen.map(disclosed);
  if (parsed.some((v) => !v)) {
    warn("invalid-publication-date");
    return { date: null, instant: null };
  }
  const valid = parsed.filter((v) => v !== null);
  const dates = new Set(valid.map((v) => v.date));
  const times = new Set(valid.flatMap((v) => (v.instant ? [v.instant] : [])));
  if (dates.size > 1 && times.size === 1 && valid.every((v) => v.instant)) {
    // The exact instant agrees, but the source supplied two civil timestamps
    // across a timezone boundary. Retain the instant, not an invented date.
    warn("ambiguous-publication-civil-date");
    return { date: null, instant: [...times][0] };
  }
  if (dates.size !== 1 || times.size > 1) {
    warn("ambiguous-publication-date");
    return { date: null, instant: null };
  }
  return { date: valid[0].date, instant: [...times][0] ?? null };
}

type Cell = { text: string; cs: number; rs: number };
type GridRow = { header: boolean; values: Cell[] };
function span(n: Node, field: string, max: number) {
  if (!n.attrs.has(field)) return 1;
  const v = n.attrs.get(field);
  return v && /^[1-9]\d{0,2}$/.test(v) && Number(v) <= max ? Number(v) : null;
}
function tableGrid(table: Node) {
  const maxRows = 120,
    maxColumns = 24;
  const rows: { node: Node; head: boolean }[] = [];
  const collect = (el: Node, head: boolean) => {
    if (el.tag === "tr") {
      rows.push({ node: el, head });
      return;
    }
    for (const n of el.children)
      if (typeof n !== "string" && n.tag !== "table")
        collect(n, head || n.tag === "thead");
  };
  collect(table, false);
  if (!rows.length || rows.length > maxRows || nodes(table, "table").length > 1)
    return null;
  const grid: GridRow[] = Array.from({ length: rows.length }, () => ({
    header: false,
    values: [],
  }));
  for (const [index, { node, head }] of rows.entries()) {
    const fields = node.children.filter(
      (c): c is Node =>
        typeof c !== "string" && (c.tag === "th" || c.tag === "td"),
    );
    if (!fields.length) return null;
    grid[index].header = head || fields.every((c) => c.tag === "th");
    let x = 0;
    for (const cell of fields) {
      while (grid[index].values[x]) x++;
      const cs = span(cell, "colspan", maxColumns),
        rs = span(cell, "rowspan", maxRows);
      if (!cs || !rs || x + cs > maxColumns || index + rs > rows.length)
        return null;
      const value = { text: text(cell), cs, rs };
      for (let r = index; r < index + rs; r++)
        for (let j = x; j < x + cs; j++) {
          if (grid[r].values[j]) return null;
          grid[r].values[j] = value;
        }
      x += cs;
    }
  }
  const columns = grid[0].values.length;
  if (
    columns < 2 ||
    grid.some(
      (r) =>
        r.values.length !== columns || Array.from(r.values).some((v) => !v),
    )
  )
    return null;
  const head = grid.findIndex((r) => !r.header);
  if (head < 1 || grid.slice(head).some((r) => r.header)) return null;
  const headers = Array.from({ length: columns }, (_, i) =>
    [...new Set(grid.slice(0, head).map((g) => g.values[i].text))]
      .filter(Boolean)
      .join(" | "),
  );
  const labelIndex = Math.max(
    0,
    headers.findIndex((h) =>
      /\b(?:particulars|description|line items|financial metric)\b/i.test(h),
    ),
  );
  // Merged numeric cells cannot be attributed to one period or metric.
  if (
    grid
      .slice(head)
      .some((r) =>
        r.values.some((c, i) => i > labelIndex && (c.rs > 1 || c.cs > 1)),
      )
  )
    return null;
  return { grid, head, headers, labelIndex };
}
function metric(value: string): Metric | null {
  const label = value
    .toLowerCase()
    .replace(/^[\d.()]+ +/, "")
    .replace(/[†*]+$/, "")
    .trim();
  if (
    [
      "revenue from operations",
      "net sales",
      "net sales / income from operations",
    ].includes(label)
  )
    return "revenue-from-operations";
  if (label === "total income") return "total-income";
  if (/^profit(?:\s*\/\s*\(loss\)|\s*\(loss\))? before tax$/.test(label))
    return "profit-before-tax";
  if (/^profit(?:\s*\/\s*\(loss\)|\s*\(loss\))? after tax$/.test(label))
    return "profit-after-tax";
  return null;
}
function units(value: string): Unit[] {
  return [
    ...new Set(
      [
        ...value.matchAll(
          /(?:₹|\bINR\b|\bRs\.?)\s*(?:(?:amounts?\s+)?in\s+)?(lakhs?|crores?)\b/gi,
        ),
      ].map((m): Unit =>
        m[1].toLowerCase().startsWith("lakh") ? "INR lakh" : "INR crore",
      ),
    ),
  ];
}
function basisOf(value: string): Basis[] {
  const result: Basis[] = [];
  if (/\bstandalone\b/i.test(value)) result.push("Standalone");
  if (/\bconsolidated\b/i.test(value)) result.push("Consolidated");
  return result;
}
function periodOf(header: string) {
  const valid: Months[] = [];
  if (/\b(?:quarter(?:ly)?|(?:three|3)[ -]months?)\s+ended\b/i.test(header))
    valid.push(3);
  if (/\b(?:(?:six|6)[ -]months?|half[ -]year(?:ly)?)\s+ended\b/i.test(header))
    valid.push(6);
  if (/\b(?:nine|9)[ -]months?\s+ended\b/i.test(header)) valid.push(9);
  if (
    /\b(?:(?:twelve|12)[ -]months?|(?:financial\s+)?year)\s+ended\b/i.test(
      header.replace(/half[ -]year(?:ly)?\s+ended/gi, ""),
    )
  )
    valid.push(12);
  const dates = [
    ...new Set([...header.matchAll(civilDate)].map((m) => calendar(m[0]))),
  ];
  return valid.length === 1 && dates.length === 1 && dates[0]
    ? { end: dates[0], durationMonths: valid[0] }
    : null;
}
function amountOf(raw: string) {
  const negative =
    raw.startsWith("-") || raw.startsWith("−") || /^\(.+\)$/.test(raw);
  const digits = raw.replace(/^[-−]/, "").replace(/^\((.+)\)$/, "$1");
  if (
    raw.length > 28 ||
    !/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,4})?$/.test(
      digits,
    )
  )
    return null;
  const [whole, fraction = ""] = digits.replaceAll(",", "").split(".");
  const exact = BigInt(whole + fraction.padEnd(4, "0"));
  const magnitude = Number(digits.replaceAll(",", ""));
  const formatted = BigInt(whole).toString() + (fraction ? "." + fraction : "");
  const safe =
    Number.isFinite(magnitude) &&
    magnitude.toFixed(fraction.length) === formatted;
  return {
    exact: negative ? -exact : exact,
    value: !safe ? null : negative && magnitude !== 0 ? -magnitude : magnitude,
  };
}

function headingScopes(root: Node) {
  const result = new Map<Node, string>();
  const sections = new Set(["section", "article", "main", "header"]);
  const walk = (node: Node, inherited: string) => {
    let previous = inherited;
    for (const child of node.children) {
      if (typeof child === "string" || child.hidden) continue;
      if (heading(child)) previous = text(child).slice(0, 180);
      else if (child.tag === "table") result.set(child, previous);
      else walk(child, sections.has(child.tag) ? "" : previous);
    }
  };
  walk(root, "");
  return result;
}
function extractTables(
  all: Node[],
  headings: Map<Node, string>,
  source: CorporateSource,
  warn: Warn,
) {
  const facts = new Map<string, CorporateFact>();
  const conflicts = new Set<string>();
  const exacts = new Map<string, bigint>();
  let tableIndex = 0;
  for (const table of all) {
    if (table.tag !== "table") continue;
    const nearby = headings.get(table) ?? "";
    tableIndex++;
    if (tableIndex > 24) {
      warn("table-limit");
      return [];
    }
    if (
      !nodes(table).some(
        (n) => (n.tag === "th" || n.tag === "td") && metric(text(n)),
      )
    )
      continue;
    const tableLabel = "table " + tableIndex;
    const caption = text(nodes(table, "caption")[0]);
    const structure = tableGrid(table);
    if (!structure) {
      warn("unsupported-table-layout", tableLabel);
      continue;
    }
    const { grid, head, headers, labelIndex } = structure;
    const declared = units(caption + " " + headers.join(" "));
    if (declared.length !== 1) {
      warn(
        declared.length ? "ambiguous-table-unit" : "missing-table-unit",
        tableLabel,
      );
      continue;
    }
    const [unit] = declared;
    const section = (caption || nearby || tableLabel).slice(0, 180);
    const ownBasis = basisOf(caption);
    const overall = ownBasis.length ? ownBasis : basisOf(nearby);
    for (let c = labelIndex + 1; c < headers.length; c++) {
      const header = headers[c];
      const where = tableLabel + " column " + (c + 1);
      const period = periodOf(header);
      if (!period || header.length > 200) {
        warn("unsupported-or-ambiguous-period", where);
        continue;
      }
      const specific = basisOf(header);
      const basis =
        specific.length === 1 &&
        (overall.length !== 1 || overall[0] === specific[0])
          ? specific[0]
          : !specific.length && overall.length === 1
            ? overall[0]
            : null;
      if (!basis)
        warn(
          specific.length || overall.length
            ? "ambiguous-table-basis"
            : "missing-table-basis",
          where,
        );
      for (let r = head; r < grid.length; r++) {
        const label = grid[r].values[labelIndex].text;
        const name = metric(label);
        if (!name) continue;
        const raw = grid[r].values[c].text;
        const parsed = amountOf(raw);
        const location = where + " row " + (r + 1);
        if (!parsed) {
          warn(
            !raw || /^[-–—]$/.test(raw)
              ? "missing-cell-value"
              : "unsupported-cell-value",
            location,
          );
          continue;
        }
        const key = JSON.stringify([
          name,
          basis,
          period.end,
          period.durationMonths,
        ]);
        const fixed = parsed.exact * (unit === "INR lakh" ? 1n : 100n);
        const seen = exacts.get(key);
        if (seen !== undefined && seen !== fixed) {
          conflicts.add(key);
          warn("conflicting-fact", location);
        } else if (seen === undefined) exacts.set(key, fixed);
        if (exacts.size > 240) {
          warn("fact-limit");
          return [];
        }
        if (parsed.value === null) {
          conflicts.add(key);
          warn("unsupported-cell-value", location);
          continue;
        }
        const value = parsed.value;
        const locator: TableLocator = {
          kind: "table-cell",
          tableIndex,
          rowIndex: r + 1,
          columnIndex: c + 1,
          header,
          section,
          tableId: table.attrs.get("id")?.slice(0, 100) || null,
        };
        const excerpt = label + " | " + header + " | " + raw + " " + unit;
        const fact: CorporateFact = {
          metric: name,
          basis,
          period,
          amount: {
            raw,
            value,
            unit,
            normalizedCrore: unit === "INR lakh" ? value / 100 : value,
          },
          locator,
          source,
          excerpt,
          excerptSha256: sha(excerpt),
        };
        if (!facts.has(key)) facts.set(key, fact);
      }
    }
  }
  return [...facts].filter(([k]) => !conflicts.has(k)).map(([, f]) => f);
}

function extractPress(all: Node[], source: CorporateSource, warn: Warn) {
  const articles = all.filter((n) => n.tag === "article");
  const mains = all.filter((n) => n.tag === "main");
  const container =
    articles.length === 1
      ? articles[0]
      : !articles.length && mains.length === 1
        ? mains[0]
        : null;
  if (!container) {
    warn("missing-or-ambiguous-press-container");
    return [];
  }
  let currentHeading: string | null = null;
  let paragraphIndex = 0;
  const output: CorporatePassage[] = [];
  for (const n of nodes(container)) {
    if (heading(n)) currentHeading = text(n).slice(0, 180) || null;
    if (n.tag !== "p") continue;
    paragraphIndex++;
    const excerpt = text(n);
    if (!excerpt || explicitDate.test(excerpt)) continue;
    if (excerpt.length > 640) {
      warn("unsupported-passage-size", "paragraph " + paragraphIndex);
      continue;
    }
    if (output.length >= 40) {
      warn("passage-limit");
      break;
    }
    output.push({
      locator: {
        kind: "passage",
        container: container.tag as "article" | "main",
        paragraphIndex,
        heading: currentHeading,
      },
      text: excerpt,
      source,
      excerpt,
      excerptSha256: sha(excerpt),
    });
  }
  return output;
}

export function parseCorporateHtml(
  input: CorporateHtmlInput,
  options: CorporateHtmlOptions,
): CorporateHtmlReport {
  const report: CorporateHtmlReport = {
    status: "invalid",
    source: null,
    facts: [],
    passages: [],
    warnings: [],
    boundary,
  };
  const issued = new Set<string>();
  const warn: Warn = (code, locator) => {
    const key = code + ":" + (locator ?? "");
    if (issued.has(key) || issued.size >= 128) return;
    issued.add(key);
    report.warnings.push({ code, locator: locator ?? null });
  };
  if (
    !input ||
    !["financial-table", "press-release"].includes(input.kind) ||
    typeof input.html !== "string"
  ) {
    warn("invalid-input");
    return report;
  }
  if (!approvedUrl(input.sourceUrl, options)) {
    warn("unapproved-source-url");
    return report;
  }
  if (
    input.html.length > maxHtmlBytes ||
    Buffer.byteLength(input.html, "utf8") > maxHtmlBytes
  ) {
    warn("html-too-large");
    return report;
  }
  if (!input.html.trim() || /[\uD800-\uDFFF]/u.test(input.html)) {
    warn("invalid-input");
    return report;
  }
  let fetchedOn: string | null = null;
  if (input.fetchedOn !== undefined && input.fetchedOn !== null) {
    const candidate =
      typeof input.fetchedOn === "string" &&
      input.fetchedOn.endsWith("Z") &&
      disclosed(input.fetchedOn);
    if (!candidate || !candidate.instant) {
      warn("invalid-fetch-time");
      return report;
    }
    fetchedOn = candidate.instant;
  }
  const root = markup(input.html);
  if (!root) {
    warn("unsupported-html-structure");
    return report;
  }
  const all = nodes(root);
  const titles = [
    ...new Set(
      all
        .filter((n) => n.tag === "title")
        .map(text)
        .filter(Boolean),
    ),
  ];
  const fallback = [
    ...new Set(
      all
        .filter((n) => n.tag === "h1")
        .map(text)
        .filter(Boolean),
    ),
  ];
  const title =
    titles.length === 1
      ? titles[0]
      : !titles.length && fallback.length === 1
        ? fallback[0]
        : null;
  const retained =
    title && Buffer.byteLength(title, "utf8") <= 180 ? title : null;
  if (!retained)
    warn(
      title
        ? "unsupported-title-size"
        : titles.length || fallback.length
          ? "ambiguous-title"
          : "missing-title",
    );
  const published = publication(all, warn);
  if (
    fetchedOn &&
    ((published.instant && fetchedOn < published.instant) ||
      (!published.instant &&
        published.date &&
        fetchedOn.slice(0, 10) < published.date))
  )
    warn("fetch-before-publication");
  const source: CorporateSource = {
    url: input.sourceUrl,
    title: retained,
    publishedOn: published.date,
    publishedAt: published.instant,
    fetchedOn,
    sha256: sha(input.html),
  };
  report.source = source;
  if (input.kind === "financial-table") {
    report.facts = extractTables(all, headingScopes(root), source, warn);
    if (!report.facts.length) warn("no-supported-table-facts");
  } else {
    report.passages = extractPress(all, source, warn);
    if (!report.passages.length) warn("no-supported-press-passages");
  }
  report.status = report.warnings.length ? "review" : "parsed";
  return report;
}
