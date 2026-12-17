import { expect, test } from "@playwright/test";

const outage = process.env.PLAYWRIGHT_DB_OUTAGE === "1";

test("the editorial research desk preserves honest modes and the keyboard path to screening", async ({
  page,
  baseURL,
}) => {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
    throw new Error("The design checks use a loopback fixture only.");
  const external: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === origin)
      await route.continue();
    else {
      external.push(route.request().url());
      await route.abort();
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await page.goto("/"))?.status()).toBe(200);
  const heading = page.getByRole("heading", {
    name: "Opportunity radar",
    exact: true,
  });
  await expect(heading).toBeVisible();
  const typography = await heading.evaluate((node) => {
    const style = getComputedStyle(node);
    return { font: style.fontFamily, size: parseFloat(style.fontSize) };
  });
  expect(typography.font).toMatch(/sentient|georgia/i);
  expect(typography.size).toBeGreaterThanOrEqual(60);
  const contrast = await page.evaluate(() => {
    const tokens = getComputedStyle(document.documentElement);
    const luminance = (token: string) => {
      const hex = tokens.getPropertyValue(token).trim();
      const channels = [1, 3, 5].map(
        (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
      );
      const linear = channels.map((channel) =>
        channel <= 0.04045
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
    };
    const pair = (a: string, b: string) => {
      const colors = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (colors[0] + 0.05) / (colors[1] + 0.05);
    };
    return [
      pair("--ink", "--paper"),
      pair("--muted", "--paper"),
      pair("--editorial-accent", "--surface"),
    ];
  });
  for (const ratio of contrast) expect(ratio).toBeGreaterThanOrEqual(4.5);
  await expect(
    page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Opportunity radar" }),
  ).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Skip to research" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await expect(
    page.getByRole("region", { name: "Shanthi Gears" }),
  ).toContainText("Deal terms are illustrative");
  if (outage) {
    await expect(
      page.getByRole("heading", { name: "Screening data unavailable" }),
    ).toBeVisible();
    await expect(
      page.getByText("Sample universe", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Ranked companies" }),
    ).toHaveCount(0);
    expect((await page.request.get("/api/health")).status()).toBe(503);
  } else {
    await expect(page.getByText(/50 fictional companies/)).toBeVisible();
    const jump = page.getByRole("link", { name: "View ranked companies" });
    await jump.focus();
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { name: "Ranked companies", exact: true }),
    ).toBeFocused();
    await page.getByRole("textbox", { name: "Search companies" }).fill("Aster");
    await expect(page.getByRole("table")).toContainText("Aster Precision");
  }
  expect(external).toEqual([]);
});

test("mobile navigation restores focus and opens source research tools at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  expect((await page.goto("/"))?.status()).toBe(200);
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Workspace navigation" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog
    .getByRole("link", { name: "Sourcing signals", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sourcing signals", exact: true }),
  ).toBeVisible();
  await expect(dialog).toHaveCount(0);
  const tools = page.getByRole("navigation", {
    name: "Sourcing research tools",
  });
  for (const [name, href] of [
    ["Compare snapshots in the inbox", "/signals/inbox"],
    ["Open the offline evidence lab", "/signals/evidence-lab"],
    ["Check offline source coverage", "/signals/source-coverage"],
  ]) {
    const link = tools.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test.describe("evidence ledger before hydration", () => {
  test.use({ javaScriptEnabled: false });
  test("trust labels, rank and evidence controls remain intact on narrow screens", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 780 });
    expect((await page.goto("/signals"))?.status()).toBe(200);
    await expect(
      page.getByText("Fictional simulation", { exact: true }),
    ).toBeVisible();
    const triage = page.getByRole("region", { name: "Triage queue" });
    const queue = triage.getByRole("article");
    await expect(queue).toHaveCount(3);
    for (const [index, company, score] of [
      [0, "Kestrel Components", "97"],
      [1, "Harbor Packworks", "74"],
      [2, "Cedar Motion Systems", "72"],
    ] as const) {
      await expect(queue.nth(index)).toHaveAccessibleName(company);
      await expect(
        queue.nth(index).getByText(score, { exact: true }),
      ).toBeVisible();
    }
    const evidence = queue
      .first()
      .getByLabel("Inspect source evidence for Kestrel Components");
    await evidence.focus();
    await page.keyboard.press("Enter");
    await expect(queue.first().getByText("Excerpt SHA-256")).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Workspace links without JavaScript" })
        .getByRole("link", { name: "Filing pilot" }),
    ).toHaveAttribute("href", "/pilot");
    await expect(
      page.getByRole("region", { name: "Needs human review" }),
    ).toContainText("Quarry Field Services");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });
});
