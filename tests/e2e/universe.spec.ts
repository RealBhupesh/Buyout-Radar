import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const universe = JSON.parse(readFileSync("apps/web/data/universe.json", "utf8"));

// Runs against a server with no DATA_MODE: the real universe is the default.
test("Radar lists real companies and each figure opens its filing", async ({ page }) => {
  const first = (universe as { id: string; name: string }[])[0];
  test.skip(!first, "Universe not built yet");
  await page.goto("/");
  await expect(page.getByText("Fictional data")).toHaveCount(0);
  await page.getByRole("link", { name: new RegExp(first.name) }).first().click();
  await page.locator("button.financial-source").first().click();
  const details = page.locator(".source-details");
  await expect(details.getByText("Filing ID")).toBeVisible();
  await expect(details.getByText(/^[0-9a-f]{64}$/)).toBeVisible();
});

test("the fictional universe is labelled on /demo", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByRole("note")).toContainText("Fictional data");
  await expect(page.getByRole("link", { name: /Aster/ }).first()).toBeVisible();
});
