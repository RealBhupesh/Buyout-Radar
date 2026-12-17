import { Buffer } from "node:buffer";
import { buildOfflineDealBrief } from "./sourcing/deal-brief.ts";
import {
  assessEvidenceLineage,
  type ArtifactLineage,
} from "./sourcing/evidence-lineage.ts";

const maxBytes = 2 * 1024 * 1024;
const usage =
  "Usage: npm run --silent sourcing:deal-brief -- --scope=<scope> --snapshot=<current-digest> --event=<company/event> --expect-sha256=<shortlist-digest> [--format=json|md] < shortlist.json";
const slug = /^[a-z0-9][a-z0-9-]{0,69}$/;
const event = /^[a-z0-9][a-z0-9-]{0,69}\/[a-z0-9][a-z0-9-]{0,69}$/;
const digest = /^[a-f0-9]{64}$/;

type Options = {
  scopeId: string;
  currentSnapshotId: string;
  dedupeKey: string;
  expectedShortlistSha256: string;
  format: "json" | "md";
};

function parseOptions(args: string[]): Options | null {
  const values = new Map<string, string>();
  if (args.length < 4 || args.length > 5) return null;
  for (const arg of args) {
    const i = arg.indexOf("=");
    if (i < 1 || arg.length > 180) return null;
    const key = arg.slice(0, i);
    if (
      ![
        "--scope",
        "--snapshot",
        "--event",
        "--expect-sha256",
        "--format",
      ].includes(key) ||
      values.has(key)
    )
      return null;
    values.set(key, arg.slice(i + 1));
  }
  const scopeId = values.get("--scope") ?? "";
  const currentSnapshotId = values.get("--snapshot") ?? "";
  const dedupeKey = values.get("--event") ?? "";
  const expectedShortlistSha256 = values.get("--expect-sha256") ?? "";
  const format = values.get("--format") ?? "json";
  if (
    !slug.test(scopeId) ||
    !digest.test(currentSnapshotId) ||
    !event.test(dedupeKey) ||
    !digest.test(expectedShortlistSha256) ||
    (format !== "json" && format !== "md")
  )
    return null;
  return {
    scopeId,
    currentSnapshotId,
    dedupeKey,
    expectedShortlistSha256,
    format,
  };
}

async function readShortlist() {
  const buffers: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("invalid-shortlist-stdin");
    buffers.push(buffer);
  }
  if (!size) throw new Error("invalid-shortlist-stdin");
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    Buffer.concat(buffers, size),
  );
}

async function run() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const options = parseOptions(args);
  if (!options || process.stdin.isTTY) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  let shortlistJson: string;
  try {
    shortlistJson = await readShortlist();
  } catch {
    const message = JSON.stringify({
      status: "invalid",
      reason: "invalid-shortlist-stdin",
    });
    if (options.format === "md") console.error(message);
    else console.log(message);
    process.exitCode = 2;
    return;
  }
  const { format, ...request } = options;
  const prepared = await buildOfflineDealBrief({ shortlistJson, ...request });
  // V1 does not attest original collection lineage. Do not issue a real-data
  // artifact from a locally supplied, potentially replay-derived filing label.
  const result =
    prepared.status === "ready" && prepared.brief.mode !== "synthetic"
      ? { status: "review-required" as const, reason: "lineage-not-attested" }
      : prepared;
  if (format === "md" && result.status === "ready") {
    process.stdout.write(result.markdown);
    return;
  }
  if (format === "md") {
    console.error(JSON.stringify(result));
  } else if (prepared.status === "ready") {
    // The operator keeps the expected input pin separately. The comparison
    // cutoff is not when the artifact became available; that time is unknown.
    const expected: ArtifactLineage = {
      schemaVersion: 1,
      subject: "artifact",
      origin: "operator-artifact",
      scopeId: request.scopeId,
      artifactSha256: request.expectedShortlistSha256,
      availableOn: null,
    };
    const claim: ArtifactLineage = {
      schemaVersion: 1,
      subject: "artifact",
      origin: "operator-artifact",
      scopeId: prepared.brief.scopeId,
      artifactSha256: prepared.brief.shortlistSha256,
      availableOn: null,
    };
    const lineage = assessEvidenceLineage(claim, {
      purpose:
        prepared.brief.mode === "synthetic" ? "offline-review" : "real-pilot",
      asOf: prepared.brief.current.asOf,
      expected,
    });
    console.log(JSON.stringify({ ...result, lineage }));
  } else {
    console.log(JSON.stringify(result));
  }
  process.exitCode =
    result.status === "invalid"
      ? 2
      : result.status === "review-required"
        ? 3
        : 0;
}

try {
  await run();
} catch {
  console.error("The offline deal-brief check could not complete.");
  process.exitCode = 1;
}
