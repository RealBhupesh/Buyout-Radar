import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const filingPath = fileURLToPath(
  new URL("../output/pilot/shanthi-2026.pdf", import.meta.url),
);

export async function loadPinnedFiling(
  id: string,
): Promise<Uint8Array | undefined> {
  if (id !== "shanthi-2026") return;
  // This is an operator-supplied local cache of a pinned public filing, never a
  // requested path. The research layer still checks the file hash before use.
  const file = await open(
    filingPath,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch(() => undefined);
  if (!file) return;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > 25_000_000) return;
    const data = Buffer.alloc(stat.size);
    const { bytesRead } = await file.read(data, 0, data.length, 0);
    if (bytesRead !== data.length) return;
    return data;
  } finally {
    await file.close();
  }
}
