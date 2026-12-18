import type { Page } from "./schema";
export const NOTE_TOPICS = [
  /exceptional|non.recurring|one.off/i,
  /related.party|key management/i,
  /contingent|guarantee|litigation/i,
];
export function findNotePages(pages: Page[], maxPages = 18): Page[] {
  const selected = new Set<number>();
  pages.forEach((p, i) => {
    if (NOTE_TOPICS.some((topic) => topic.test(p.text)))
      for (const j of [i - 1, i, i + 1])
        if (j >= 0 && j < pages.length) selected.add(j);
  });
  if (selected.size > maxPages)
    throw new Error(
      `Found ${selected.size} note pages; split into smaller reviewed batches`,
    );
  return [...selected].sort((a, b) => a - b).map((i) => pages[i]);
}
/** Read all pages by default, or only the supplied 1-based physical pages. */
export async function readPdfPages(
  buffer: Uint8Array,
  pageNumbers?: readonly number[],
): Promise<Page[]> {
  const partial = pageNumbers && [...pageNumbers];
  if (partial) {
    // pdf-parse treats an empty partial list as a request for every page.
    if (!partial.length) return [];
    if (partial.some((page) => !Number.isSafeInteger(page) || page < 1))
      throw new RangeError("PDF page numbers must be positive safe integers");
  }
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText(partial ? { partial } : undefined);
    return result.pages.map((p) => ({ page: p.num, text: p.text }));
  } finally {
    await parser.destroy();
  }
}
