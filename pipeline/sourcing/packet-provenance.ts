import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";

type PacketSourceMode = "synthetic" | "filing";

export interface PacketSourceContext {
  mode: PacketSourceMode;
  /** A separate operator-supplied allowlist, never copied out of the packet. */
  allowedHosts: readonly string[];
}

export interface PacketSource {
  sourceId: string;
  kind: "primary" | "secondary";
  title: string;
  url: string | null;
  excerpt: string;
  sha256: string;
  publishedOn: string;
}

export type PacketSourceError =
  | "invalid-context"
  | "invalid-source-shape"
  | "invalid-source-id"
  | "invalid-source-kind"
  | "invalid-source-title"
  | "invalid-source-excerpt"
  | "invalid-source-fingerprint"
  | "source-fingerprint-mismatch"
  | "invalid-publication-time"
  | "invalid-source-url"
  | "unapproved-source-host";

export type PacketSourceResult =
  { ok: true; source: PacketSource } | { ok: false; reason: PacketSourceError };

const sourceKeys = [
  "sourceId",
  "kind",
  "title",
  "url",
  "excerpt",
  "sha256",
  "publishedOn",
] as const;
const maxHosts = 8;
const maxTitleBytes = 180;
const maxExcerptBytes = 4096;
const maxUrlBytes = 1024;
const reject = (reason: PacketSourceError): PacketSourceResult => ({
  ok: false,
  reason,
});

function sourceRecord(
  value: unknown,
): Record<(typeof sourceKeys)[number], unknown> | null {
  // The CLI parses JSON. Do not read inherited fields, fire accessors or
  // silently accept fields a later caller may mistake for vetted evidence.
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return null;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return null;
  if (Reflect.ownKeys(value).length !== sourceKeys.length) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  const entries = sourceKeys.map((key) => [key, descriptors[key]] as const);
  if (
    entries.some(([, d]) => !d || !d.enumerable || !Object.hasOwn(d, "value"))
  )
    return null;
  return Object.fromEntries(
    entries.map(([key, descriptor]) => [key, descriptor.value]),
  ) as Record<(typeof sourceKeys)[number], unknown>;
}

function allowedDomain(name: unknown): name is string {
  // An explicitly allowlisted DNS name, not a suffix, wildcard, IP or local
  // hostname. The validator never resolves a name or follows redirects.
  if (typeof name !== "string" || name.length > 253 || /[^a-z0-9.-]/.test(name))
    return false;
  const labels = name.split(".");
  return (
    labels.length >= 2 &&
    /^[a-z]/.test(labels.at(-1)!) &&
    labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )
  );
}

function boundedUtf8(
  value: unknown,
  maxBytes: number,
  multiline: boolean,
): value is string {
  // JS can hold a lone UTF-16 surrogate even in parsed JSON. Reject it
  // before hashing; Buffer must not silently substitute replacement bytes.
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > maxBytes ||
    /[\uD800-\uDFFF]/u.test(value) ||
    Buffer.byteLength(value, "utf8") > maxBytes ||
    !value.trim()
  )
    return false;
  const controls = multiline
    ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/
    : /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
  return !controls.test(value);
}

function utcPublication(value: unknown, mode: PacketSourceMode): string | null {
  if (typeof value !== "string" || value.length > 24 || value.trim() !== value)
    return null;
  const parts =
    /^((?:19\d{2}|20\d{2}|2100)-\d\d-\d\d)(?:T(\d\d:\d\d:\d\d)(?:\.(\d{1,3}))?Z)?$/.exec(
      value,
    );
  if (!parts || (mode === "filing" && !parts[2])) return null;
  const normalized =
    parts[1] +
    "T" +
    (parts[2] ?? "00:00:00") +
    "." +
    (parts[3] ?? "").padEnd(3, "0") +
    "Z";
  const parsed = new Date(normalized);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString() === normalized
    ? normalized
    : null;
}

