import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { readPdfPages } from "../pipeline/ai/pages";

const fixturePath = "docs/screenshots/analyst-release/pilot-memo.pdf";

it("extracts only requested physical pages with unchanged text and numbering", async () => {
  const pdf = readFileSync(fixturePath);
  const full = await readPdfPages(pdf);
  expect(full.map(({ page }) => page)).toEqual([1, 2]);
  expect(full[1].text).not.toBe("");
  expect(await readPdfPages(pdf, [2])).toEqual([full[1]]);
  expect(await readPdfPages(pdf, [3])).toEqual([]);
});

it("does not interpret an empty or invalid page selection as the full document", async () => {
  const notAPdf = new Uint8Array();
  expect(await readPdfPages(notAPdf, [])).toEqual([]);
  await expect(readPdfPages(notAPdf, [0])).rejects.toThrow(RangeError);
});
