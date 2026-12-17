import { createHash } from "node:crypto";
import {
  assessLboEvidence,
  type LboEvidenceFact,
  type LboEvidenceScope,
} from "@buyout/engine";
import { shanthiBase } from "../apps/web/lib/shanthi-underwriting";
import {
  compareResearchEvidence,
  type EvidenceSnapshot,
} from "./research/compare";
import { loadPinnedFiling } from "./research/local-filing";
import { runResearchWorkflow } from "./research/workflow";

const help = [
  "Usage: npm run --silent research:review -- record [--filing]",
  "       npm run --silent research:review -- review [--filing] [--prior-sha256=hex] [< prior.json]",
  "Without --filing, the workflow is explicitly synthetic. With a prior pin, pass exact prior bytes on stdin.",
].join("\n");

function parseArgs(args: string[]) {
  const [command, ...flags] = args;
  const pin = flags.find((flag) => flag.startsWith("--prior-sha256="));
  if (
    (command !== "record" && command !== "review") ||
    new Set(flags).size !== flags.length ||
    flags.length > 2 ||
    flags.some((flag) => flag !== "--filing" && flag !== pin) ||
    (pin &&
      (command !== "review" || !/^--prior-sha256=[a-f0-9]{64}$/.test(pin)))
  )
    return null;
  return {
    command,
    filing: flags.includes("--filing"),
    pin: pin?.slice("--prior-sha256=".length),
  };
}

async function readPriorBytes() {
  if (process.stdin.isTTY)
    throw new Error("Pass the original pinned snapshot bytes on stdin.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const part of process.stdin) {
    const bytes = Buffer.isBuffer(part) ? part : Buffer.from(part);
    size += bytes.length;
    if (size > 128_000)
      throw new Error("The prior snapshot exceeds 128,000 bytes.");
    chunks.push(bytes);
  }
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    Buffer.concat(chunks),
  );
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(help);
    return;
  }
  const options = parseArgs(args);
  if (!options) {
    console.error(help);
    process.exitCode = 2;
    return;
  }
  const scope = {
    companyId: options.filing ? "pilot-shanthi-gears" : "fixture-foundry",
    mode: options.filing ? "filing" : "synthetic",
    basis: "Standalone",
  } as const satisfies EvidenceSnapshot["scope"];
  const report = await runResearchWorkflow(
    {
      ...scope,
      years: [2025, 2026],
      metrics: ["revenue", "pat"],
    },
    { loadFiling: options.filing ? loadPinnedFiling : undefined },
  );
  const snapshot: EvidenceSnapshot = { schemaVersion: 1, scope, report };
  const snapshotJson = JSON.stringify(snapshot, null, 2) + "\n";

  if (options.command === "record") {
    process.stdout.write(snapshotJson);
    if (report.status !== "answered") process.exitCode = 3;
    return;
  }

  const baseScope: LboEvidenceScope = { ...scope, fiscalYearEnd: "2026-03-31" };
  // Select only the model's exact base year. FY2025 context can never fill a
  // FY2026 gap. The engine rechecks the raw units; don't trust a second amount.
  const facts: LboEvidenceFact[] = report.claims
    .filter((claim) => claim.year === 2026)
    .map(({ metric, status, amount, citation }) => ({
      ...baseScope,
      metric,
      status,
      amount: amount && { raw: amount.raw, unit: amount.unit },
      citation,
    }));
  const admission = assessLboEvidence(
    baseScope,
    facts,
    options.filing ? shanthiBase.financial : undefined,
  );
  const comparison = options.pin
    ? compareResearchEvidence({
        priorJson: await readPriorBytes(),
        priorSha256: options.pin,
        currentJson: snapshotJson,
      })
    : null;
  const underReview =
    report.status !== "answered" ||
    admission.status !== "input-complete" ||
    comparison?.humanReviewRequired === true;
  console.log(
    JSON.stringify(
      {
        schemaVersion: 1,
        scope,
        fiscalYearEnd: baseScope.fiscalYearEnd,
        evidenceStatus: report.status,
        snapshotSha256: createHash("sha256").update(snapshotJson).digest("hex"),
        comparison,
        admission,
        modelRun: false,
        status: underReview ? "review_required" : "inputs_complete",
        boundary:
          "Exact historical evidence and input coverage only. No scenario was run, approved, or independently reviewed.",
      },
      null,
      2,
    ),
  );
  // An unchanged evidence recording still does not fill a model coverage gap.
  if (underReview) process.exitCode = 3;
}

main().catch(() => {
  console.error(
    "Could not produce an evidence review. Check the pinned local snapshot and input size.",
  );
  process.exitCode = 1;
});
