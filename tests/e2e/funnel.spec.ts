import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";

// Runs against the server's configured universe (fictional companies when DATA_MODE=demo).
test("funnel counts account for every screened company", async ({ page }) => {
  await page.goto("/");
  const funnel = page.getByRole("region", { name: "Sourcing funnel" });
  await expect(funnel).toBeVisible();
  const counts = await funnel.locator(".funnel-count").allTextContents();
  expect(counts).toHaveLength(7);
  const total = counts.reduce((s, c) => s + Number(c), 0);
  await expect(funnel.getByText(`${total} screened`)).toBeVisible();
});

test("selecting the price stage shows only companies priced out of the hurdle", async ({
  page,
}) => {
  await page.goto("/");
  const funnel = page.getByRole("region", { name: "Sourcing funnel" });
  await funnel.getByRole("button", { name: /^Price/ }).click();
  await expect(page.getByText("funnel filter on")).toBeVisible();
  const cells = await page.locator("td.hurdle-cell").allTextContents();
  // A required discount, or n/a when no price earns the hurdle.
  for (const c of cells) expect(c === "n/a" || c.startsWith("−")).toBe(true);
});

test("export follows the selected funnel stage", async ({ page }) => {
  await page.goto("/");
  const funnel = page.getByRole("region", { name: "Sourcing funnel" });
  const exportButton = page.getByRole("button", { name: "Export CSV" });
  const total = Number(
    (await funnel.getByText(/\d+ screened/).textContent())!.match(/\d+/)![0],
  );
  const stages = funnel.locator(".funnel-stage");
  const counts = (await funnel.locator(".funnel-count").allTextContents()).map(
    Number,
  );
  const partial = counts.findIndex((c) => c > 0 && c < total);
  expect(partial).toBeGreaterThanOrEqual(0);

  await stages.nth(partial).click();
  await expect(page.getByText("funnel filter on")).toBeVisible();
  const download = page.waitForEvent("download");
  await exportButton.click();
  const csv = await readFile((await (await download).path())!, "utf8");
  expect(csv.trim().split("\n")).toHaveLength(counts[partial] + 1);
  await expect(
    page.getByText(`${counts[partial]} companies exported`),
  ).toBeVisible();

  const empty = counts.indexOf(0);
  if (empty >= 0) {
    await stages.nth(empty).click();
    await expect(exportButton).toBeDisabled();
  }
});
