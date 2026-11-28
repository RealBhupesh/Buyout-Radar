import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { readPdfPages } from "../../ai/pages";
import { processReport } from "../../ai/run";
import { PROMPT_VERSION } from "../../ai/provider";
import type { RoutedItem } from "../../ai/verify";
import { evaluate, validateKey, type KeyReport } from "./evaluate";

/**
 * Scores the extraction pipeline against the hand-labelled key on the eight
 * held-out reports. Pass --dev to run the four development reports instead
 * (for prompt tuning; never published).
 */
const KEY = "pipeline/eval/real/key.json";
const dev = process.argv.includes("--dev");
const key = JSON.parse(await readFile(KEY, "utf8")) as KeyReport[];
const issues = validateKey(key);
if (issues.length)
  throw new Error(
    `Answer key incomplete (${KEY}): ${issues.slice(0, 5).join("; ")}. Label twelve reports by hand before running.`,
  );
if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is required");
await mkdir("pipeline/output/eval", { recursive: true });
const runs: { report: KeyReport; routed: RoutedItem[] }[] = [];
for (const report of key.filter((r) => r.split === (dev ? "dev" : "heldout"))) {
  const path = `pipeline/output/eval/${report.id}.pdf`;
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch {
    const response = await fetch(report.url, {
      signal: AbortSignal.timeout(90_000),
    });
    if (!response.ok) throw new Error(`${report.id}: HTTP ${response.status}`);
    bytes = Buffer.from(await response.arrayBuffer());
    await writeFile(path, bytes);
  }
  if (createHash("sha256").update(bytes).digest("hex") !== report.pdfSha256)
    throw new Error(`${report.id}: document changed since it was labelled`);
  runs.push({
    report,
    routed: await processReport(await readPdfPages(new Uint8Array(bytes))),
  });
  console.log(`${report.id}: ${runs.at(-1)!.routed.length} items routed`);
}
const result = evaluate(runs, PROMPT_VERSION);
const out = dev
  ? "pipeline/output/eval/dev-latest.json"
  : "pipeline/eval/real-latest.json";
await writeFile(out, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
