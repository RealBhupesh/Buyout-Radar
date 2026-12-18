import { expect, test } from "@playwright/test";

test.describe("analyst inbox evidence without hydration", () => {
  test.use({ javaScriptEnabled: false });

  test("fixed fictional snapshots and source caveats render on narrow mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 780 });
    expect((await page.goto("/signals/inbox"))?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Analyst sourcing inbox" }),
    ).toBeVisible();
    await expect(page.getByText("Fictional simulation")).toBeVisible();
    await expect(
      page.getByText("Earlier cutoff", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Later cutoff", { exact: true })).toBeVisible();
    const row = (name: string) =>
      page.getByRole("article", { name, exact: true });

    const harbor = row("Harbor Packworks");
    await expect(harbor.getByText("Changed", { exact: true })).toBeVisible();
    await expect(harbor.getByText("Source confidence changed")).toBeVisible();
    const summary = harbor.getByLabel(
      "Compare source evidence for Harbor Packworks",
    );
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(
      harbor
        .getByRole("region", { name: "Earlier evidence" })
        .getByText("Excerpt SHA-256", { exact: true })
        .first(),
    ).toBeVisible();
    await expect(
      harbor
        .getByRole("region", { name: "Later evidence" })
        .getByText(/Primary fictional exhibit/),
    ).toBeVisible();
    await expect(
      harbor.getByLabel("Decision for Harbor Packworks"),
    ).toBeDisabled();

    await expect(
      row("Redwood Lab Supply").getByText("New", { exact: true }),
    ).toBeVisible();
    await expect(
      row("Kestrel Components").getByText("Unchanged", { exact: true }),
    ).toBeVisible();
    await expect(row("Kestrel Components")).toContainText(
      "A priority change alone is not new evidence.",
    );
    await expect(
      row("Cedar Motion Systems").getByText("Not observed again", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(row("Cedar Motion Systems")).toContainText(
      "does not mean the event ended",
    );
    await expect(
      row("Quarry Field Services").getByText("Needs review", { exact: true }),
    ).toBeVisible();

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });
});

test("browser choices stay scoped, separate, and portable on reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await page.goto("/signals/inbox"))?.status()).toBe(200);
  const shortlist = page.getByRole("region", { name: "My shortlist" });
  const watchlist = page.getByRole("region", { name: "My watchlist" });
  const reviewList = page.getByRole("region", { name: "My review list" });
  const harbor = page.getByLabel("Decision for Harbor Packworks");
  const cedar = page.getByLabel("Decision for Cedar Motion Systems");
  const quarry = page.getByLabel("Decision for Quarry Field Services");
  const download = page.getByRole("button", {
    name: "Download shortlist (JSON)",
  });
  await expect(shortlist).toContainText("No current opportunities");
  await expect(download).toBeDisabled();
  await expect(harbor).toBeEnabled();
  await harbor.selectOption("watch");
  await cedar.selectOption("watch");
  await expect(quarry.locator('option[value="watch"]')).toHaveCount(0);
  await quarry.selectOption("review");

  await expect(
    shortlist.getByRole("link", { name: "Harbor Packworks" }),
  ).toBeVisible();
  await expect(shortlist).not.toContainText(/Quarry|Cedar/);
  await expect(
    watchlist.getByRole("link", { name: "Cedar Motion Systems" }),
  ).toBeVisible();
  await expect(
    reviewList.getByRole("link", { name: "Quarry Field Services" }),
  ).toBeVisible();
  await page.reload();
  await expect(harbor).toHaveValue("watch");
  await expect(cedar).toHaveValue("watch");
  await expect(quarry).toHaveValue("review");
  await expect(download).toBeEnabled();
  const request = page.waitForEvent("download");
  await download.click();
  const file = await request;
  expect(file.suggestedFilename()).toBe("buyout-synthetic-shortlist.json");
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  expect(payload.mode).toBe("synthetic");
  expect(payload.rows).toMatchObject([
    { companyId: "sim-cedar", evidenceStatus: "historical-only", after: null },
    { companyId: "sim-harbor", evidenceStatus: "current-snapshot" },
  ]);
  expect(payload.rows).toHaveLength(2);
  await harbor.selectOption("");
  await expect(shortlist).toContainText("No current opportunities");
});
