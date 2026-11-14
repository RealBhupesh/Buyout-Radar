import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { readPdfPages } from "../ai/pages";
import type { DocumentSource, PriceSource } from "./build";

const MAX_BYTES = 60 * 1024 * 1024;

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  if (!response.body) throw new Error(`No body for ${url}`);
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error(`${url} exceeds 60 MB`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function cachedBytes(path: string, url: string) {
  try {
    return await readFile(path);
  } catch {
    const bytes = await download(url);
    const partial = `${path}.${process.pid}.part`; // parallel runs never read a half-written file
    await writeFile(partial, bytes);
    await rename(partial, path);
    return bytes;
  }
}

/** Issuer PDFs, downloaded once into `cacheDir` and re-read from there. */
export function pdfSource(cacheDir: string): DocumentSource {
  return async (doc) => {
    await mkdir(cacheDir, { recursive: true });
    const bytes = await cachedBytes(join(cacheDir, `${doc.id}.pdf`), doc.url);
    return {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      pages: await readPdfPages(new Uint8Array(bytes)),
    };
  };
}

/** The equity-series close for one ISIN in an NSE UDiFF bhavcopy CSV. */
export function nseClose(csv: string, isin: string): number | null {
  const [heading, ...rows] = csv.trim().split(/\r?\n/);
  const cols = heading.split(",");
  const at = (row: string[], key: string) => row[cols.indexOf(key)];
  const hits = rows
    .map((r) => r.split(","))
    .filter((r) => at(r, "ISIN") === isin && at(r, "SctySrs") === "EQ");
  if (hits.length !== 1) return null;
  const close = Number(at(hits[0], "ClsPric"));
  return Number.isFinite(close) && close > 0 ? close : null;
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const bhavcopyUrl = (date: string) =>
  `https://archives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_${date.replaceAll("-", "")}_F_0000.csv.zip`;

/** NSE's public daily archive: the close on the period end or up to seven days before. */
export function nsePriceSource(cacheDir: string): PriceSource {
  return async (m, periodEnd) => {
    await mkdir(cacheDir, { recursive: true });
    for (let back = 0; back <= 7; back++) {
      const d = new Date(`${periodEnd}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - back);
      const date = ymd(d),
        url = bhavcopyUrl(date),
        path = join(cacheDir, `nse-${date}.zip`);
      let bytes: Buffer;
      try {
        bytes = await cachedBytes(path, url);
      } catch {
        continue; // market holiday or weekend: no archive for that date
      }
      const csv = execFileSync("unzip", ["-p", path], {
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
      const close = nseClose(csv, m.isin);
      if (close !== null)
        return {
          date,
          close,
          url,
          sha256: createHash("sha256").update(bytes).digest("hex"),
        };
    }
    return null;
  };
}
