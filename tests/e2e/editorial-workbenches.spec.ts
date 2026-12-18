import { expect, test } from "@playwright/test";

const workbenches = [
  {
    route: "/signals/inbox",
    title: "Analyst sourcing inbox",
    boundary: "Fictional simulation",
  },
  {
    route: "/signals/source-coverage",
    title: "Approved-source coverage",
    boundary: "Complete supplied list",
  },
  {
    route: "/signals/evidence-lab",
    title: "Offline evidence lab",
    boundary: "Fixed offline examples",
  },
] as const;

test.beforeEach(({ baseURL }) => {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
    throw new Error("The workbench design checks require a loopback fixture.");
});

test.describe("editorial evidence workbenches without hydration", () => {
  test.use({ javaScriptEnabled: false });

  for (const width of [320, 1280]) {
    test(`all workbench titles and trust labels stay readable at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 800 });
      for (const { route, title, boundary } of workbenches) {
        expect((await page.goto(route))?.status()).toBe(200);
        const heading = page.getByRole("heading", { name: title, exact: true });
        await expect(heading).toBeInViewport();
        const typography = await heading.evaluate((element) => {
          const css = getComputedStyle(element);
          return [css.fontFamily, Number.parseFloat(css.fontSize)] as const;
        });
        expect(typography[0]).toMatch(/sentient|georgia/i);
        expect(typography[1]).toBeGreaterThanOrEqual(width === 320 ? 36 : 60);
        await expect(page.getByText(boundary, { exact: true })).toBeVisible();
        const back = page.getByRole("link", {
          name: "Back to sourcing signals",
          exact: true,
        });
        expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      }
    });
  }
});

test("the redesigned draft keeps evidence, touch targets, and stale-choice guards", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  expect((await page.goto("/signals/inbox"))?.status()).toBe(200);
  const harbor = page.getByLabel("Decision for Harbor Packworks");
  const panel = page.getByRole("region", { name: "Draft deal research brief" });
  const picker = panel.getByRole("combobox", {
    name: "Watched event for brief",
  });
  const preview = panel.getByRole("button", { name: "Preview research brief" });
  const download = panel.getByRole("button", {
    name: "Download draft brief (Markdown)",
  });
  await expect(download).toBeDisabled();
  await harbor.selectOption("watch");
  await picker.selectOption({ label: "Harbor Packworks" });
  await expect(
    panel.getByRole("region", { name: "Selected evidence: Harbor Packworks" }),
  ).toContainText("Exhibit H · p. 2");
  await preview.focus();
  await page.keyboard.press("Enter");
  const draft = panel.getByRole("region", {
    name: "Draft preview: Harbor Packworks",
  });
  await expect(
    draft.getByRole("heading", { name: "Questions for analyst review" }),
  ).toBeVisible();
  await expect(preview).toBeFocused();
  await expect(download).toBeEnabled();
  for (const control of [picker, preview, download])
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await harbor.selectOption("pass");
  await expect(draft).toHaveCount(0);
  await expect(download).toBeDisabled();
});
