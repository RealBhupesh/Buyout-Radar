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
