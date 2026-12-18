import { expect, test } from "@playwright/test";

test.describe("offline evidence lab", () => {
  test.use({ javaScriptEnabled: false });

  test("saved receipts, source dates and exact locations are readable at 320px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 780 });
    const visited: string[] = [];
    page.on("request", (request) => visited.push(request.url()));
    expect((await page.goto("/signals/evidence-lab"))?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: "Offline evidence lab" }),
    ).toBeVisible();
    await expect(page.getByText("Fixed offline examples")).toBeVisible();
    await expect(page.getByText(/not original publisher bytes/)).toBeVisible();
    const comparison = page.getByRole("region", {
      name: "Compare financial evidence",
    });
    await expect(comparison).toContainText("No reconciliation value selected");
    await expect(comparison).toContainText(
      "Same figure in the compared tables",
    );
    await expect(comparison).toContainText("not a like-for-like table metric");
    for (const value of ["127.99", "20.21"]) {
      await expect(comparison).toContainText(value);
    }
    await expect(comparison).not.toContainText(
      /127\.98|20\.20|243\.48|131\.91/,
    );

    const capture = page
      .getByRole("article")
      .filter({
        hasText: "Reconstructed HTML from published values",
      })
      .first();
    await expect(
      capture.getByText("Source URL as supplied", { exact: true }),
    ).toBeVisible();
    await expect(
      capture.getByText("Source-published time", { exact: true }),
    ).toBeVisible();
    await expect(capture.getByText("Supplied capture time")).toHaveCount(0);
    await expect(
      page.getByText(/no recorded retrieval or processing times/),
    ).toBeVisible();
    await expect(
      capture.getByText("Location in the original publication"),
    ).toBeVisible();
    await expect(
      capture.getByText("Supplied HTML SHA-256", { exact: true }),
    ).toBeVisible();
    const detail = capture.locator("summary").first();
    await detail.focus();
    await page.keyboard.press("Enter");
    await expect(
      capture.getByText("Exact table location", { exact: true }).first(),
    ).toBeVisible();
    await expect(
      capture.getByText(/one-based saved document grid/).first(),
    ).toBeVisible();
    await expect(
      capture.getByText(/Canonical excerpt text SHA-256:/).first(),
    ).toBeVisible();

    const press = page.getByRole("article", { name: "Issuer press summary" });
    const pressDetail = press.locator("summary").first();
    await pressDetail.focus();
    await page.keyboard.press("Enter");
    await expect(
      press.getByText(/Exact passage location:/).first(),
    ).toBeVisible();
    await expect(press).toContainText("127.98");
    await expect(press).toContainText("20.20");

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    const current = new URL(page.url()).origin;
    expect(visited.filter((url) => new URL(url).origin !== current)).toEqual(
      [],
    );
  });
});
