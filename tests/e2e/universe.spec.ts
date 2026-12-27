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

test("the median IRR covers both middle companies", async ({
  page,
  request,
}) => {
  const { data } = await (await request.get("/api/companies")).json();
  const irrs = (data as { irr: number | null }[])
    .flatMap((c) => (c.irr === null ? [] : [c.irr]))
    .sort((a, b) => a - b);
  const mid = irrs.length / 2;
  const median = (irrs[Math.ceil(mid) - 1] + irrs[Math.floor(mid)]) / 2;
  await page.goto("/");
  await expect(
    page.locator(".summary-grid > div", { hasText: "Median model IRR" }),
  ).toContainText(`${(median * 100).toFixed(1)}%`);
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

test("a compared figure opens the filing page it is cited to", async ({
  page,
}) => {
  await page.goto("/company/univ-gna-axles?view=changes");
  const bridge = page.getByRole("region", { name: "EBITDA bridge" });
  // 210.61 to 237.99: -61.32 of revenue at 13.68%, then the margin effect.
  await expect(bridge).toContainText("−8.4");
  await expect(bridge).toContainText("+35.8");
  await page
    .getByRole("combobox", { name: "Compare from year" })
    .selectOption("2023");
  await expect(
    page.getByRole("region", { name: "What stands out" }),
  ).toContainText("Share count rose 100.0%");
  await page.getByRole("button", { name: /^EBITDA, FY2026/ }).click();
  await expect(
    page.getByRole("link", { name: "Open original filing" }),
  ).toHaveAttribute("href", /#page=105/);
});
