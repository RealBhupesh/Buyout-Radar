import { test, expect, type Page } from "@playwright/test";

const open = async (page: Page, id = "demo-01") => {
  await page.goto(`/company/${id}?view=changes`);
  await expect(
    page.getByRole("button", { name: "Changes", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
};

test("changes compare the last two years and follow the year pickers", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  const from = page.getByRole("combobox", { name: "Compare from year" }),
    to = page.getByRole("combobox", { name: "Compare to year" });
  await expect(from).toHaveValue("2025");
  await expect(to).toHaveValue("2026");
  const figures = page.getByRole("region", { name: "Figures compared" });
  await expect(figures.getByText("CAGR", { exact: false })).toHaveCount(0);

  await from.selectOption("2022");
  await expect(
    figures.getByRole("heading", { name: "FY2022 against FY2026" }),
  ).toBeVisible();
  await expect(figures.getByRole("row", { name: /^Revenue/ })).toContainText(
    "CAGR",
  );
  await expect(
    figures.getByRole("row", { name: /^Cash conversion/ }),
  ).toContainText("No prior year");
  await expect(
    page.getByRole("region", { name: "Net debt movement" }),
  ).toContainText("Other / not itemised");

  // Moving the first year past the second keeps the pair in order.
  await to.selectOption("2023");
  await from.selectOption("2024");
  await expect(to).toHaveValue("2025");
  expect(errors).toEqual([]);
});

test("a reported figure opens its source from the keyboard", async ({
  page,
}) => {
  await open(page);
  const figure = page.getByRole("button", { name: /^Revenue, FY2025/ });
  await figure.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Revenue · FY2025");
  await expect(dialog).toContainText("Synthetic reference ledger");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(figure).toBeFocused();
});

test("accepted adjustments are named in the comparison", async ({ page }) => {
  await open(page);
  await expect(
    page.getByRole("row", { name: /^Normalized EBITDA/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "How normalized EBITDA moved" }),
  ).toBeVisible();
});

test("changes are withheld while evidence is incomplete", async ({ page }) => {
  await open(page, "demo-18");
  await expect(
    page.getByRole("heading", { name: "Changes withheld" }),
  ).toBeVisible();
  await expect(page.locator(".change-table")).toHaveCount(0);
});

for (const width of [390, 320])
  test(`changes fit a ${width}px screen without sideways scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    for (const year of ["2025", "2022"]) {
      await page
        .getByRole("combobox", { name: "Compare from year" })
        .selectOption(year);
      expect(
        await page.evaluate(() => {
          const table = document.querySelector(".changes-view .table-scroll")!;
          return [
            document.documentElement.scrollWidth - window.innerWidth,
            table.scrollWidth - table.clientWidth,
          ];
        }),
      ).toEqual([0, 0]);
    }
  });
