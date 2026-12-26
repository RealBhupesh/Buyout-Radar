import { test, expect, type Page } from "@playwright/test";

const open = async (page: Page, id = "demo-01") => {
  await page.goto(`/company/${id}?view=deal`);
  await expect(
    page.getByRole("button", { name: "Deal analysis", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
};
const percent = (v: number) => `${(v * 100).toFixed(1)}%`;

test("deal analysis shows the same results as the API", async ({
  page,
  request,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const pack = await (
    await request.get("/api/companies/demo-01/analysis")
  ).json();
  await open(page);

  const exits = page.getByRole("region", { name: "Returns by exit year" });
  for (const y of pack.exitYears)
    await expect(
      exits.getByRole("row", { name: new RegExp(`FY${y.year}`) }),
    ).toContainText(y.irr === null ? "Withheld" : percent(y.irr));

  await expect(
    page
      .getByRole("region", { name: "What to pay" })
      .getByRole("row", { name: /Highest price/ }),
  ).toContainText(`${pack.hurdlePrice.entryMultiple.toFixed(1)}×`);

  const cases = page.getByRole("region", { name: /Downside, base/ });
  for (const c of pack.cases)
    await expect(
      cases.getByRole("row", { name: new RegExp(`^${c.name}`) }),
    ).toContainText(c.irr === null ? "Withheld" : percent(c.irr));

  await expect(
    page.getByRole("region", { name: "Buyout fit score" }),
  ).toContainText(`${Math.round(pack.fit.score)}out of 100`);
  await expect(page.locator(".deal-flags li")).toHaveCount(
    pack.structure.flags.length,
  );
  expect(errors).toEqual([]);
});

test("deal terms and assumptions update the analysis", async ({
  page,
  request,
}) => {
  await open(page);
  const structure = page.getByRole("region", {
    name: "Take-private structure",
  });
  await structure
    .getByRole("slider", { name: "Premium to market" })
    .fill("0.4");
  await structure
    .getByRole("slider", { name: "Promoter stake sold" })
    .fill("0.5");
  await structure
    .getByRole("slider", { name: "Open offer accepted" })
    .fill("0.5");
  const pack = await (
    await request.get(
      "/api/companies/demo-01/analysis?premium=0.4&promoterStakeSold=0.5&acceptance=0.5",
    )
  ).json();
  await expect(structure.locator(".stake-chart")).toContainText(
    `${pack.structure.stakePct.expected.toFixed(1)}% buyer stake`,
  );
  await expect(
    structure.getByRole("row", { name: /50% accept/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("row", { name: /Market plus 40%/ }),
  ).toBeVisible();

  // Terms survive a tab change, and the model sliders still drive this tab.
  await page.getByRole("button", { name: "Underwriting", exact: true }).click();
  await page
    .getByRole("button", { name: "Deal analysis", exact: true })
    .click();
  await expect(
    structure.getByRole("slider", { name: "Premium to market" }),
  ).toHaveValue("0.4");
  const base = page.getByRole("row", { name: /^Base/ });
  const before = await base.innerText();
  await page
    .getByRole("slider", { name: "Revenue growth", exact: true })
    .fill("0.15");
  await expect(base).not.toHaveText(before);

  await structure.getByRole("button", { name: "Reset deal terms" }).click();
  await expect(
    structure.getByRole("slider", { name: "Premium to market" }),
  ).toHaveValue("0.2");
  await structure
    .getByRole("slider", { name: "Promoter stake sold" })
    .fill("0");
  await expect(structure).toContainText("Not triggered");
  await expect(structure.getByRole("row", { name: /accepts/ })).toHaveCount(0);
});

test("deal analysis is withheld while evidence is incomplete", async ({
  page,
}) => {
  await open(page, "demo-18");
  await expect(
    page.getByRole("heading", { name: "Deal analysis withheld" }),
  ).toBeVisible();
  await expect(page.locator(".deal-facts")).toHaveCount(0);
});

test("an unknown view opens underwriting", async ({ page }) => {
  await page.goto("/company/demo-01?view=constructor");
  await expect(
    page.getByRole("button", { name: "Underwriting", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("deal analysis fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(0);
  // IRR is the answer people look for, so it must not need sideways scrolling.
  for (const name of [
    "What to pay",
    "Returns by exit year",
    /Downside, base/,
  ]) {
    const irr = page
      .getByRole("region", { name })
      .getByRole("columnheader", { name: "IRR" });
    const box = (await irr.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
  }
});
