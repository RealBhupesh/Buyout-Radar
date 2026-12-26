import { expect, test } from "@playwright/test";

const modelPath = "/pilot/pilot-shanthi-gears/underwriting";

test("opens the Shanthi scenario, responds to input and exports the selected case", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/pilot/pilot-shanthi-gears");
  await page.getByRole("link", { name: "Open underwriting model" }).click();
  await expect(
    page.getByRole("heading", { name: "Shanthi Gears underwriting" }),
  ).toBeVisible();
  const scenario = page.getByRole("region", { name: "Transaction scenario" });
  await expect(scenario.getByText("-8.6%", { exact: true })).toBeVisible();
  await expect(
    scenario.getByText("₹517.56 / share", { exact: true }),
  ).toBeVisible();
  const breakpoint = scenario.getByText(/^Illustrative model breakpoint:/);
  await expect(breakpoint).toContainText("₹161.15 per share");
  await expect(breakpoint).toContainText("20.0% IRR hurdle");
  await expect(breakpoint).toContainText(
    "Not an offer, valuation, or recommendation.",
  );
  const exitIrr = page
    .getByRole("row", { name: /Sponsor IRR if sold/ })
    .getByRole("cell");
  await expect(exitIrr.last()).toHaveText("-8.6%");
  const headroom = page.locator("dl[aria-labelledby='shanthi-headroom']");
  await expect(headroom).toContainText("Sponsor capital");
  await expect(
    headroom.getByText("Already fails", { exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("link", { name: "Income statement, FY2026, PDF page 139" }),
  ).toHaveAttribute("href", /#page=139$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );
  const resultValues = await scenario
    .locator(".shanthi-results dd:not(.shanthi-detail)")
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().top),
    );
  expect(resultValues[0]).toBe(resultValues[1]);
  expect(resultValues[2]).toBe(resultValues[3]);
  const amount = page
    .getByRole("region", { name: "Transaction sources and uses" })
    .getByRole("row", { name: /Equity consideration/ })
    .getByRole("cell")
    .last();
  await expect(amount).toHaveCSS("text-align", "right");
  const input = page.getByRole("slider", { name: "Offer premium" });
  await page.setViewportSize({ width: 320, height: 844 });
  const selector = await page
    .getByRole("combobox", { name: "Operating case" })
    .boundingBox();
  const slider = await input.boundingBox();
  expect(selector!.y + selector!.height / 2).toBeCloseTo(
    slider!.y + slider!.height / 2,
    1,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await input.fill("30");
  await expect(page.getByText("₹560.69 / share")).toBeVisible();
  await expect(breakpoint).toContainText("₹161.15 per share");
  await expect(scenario.getByText("-10.1%", { exact: true })).toBeVisible();
  await page
    .getByRole("combobox", { name: "Operating case" })
    .selectOption("downside");
  await expect(
    scenario.getByText(
      "Illustrative per-share model breakpoint unavailable for the selected assumptions.",
    ),
  ).toBeVisible();
  await expect(scenario.getByText("₹83.08 Cr", { exact: true })).toBeVisible();
  await expect(breakpoint).toHaveCount(0);
  await expect(exitIrr.last()).toHaveText("Unavailable");
  await expect(
    headroom.getByText("Already fails", { exact: true }),
  ).toHaveCount(2);
  await page
    .getByRole("combobox", { name: "Operating case" })
    .selectOption("recovery");
  const exportLink = page.getByRole("link", { name: "Export Excel" });
  await expect(exportLink).toHaveAttribute(
    "href",
    `${modelPath}/export?case=recovery&premium=30`,
  );
  const download = page.waitForEvent("download");
  await exportLink.click();
  expect((await download).suggestedFilename()).toBe(
    "SHANTIGEAR-underwriting.xlsx",
  );
});

test("renders the sourced base case before JavaScript runs", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  await page.goto(modelPath);
  await expect(
    page
      .getByRole("region", { name: "Transaction scenario" })
      .getByText("-8.6%", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Projected operating and debt schedule" }),
  ).toBeVisible();
  await context.close();
});
