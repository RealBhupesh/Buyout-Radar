import { expect, test } from "@playwright/test";

test("sourcing is a fictional, source-led and mobile triage queue even without screening data", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  expect((await page.goto("/signals"))?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Sourcing signals", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Fictional simulation", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Event lookback", { exact: true })).toBeVisible();
  const queue = page.getByRole("region", { name: "Triage queue" });
  const first = queue.getByRole("article").first();
  await expect(
    first.getByRole("heading", { name: "Kestrel Components" }),
  ).toBeVisible();
  await expect(first).toContainText("Strategic review");
  await expect(
    queue.getByRole("article", { name: "Harbor Packworks" }),
  ).toContainText("Secondary exhibit only");
  await expect(queue).not.toContainText(
    /Quarry Field Services|Redwood Lab Supply|Avocet Freightworks/,
  );
  await first.getByText("Inspect source evidence", { exact: true }).click();
  await expect(
    first.getByText("Excerpt SHA-256", { exact: true }),
  ).toBeVisible();
  await expect(first).toContainText("Exhibit A · p. 2");
  await expect(first).toContainText("The notice does not announce a sale");
  const review = page.getByRole("region", { name: "Needs human review" });
  await expect(review).toContainText("Ownership change");
  await expect(review).toContainText("Refinancing");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test.describe("sourcing section navigation before hydration", () => {
  test.use({
    javaScriptEnabled: false,
    contextOptions: { reducedMotion: "reduce" },
  });

  for (const width of [320, 390, 1280]) {
    test(`review and evidence are keyboard reachable at ${width}px without JavaScript`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 780 });
      expect((await page.goto("/signals"))?.status()).toBe(200);
      const jump = page.getByRole("link", { name: "Jump to review" });
      await expect(jump).toBeInViewport();
      expect((await jump.boundingBox())?.height).toBeGreaterThanOrEqual(44);

      await jump.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/#sourcing-review$/);
      const heading = page.getByRole("heading", { name: "Needs human review" });
      await expect(heading).toBeFocused();
      await expect(heading).toBeInViewport();

      await page.keyboard.press("Tab");
      const details = page.getByLabel("Compare conflicting exhibits", {
        exact: false,
      });
      await expect(details).toBeFocused();
      await page.keyboard.press("Enter");
      const review = page.getByRole("region", { name: "Needs human review" });
      await expect(review.getByText("Excerpt SHA-256")).toHaveCount(2);
      await expect(review.getByText("Excerpt SHA-256").first()).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  }
});
