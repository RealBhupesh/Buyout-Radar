import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("readiness filters persist and export exactly the visible research group", async ({
  page,
}) => {
  await page.goto("/");
  const readiness = page.getByRole("combobox", { name: "Model readiness" });
  await page.getByRole("checkbox", { name: "In my Buy Box only" }).check();
  await page.getByRole("button", { name: /Incomplete evidence/ }).click();
  await expect(readiness).toHaveValue("incomplete");
  await expect(
    page.getByRole("checkbox", { name: "In my Buy Box only" }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("heading", { name: "Ranked companies" }),
  ).toBeFocused();
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(3);
  const signal = page
    .getByRole("button", { name: /Data incomplete · Buy Box checks/ })
    .first();
  await signal.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("cash-flow reconciliation pending");
  await expect(dialog).toContainText("Returns are withheld");
  await page.keyboard.press("Escape");
  await expect(signal).toBeFocused();
  await page.reload();
  await expect(readiness).toHaveValue("incomplete");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const lines = (await readFile(await (await download).path(), "utf8")).split(
    "\r\n",
  );
  expect(lines).toHaveLength(3);
  expect(lines.slice(1).every((line) => line.includes('"incomplete"'))).toBe(
    true,
  );
  await readiness.selectOption("unfunded");
  await expect(page.getByRole("table").getByRole("row")).toHaveCount(10);
  await page
    .getByRole("button", { name: /Funding shortfall · Buy Box checks/ })
    .first()
    .click();
  await expect(dialog).toContainText("additional funding");
  await expect(dialog).toContainText("Withheld");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(readiness).toHaveValue("");
});

test("search opens the only match and comparisons survive a filter change", async ({
  page,
}) => {
  await page.goto("/");
  const search = page.getByRole("textbox", { name: "Search companies" });
  await expect(search).toBeEnabled();
  await page.keyboard.press("Control+k");
  await expect(search).toBeFocused();
  await search.fill(" sim001 ");
  await page.getByRole("checkbox", { name: "Compare Aster Precision" }).check();
  const reason = page.getByRole("button", {
    name: /Outside Buy Box · Buy Box checks for Aster Precision/,
  });
  await reason.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("At most 5%");
  await expect(dialog).toContainText("12.0%");
  await expect(dialog).toContainText("₹766 Cr");
  await page.keyboard.press("Escape");
  await search.fill("SIM016");
  await page.getByRole("checkbox", { name: "Compare Cedar Castings" }).check();
  await expect(
    page.getByRole("link", { name: "Compare companies" }),
  ).toHaveAttribute("href", "/compare?ids=demo-01,demo-16");
  await page
    .getByRole("button", { name: "Remove Aster Precision from comparison" })
    .click();
  await expect(
    page.getByRole("link", { name: "Compare companies" }),
  ).toHaveCount(0);
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await search.fill("SIM001");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/company\/demo-01$/);
});

test("mobile ranking, live returns and entry price stay visible without horizontal scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Find a company" }).click();
  const search = page.getByRole("textbox", { name: "Search companies" });
  await expect(search).toBeFocused();
  await search.fill("SIM001");
  const table = page.getByRole("table");
  await expect(table.getByRole("row")).toHaveCount(2);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await table.evaluate(
        (t) => t.scrollWidth <= t.parentElement!.clientWidth,
      ),
    ).toBe(true);
    await expect(table.getByText("18.2%")).toBeVisible();
    await expect(
      table.getByRole("button", { name: "Save Aster Precision" }),
    ).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await table.getByRole("link", { name: /Aster Precision/ }).click();
  const feedback = page.getByRole("status", {
    name: "Live assumption feedback",
  });
  await expect(feedback).toContainText("18.2%");
  const bridge = page.getByRole("heading", { name: "Equity value bridge" });
  await expect(bridge).toBeVisible();
  await expect(page.getByText("Maximum entry EV / EBITDA")).toBeVisible();
  await page
    .getByRole("slider", { name: "Revenue growth", exact: true })
    .fill("0.15");
  await expect(feedback).toContainText("+");
  await expect(feedback).not.toContainText("18.2%");
  await page
    .getByText("All operating & transaction assumptions", { exact: true })
    .click();
  await page
    .getByRole("spinbutton", { name: "Capex / revenue (%)" })
    .fill("40");
  await expect(feedback).toContainText("Funding shortfall");
  await expect(bridge).toHaveCount(0);
  await expect(feedback).not.toContainText("MOIC");
  await expect(page.getByText("Maximum entry EV / EBITDA")).toHaveCount(0);
  await page.goto("/company/demo-18");
  await expect(feedback).toContainText("Incomplete evidence");
  await expect(bridge).toHaveCount(0);
  await expect(feedback).not.toContainText("MOIC");
});
