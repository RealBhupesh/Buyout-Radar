import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { PDFParse } from "pdf-parse";

test("the one-page PDF uses the current assumptions and deal terms", async ({
  page,
}) => {
  await page.goto("/company/demo-01?view=deal");
  await page
    .getByRole("slider", { name: "Premium to market", exact: true })
    .fill("0.4");
  await page
    .getByRole("slider", { name: "Revenue growth", exact: true })
    .fill("0.15");
  const base = page
    .getByRole("region", { name: /Downside, base/ })
    .getByRole("row", { name: /^Base/ })
    .getByRole("cell");
  const [irr, moic] = await base.allInnerTexts();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "One-page PDF" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("SIM001-one-pager.pdf");
  await expect(
    page.getByRole("status").filter({ hasText: "One-page PDF downloaded" }),
  ).toBeVisible();

  const parser = new PDFParse({ data: await readFile(await file.path()) });
  const { text, total } = await parser.getText();
  await parser.destroy();
  const flat = text.replace(/\s+/g, " ");
  expect(total).toBe(1);
  expect(flat).toContain("FICTIONAL SAMPLE DATA");
  expect(flat).toContain("Revenue growth 15.0%");
  expect(flat).toContain("Market plus 40%");
  expect(flat).toContain(`Base ${irr} ${moic}`);
});

test("a failed or withheld one-page PDF says so", async ({ page }) => {
  await page.goto("/company/demo-01");
  await page.route("**/one-pager?*", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Research data unavailable" },
    }),
  );
  const button = page.getByRole("button", { name: "One-page PDF" });
  await button.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Research data unavailable" }),
  ).toBeVisible();
  await expect(button).toBeEnabled();

  await page.goto("/company/demo-18");
  await expect(button).toBeDisabled();
});