function filingUrl(
  value: unknown,
  hosts: ReadonlySet<string>,
):
  | { ok: true; url: string }
  | { ok: false; reason: "invalid-source-url" | "unapproved-source-host" } {
  if (
    typeof value !== "string" ||
    value.length > maxUrlBytes ||
    /[^\x21-\x7e]|\\|%(?![0-9a-fA-F]{2})/.test(value)
  ) {
    return { ok: false, reason: "invalid-source-url" };
  }
  // Inspect the literal authority before URL parsing; the URL constructor
  // removes an explicit :443 and canonicalizes other surprising inputs.
  const parts =
    /^https:\/\/([A-Za-z0-9.-]+)(\/[^?#]*)?(#page=[1-9][0-9]{0,5})?$/.exec(
      value,
    );
  const host = parts?.[1].toLowerCase() ?? "";
  if (!parts || !allowedDomain(host))
    return { ok: false, reason: "invalid-source-url" };
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, reason: "invalid-source-url" };
  }
  if (
    parsed.hostname !== host ||
    parsed.pathname !== (parts[2] || "/") ||
    parsed.hash !== (parts[3] || "") ||
    parsed.href.length > maxUrlBytes
  ) {
    return { ok: false, reason: "invalid-source-url" };
  }
  if (!hosts.has(host)) return { ok: false, reason: "unapproved-source-host" };
  return { ok: true, url: parsed.href };
}

/**
 * Validate one inline excerpt in an already-versioned offline packet.
 * This checks byte integrity, time syntax and an operator-supplied URL
 * boundary. It does not authenticate the document, fetch it, confirm its
 * interpretation, or grant permission to share its contents.
 */
export function validatePacketSource(
  input: unknown,
  context: PacketSourceContext,
): PacketSourceResult {
  return createPacketSourceValidator(context)(input);
}

/** One immutable host-policy snapshot per offline packet, never global. */
export function createPacketSourceValidator(
  context: PacketSourceContext,
): (input: unknown) => PacketSourceResult {
  if (
    !context ||
    (context.mode !== "synthetic" && context.mode !== "filing") ||
    !Array.isArray(context.allowedHosts) ||
    context.allowedHosts.length > maxHosts ||
    (context.mode === "filing" && !context.allowedHosts.length)
  ) {
    return () => reject("invalid-context");
  }
  const hosts = [...context.allowedHosts];
  if (!hosts.every(allowedDomain)) return () => reject("invalid-context");
  const allowed = new Set(hosts);
  const mode = context.mode;
  return (input) => validateSource(input, mode, allowed);
}

function validateSource(
  input: unknown,
  mode: PacketSourceMode,
  allowedHosts: ReadonlySet<string>,
): PacketSourceResult {
  const row = sourceRecord(input);
  if (!row) return reject("invalid-source-shape");
  const { sourceId, kind, title, excerpt, sha256 } = row;
  if (
    typeof sourceId !== "string" ||
    sourceId.length > 70 ||
    !/^[a-z0-9]/.test(sourceId) ||
    /[^a-z0-9-]/.test(sourceId)
  )
    return reject("invalid-source-id");
  if (kind !== "primary" && kind !== "secondary")
    return reject("invalid-source-kind");
  if (!boundedUtf8(title, maxTitleBytes, false))
    return reject("invalid-source-title");
  if (!boundedUtf8(excerpt, maxExcerptBytes, true))
    return reject("invalid-source-excerpt");
  if (
    typeof sha256 !== "string" ||
    sha256.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(sha256)
  ) {
    return reject("invalid-source-fingerprint");
  }
  if (createHash("sha256").update(excerpt, "utf8").digest("hex") !== sha256) {
    return reject("source-fingerprint-mismatch");
  }

  const publishedOn = utcPublication(row.publishedOn, mode);
  if (!publishedOn) return reject("invalid-publication-time");
  let url: string | null = null;
  if (mode === "filing") {
    const result = filingUrl(row.url, allowedHosts);
    if (!result.ok) return reject(result.reason);
    url = result.url;
  } else if (row.url !== null) {
    return reject("invalid-source-url");
  }

  return {
    ok: true,
    source: { sourceId, kind, title, url, excerpt, sha256, publishedOn },
  };
}
