import { createHash } from "node:crypto";
import { prepareSourcingInbox } from "./sourcing/inbox.ts";
import { exportSourcingShortlist } from "./sourcing/shortlist-export.ts";

const maxBytes = 1_024_000;
const usage =
  "Usage: npm run --silent sourcing:inbox -- [--shortlist=json|csv] [--expect-sha256=<digest>] [--allow-host=<exact-domain>] < inbox.json";

function parseOptions(args: string[]): {
  allowedHosts: string[];
  pin: string | undefined;
  format: "json" | "csv" | undefined;
} | null {
  const allowedHosts = args
    .filter((x) => x.startsWith("--allow-host="))
    .map((x) => x.slice("--allow-host=".length));
  const pins = args
    .filter((x) => x.startsWith("--expect-sha256="))
    .map((x) => x.slice("--expect-sha256=".length));
  const formats = args
    .filter((x) => x.startsWith("--shortlist="))
    .map((x) => x.slice("--shortlist=".length));
  const format = formats[0];
  if (
    new Set(args).size !== args.length ||
    args.length !== allowedHosts.length + pins.length + formats.length ||
    allowedHosts.length > 8 ||
    pins.length > 1 ||
    formats.length > 1 ||
    allowedHosts.some(
      (host) =>
        host.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host),
    ) ||
    pins.some((pin) => !/^[a-f0-9]{64}$/.test(pin)) ||
    (format !== undefined && format !== "json" && format !== "csv")
  )
    return null;
  return {
    allowedHosts,
    pin: pins[0],
    format: format === "json" || format === "csv" ? format : undefined,
  };
}

async function readInput() {
  if (process.stdin.isTTY) throw new Error("Use standard input.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxBytes) throw new Error("Too large.");
    chunks.push(bytes);
  }
  if (size === 0) throw new Error("Empty input.");
  return Buffer.concat(chunks);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const opts = parseOptions(args);
  if (!opts) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const emitRejection = (issue: string) => {
    const output = JSON.stringify({
      status: "invalid-inbox",
      issue,
      comparison: null,
    });
    if (opts.format) console.error(output);
    else console.log(output);
    process.exitCode = 2;
  };
  let bytes: Buffer;
  try {
    bytes = await readInput();
  } catch {
    emitRejection("invalid-bounded-stdin");
    return;
  }
  const inboxSha256 = createHash("sha256").update(bytes).digest("hex");
  if (opts.pin && opts.pin !== inboxSha256) {
    emitRejection("inbox-pin-mismatch");
    return;
  }
  let input: unknown;
  try {
    input = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    );
  } catch {
    emitRejection("invalid-utf8-json");
    return;
  }
  const { decisions, ...result } = prepareSourcingInbox(input, {
    allowedHosts: opts.allowedHosts,
  });
  if (opts.format) {
    if (!result.comparison || result.comparison.status !== "ok") {
      emitRejection(result.issue ?? "comparison-not-ready");
      return;
    }
    // The legacy filing schema validates source references, not provenance.
    // Keep local comparison available but do not issue a portable real-labeled
    // shortlist until independent verification exists.
    if (result.comparison.mode === "filing") {
      console.error(
        JSON.stringify({
          status: "review-required",
          issue: "lineage-not-attested",
        }),
      );
      process.exitCode = 3;
      return;
    }
    const shortlist = exportSourcingShortlist(result.comparison, decisions, {
      format: opts.format,
    });
    if (shortlist.status !== "ok") {
      emitRejection("shortlist-not-exportable");
      return;
    }
    process.stdout.write(shortlist.text);
  } else {
    console.log(
      JSON.stringify(
        { ...result, inboxSha256, providedPinMatched: opts.pin !== undefined },
        null,
        2,
      ),
    );
  }
  if (result.status === "invalid-inbox") process.exitCode = 2;
  else if (result.status === "review-required") process.exitCode = 3;
}
main().catch(() => {
  console.error(
    "Offline sourcing inbox could not complete; no shortlist was exported.",
  );
  process.exitCode = 1;
});
