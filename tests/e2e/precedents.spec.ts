import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const deals = JSON.parse(
  readFileSync("apps/web/data/precedents.json", "utf8"),
) as { target: string; sourceUrl: string }[];

test("precedent deals list every sourced deal with its source link", async ({
  page,
}) => {
  await page.goto("/precedents");
  await expect(
    page.getByRole("heading", { name: "Precedent control deals" }),
  ).toBeVisible();
  const rows = page.locator("table.precedent-table tbody tr");
  await expect(rows).toHaveCount(deals.length);
  for (const d of deals)
    await expect(
      page.locator(`a[href="${d.sourceUrl}"]`).first(),
    ).toBeVisible();
});
