import { expect, test } from "@playwright/test";

test("an unfunded or incomplete case shows no equity gain or stress result", async ({
  page,
}) => {
  const bridge = page.getByRole("heading", { name: "Equity value bridge" });
  await page.goto("/company/demo-01");
  await expect(bridge).toBeVisible();
  await expect(page.locator(".stress-result")).toContainText(/breach/);

  await page.goto(
    "/company/demo-01?scenario=" +
      encodeURIComponent(JSON.stringify({ capexRate: 0.8 })),
  );
  await expect(page.getByText(/Sponsor returns are withheld/)).toBeVisible();
  await expect(bridge).toHaveCount(0);
  await expect(page.getByText("Total equity gain")).toHaveCount(0);

  await page.goto("/company/demo-18");
  await expect(page.getByText(/Returns and exports are/)).toBeVisible();
  await expect(bridge).toHaveCount(0);
  await expect(page.locator(".stress-result")).toContainText("Withheld");
  await expect(page.locator(".stress-result")).not.toContainText(/breach/);
  await expect(page.locator(".bear-case")).not.toContainText(
    /20% EBITDA decline/,
  );
});
