import { expect, test } from "@playwright/test";

test.skip(
  process.env.PLAYWRIGHT_DB_OUTAGE === "1",
  "Requires screened companies.",
);

/** Full page data, as opposed to the route outline requested in the viewport. */
const isPageData = (headers: Record<string, string>) =>
  headers["rsc"] === "1" && !headers["next-router-segment-prefetch"];

test("a pointed-at company loads before the click", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  const link = page.locator(".company-table a").first();
  const href = await link.getAttribute("href");
  await link.scrollIntoViewIfNeeded();
  const loaded = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === href && isPageData(r.request().headers()),
  );
  await link.hover();
  expect((await loaded).ok()).toBe(true);
  await link.click();
  await expect(page.locator(".assumption-panel")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href);
});

test("a chart point opens its company without reloading the app", async ({
  page,
}) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.evaluate(() => {
    (window as unknown as { kept: boolean }).kept = true;
  });
  const point = page.locator('svg a[href^="/company/"]').first();
  const href = await point.getAttribute("href");
  await point.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".assumption-panel")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe(href);
  expect(
    await page.evaluate(() => (window as unknown as { kept?: boolean }).kept),
  ).toBe(true);
});
