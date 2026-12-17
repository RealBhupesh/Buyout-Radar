import { createHash } from "node:crypto";

export interface OfflineCollectionExpectation {
  /** Include the exact URL selected by the approved registry, not receipt input. */
  sourceUrl: string;
  /** Explicit replay clock fixed by the caller before the attempt. */
  fetchedOn: string;
}

type TransportHold = "unavailable" | "timeout" | "permission-denied";

export type OfflineCollectionResponse =
  | {
      kind: "delivered";
      sourceUrl: string;
      fetchedOn: string;
      status: number;
      contentType: string;
      body: Uint8Array;
      robots: "allowed" | "denied" | "unknown";
      redirected: boolean;
      authenticated: boolean;
    }
  | { kind: "held"; reason: TransportHold };

export type OfflineCollectionHold =
  | TransportHold
  | "invalid-expectation"
  | "invalid-response"
  | "robots-not-approved"
  | "redirect-not-allowed"
  | "authentication-not-allowed"
  | "source-url-mismatch"
  | "capture-time-mismatch"
  | "unsupported-status"
  | "unsupported-content-type"
  | "invalid-body"
  | "body-too-large"
  | "invalid-utf8";

export type OfflineCollectionValidation =
  | {
      status: "accepted";
      sourceUrl: string;
      fetchedOn: string;
      contentType: "text/html";
      bodyText: string;
      sha256: string;
      byteCount: number;
    }
  | { status: "held"; reason: OfflineCollectionHold };

const maxHtmlBytes = 512 * 1024;
const deliveredKeys = [
  "kind",
  "sourceUrl",
  "fetchedOn",
  "status",
  "contentType",
  "body",
  "robots",
  "redirected",
  "authenticated",
] as const;

function ownValues<const K extends readonly string[]>(
  value: unknown,
  keys: K,
): Record<K[number], unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  if (Reflect.ownKeys(value).length !== keys.length) return null;
  const result = Object.create(null) as Record<string, unknown>;
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value"))
      return null;
    result[key] = descriptor.value;
  }
  return result;
}

function canonicalTime(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length !== 24 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  )
    return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function canonicalUrl(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length > 1024 ||
    /[^\x21-\x7e]|\\|%(?![a-fA-F0-9]{2})/.test(value)
  )
    return false;
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)$/.exec(value);
  if (!parts || parts[1].length > 253) return false;
  const labels = parts[1].split(".");
  if (
    labels.length < 2 ||
    !/^[a-z]/.test(labels.at(-1)!) ||
    !labels.every((label) =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )
  )
    return false;
  try {
    const url = new URL(value);
    return url.hostname === parts[1] && url.href === value;
  } catch {
    return false;
  }
}

function supportedType(value: unknown) {
  return (
    typeof value === "string" &&
    value.length <= 80 &&
    /^[\t ]*text\/html(?:[\t ]*;[\t ]*charset[\t ]*=[\t ]*(?:utf-8|"utf-8"))?[\t ]*$/i.test(
      value,
    ) &&
    !/[\r\n]/.test(value)
  );
}

const held = (reason: OfflineCollectionHold): OfflineCollectionValidation => ({
  status: "held",
  reason,
});

// Use the intrinsic typed-array getters, not receipt properties. A view over
// shared memory cannot establish a stable evidence fingerprint.
const typedArray = Object.getPrototypeOf(Uint8Array.prototype);
const bytesOf = Object.getOwnPropertyDescriptor(typedArray, "byteLength")!.get!;
const offsetOf = Object.getOwnPropertyDescriptor(
  typedArray,
  "byteOffset",
)!.get!;
const bufferOf = Object.getOwnPropertyDescriptor(typedArray, "buffer")!.get!;

/**
 * Validate only a trusted offline transport's replay envelope. This function
 * has no transport, no clock read and no destination resolution. An accepted
 * replay neither verifies the origin's robots policy nor authenticates the
 * publisher; the caller must independently check the approved source policy.
 */
export function validateOfflineCollectionResponse(
  expected: OfflineCollectionExpectation,
  response: unknown,
): OfflineCollectionValidation {
  const e = ownValues(expected, ["sourceUrl", "fetchedOn"]);
  if (!e || !canonicalUrl(e.sourceUrl) || !canonicalTime(e.fetchedOn))
    return held("invalid-expectation");

  const transportHold = ownValues(response, ["kind", "reason"]);
  if (transportHold?.kind === "held") {
    const { reason } = transportHold;
    return held(
      reason === "unavailable" ||
        reason === "timeout" ||
        reason === "permission-denied"
        ? reason
        : "invalid-response",
    );
  }
  const r = ownValues(response, deliveredKeys);
  if (!r || r.kind !== "delivered") return held("invalid-response");
  if (r.robots !== "allowed") return held("robots-not-approved");
  if (r.redirected !== false) return held("redirect-not-allowed");
  if (r.authenticated !== false) return held("authentication-not-allowed");
  if (r.sourceUrl !== e.sourceUrl) return held("source-url-mismatch");
  if (r.fetchedOn !== e.fetchedOn) return held("capture-time-mismatch");
  if (r.status !== 200) return held("unsupported-status");
  if (!supportedType(r.contentType)) return held("unsupported-content-type");
  if (!(r.body instanceof Uint8Array) || !ArrayBuffer.isView(r.body))
    return held("invalid-body");
  const length = bytesOf.call(r.body) as number;
  if (length === 0) return held("invalid-body");
  if (length > maxHtmlBytes) return held("body-too-large");
  const buffer = bufferOf.call(r.body) as ArrayBufferLike;
  if (!(buffer instanceof ArrayBuffer)) return held("invalid-body");
  const bytes = new Uint8Array(buffer, offsetOf.call(r.body), length);
  let bodyText: string;
  try {
    // Preserve a BOM if supplied, so re-encoding the text pins the same bytes.
    bodyText = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
  } catch {
    return held("invalid-utf8");
  }
  if (!bodyText.trim()) return held("invalid-body");
  return {
    status: "accepted",
    sourceUrl: e.sourceUrl,
    fetchedOn: e.fetchedOn,
    contentType: "text/html",
    bodyText,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    byteCount: length,
  };
}
