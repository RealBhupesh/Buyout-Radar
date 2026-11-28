import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Company } from "../../packages/engine/src/types";
import { buildCompany, type BuildResult } from "./build";
import { parsePdfManifest } from "./manifest";
import { readPdfPages } from "../ai/pages";
import { nsePriceSource, pdfSource } from "./sources";

export interface UniverseReport {
  builtAt: string;
  method: string;
  attempted: number;
  published: number;
  held: { id: string; name: string; issues: string[] }[];
  failed: { id: string; reason: string }[];
}

export function summarize(
  results: BuildResult[],
  builtAt: string,
): UniverseReport {
  return {
    builtAt,
    method:
      "Figures were entered from issuer annual-report PDFs by AI agents. Each reported value must appear on its cited page, balance-sheet and cash roll-forward totals must reconcile, and a zero pledge needs its printed statement.",
    attempted: results.length,
    published: results.filter((r) => r.status === "published").length,
    held: results.flatMap((r) =>
      r.status === "held"
        ? [{ id: r.company.id, name: r.company.name, issues: r.issues }]
        : [],
    ),
    failed: results.flatMap((r) =>
      r.status === "failed" ? [{ id: r.id, reason: r.reason }] : [],
    ),
  };
}

export const MANIFEST_DIR = "pipeline/universe/manifests";
const CACHE = "pipeline/output/universe";

/** Build one manifest file and print what happened. Used by agents to check their own work. */
export async function checkOne(path: string) {
  const m = parsePdfManifest(JSON.parse(await readFile(path, "utf8")));
  return buildCompany(m, pdfSource(CACHE), nsePriceSource(CACHE));
}

async function main() {
  const [command, path, ...rest] = process.argv.slice(2);
  if (command === "find" || command === "pages") {
    // Research helpers: locate statement pages and print their text.
    const pages = await readPdfPages(new Uint8Array(await readFile(path)));
    if (command === "find") {
      const pattern = new RegExp(rest.join(" "), "i");
      for (const p of pages)
        if (pattern.test(p.text))
          console.log(
            `p.${p.page}: ${p.text.replace(/\s+/g, " ").slice(0, 160)}`,
          );
    } else {
      const [from, to = from] = rest.map(Number);
      for (const p of pages.filter((p) => p.page >= from && p.page <= to))
        console.log(`===== PDF page ${p.page} =====\n${p.text}`);
    }
    return;
  }
  if (command === "check") {
    if (!path)
      throw new Error("Usage: npm run universe -- check <manifest.json>");
    const r = await checkOne(path);
    console.log(
      JSON.stringify(
        r.status === "failed"
          ? r
          : {
              status: r.status,
              issues: r.status === "held" ? r.issues : [],
              years: r.company.financials,
              marketCap: r.company.marketCap,
              entryMultiple: r.company.entryMultiple,
            },
        null,
        2,
      ),
    );
    if (r.status !== "published") process.exitCode = 1;
    return;
  }
  const files = (await readdir(MANIFEST_DIR))
    .filter((f) => f.endsWith(".json"))
    .sort();
  const results: BuildResult[] = [];
  for (const f of files) {
    let r: BuildResult;
    try {
      r = await checkOne(join(MANIFEST_DIR, f));
    } catch (e) {
      r = { status: "failed", id: f, reason: (e as Error).message };
    }
    console.log(`${f}: ${r.status}`);
    results.push(r);
  }
  const companies: Company[] = results
    .flatMap((r) => (r.status === "published" ? [r.company] : []))
    .sort((a, b) => a.id.localeCompare(b.id));
  const report = summarize(results, new Date().toISOString().slice(0, 10));
  await writeFile(
    "apps/web/data/universe.json",
    JSON.stringify(companies, null, 2) + "\n",
  );
  await writeFile(
    "apps/web/data/universe-report.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(
    `${report.published} published, ${report.held.length} held, ${report.failed.length} failed`,
  );
  if (!report.published) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  main().catch((e) => {
    console.error((e as Error).message);
    process.exitCode = 1;
  });
