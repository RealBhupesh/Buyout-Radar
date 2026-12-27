import { expect, test } from "@playwright/test";

const search = { name: "Search companies" };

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

test("search ignores surrounding spaces and the table counts what is left", async ({
  page,
}) => {
  await page.goto("/");
  const footer = page.locator(".table-bottom");
  for (const shown of [12, 24, 36, 48]) {
    await expect(footer).toContainText(`Showing ${shown} of 50 companies`);
    await footer
      .getByRole("button", { name: shown === 48 ? "Show 2 more" : /12 more/ })
      .click();
  }
  await expect(footer).toContainText("Showing 50 of 50 companies");
  await page.getByRole("textbox", search).fill(" sim001 ");
  await expect(page.locator(".company-table tbody tr")).toHaveCount(1);
  await expect(footer).toContainText("Showing 1 of 1 company");
  await expect(page.getByText("1 company in this view")).toBeVisible();
});

test("pasting very long search text does not invalidate the saved Buy Box", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("textbox", search).click();
  await page.keyboard.insertText("x".repeat(600));
  await page.reload();
  await expect(page.getByRole("textbox", search)).toHaveValue("x".repeat(500));
  await expect(page.getByText(/Saved data was invalid/)).toHaveCount(0);
});

test("clearing filters also clears the saved-research filters", async ({
  page,
}) => {
  await page.goto("/watchlist");
  await page.evaluate(() =>
    localStorage.setItem("buyout:saved:v1", JSON.stringify(["demo-01"])),
  );
  await page.reload();
  const rows = page.locator(".company-table tbody tr");
  await expect(rows).toHaveCount(1);
  const stage = page.getByRole("combobox", { name: "Filter research stage" });
  await stage.selectOption("Passed");
  await page
    .getByRole("combobox", { name: "Filter next actions" })
    .selectOption("overdue");
  await expect(rows).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows).toHaveCount(1);
  await expect(stage).toHaveValue("All stages");
});
