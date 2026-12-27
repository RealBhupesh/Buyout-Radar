import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const universe = JSON.parse(
  readFileSync("apps/web/data/universe.json", "utf8"),
);

// Runs against a server with no DATA_MODE: the real universe is the default.
test("Radar lists real companies and each figure opens its filing", async ({
  page,
}) => {
  const first = (universe as { id: string; name: string }[])[0];
  test.skip(!first, "Universe not built yet");
  await page.goto("/");
  await expect(page.getByText("Fictional data")).toHaveCount(0);
  await page
    .getByRole("link", { name: new RegExp(first.name) })
    .first()
    .click();
  await page.locator("button.financial-source").first().click();
  const details = page.locator(".source-details");
  await expect(details.getByText("Filing ID")).toBeVisible();
  await expect(details.getByText(/^[0-9a-f]{64}$/)).toBeVisible();
});

test("applying a solved exit multiple meets the hurdle", async ({ page }) => {
  await page.goto("/company/univ-sterling-tools");
  await page.getByRole("button", { name: "Use this multiple" }).click();
  const returns = page.getByLabel("Live scenario returns");
  await expect(returns).toContainText("20.0%");
  await expect(returns).toContainText("A case worth investigating");
});

test("the fictional universe is labelled on /demo", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByRole("note")).toContainText("Fictional data");
  await expect(page.getByRole("link", { name: /Aster/ }).first()).toBeVisible();
});

test("the tour shows four proofs and every link resolves", async ({
  page,
  request,
}) => {
  const response = await page.goto("/tour");
  expect(response?.status()).toBe(200);
  const cards = page.locator(".tour-proofs > li");
  await expect(cards).toHaveCount(4);
  for (const href of await cards
    .locator("a")
    .evaluateAll((as) => as.map((a) => a.getAttribute("href")!))) {
    const r = await request.get(href.split("#")[0] || "/");
    expect(r.status(), href).toBe(200);
  }
});
