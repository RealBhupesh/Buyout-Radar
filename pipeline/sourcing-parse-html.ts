import { createHash } from "node:crypto";
import {
  parseCorporateHtml,
  type CorporateHtmlInput,
  type CorporateHtmlReport,
} from "./sourcing/corporate-html.ts";

const maxEnvelopeBytes = 512_000;
const usage =
  "Usage: npm run --silent sourcing:parse-html -- --allow-host=<approved-host> [--expect-sha256=<stdin-json-sha256>] < capture.json";
const hostname =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const digest = /^[a-f0-9]{64}$/;

function options(args: readonly string[]) {
  const allowedHosts: string[] = [];
  let pin: string | undefined;
  for (const arg of args) {
    if (arg.startsWith("--allow-host=")) {
      const host = arg.slice("--allow-host=".length);
      if (
        host.length > 253 ||
        !hostname.test(host) ||
        allowedHosts.includes(host) ||
        allowedHosts.length === 8
      )
        return null;
      allowedHosts.push(host);
    } else if (arg.startsWith("--expect-sha256=") && pin === undefined) {
      pin = arg.slice("--expect-sha256=".length);
      if (!digest.test(pin)) return null;
    } else return null;
  }
  return allowedHosts.length ? { allowedHosts, pin } : null;
}

async function boundedStdin() {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += bytes.length;
    if (size > maxEnvelopeBytes) throw new Error("capture-envelope-too-large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks, size);
}

function captureInput(input: unknown): CorporateHtmlInput | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.some(
      (key) => !["sourceUrl", "html", "kind", "fetchedOn"].includes(key),
    ) ||
    typeof record.sourceUrl !== "string" ||
    typeof record.html !== "string" ||
    (record.kind !== "financial-table" && record.kind !== "press-release") ||
    (record.fetchedOn !== undefined &&
      record.fetchedOn !== null &&
      typeof record.fetchedOn !== "string")
  )
    return null;
  return {
    sourceUrl: record.sourceUrl,
    html: record.html,
    kind: record.kind,
    fetchedOn: record.fetchedOn,
  };
}

function emit(
  report: CorporateHtmlReport,
  inputSha256: string | null,
  providedPinMatched: boolean,
) {
  console.log(JSON.stringify({ ...report, inputSha256, providedPinMatched }));
  process.exitCode =
    report.status === "invalid" ? 2 : report.status === "review" ? 3 : 0;
}

function reject(
  code: string,
  inputSha256: string | null = null,
  matched = false,
) {
  emit(
    {
      status: "invalid",
      source: null,
      facts: [],
      passages: [],
      warnings: [{ code, locator: null }],
      boundary: "Offline saved-HTML read only; no capture was admitted.",
    },
    inputSha256,
    matched,
  );
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const opts = options(args);
  if (!opts || process.stdin.isTTY) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  let bytes: Buffer;
  try {
    bytes = await boundedStdin();
  } catch {
    reject("invalid-bounded-capture-envelope");
    return;
  }
  const inputSha256 = createHash("sha256").update(bytes).digest("hex");
  if (opts.pin !== undefined && opts.pin !== inputSha256) {
    reject("capture-envelope-pin-mismatch", inputSha256);
    return;
  }
  const matched = opts.pin !== undefined;
  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    );
  } catch {
    reject("invalid-capture-utf8-json", inputSha256, matched);
    return;
  }
  const input = captureInput(value);
  if (!input) {
    reject("invalid-capture-envelope", inputSha256, matched);
    return;
  }
  emit(
    parseCorporateHtml(input, { allowedHosts: opts.allowedHosts }),
    inputSha256,
    matched,
  );
}

try {
  await main();
} catch {
  console.error("Saved HTML extraction could not complete.");
  process.exitCode = 1;
}
