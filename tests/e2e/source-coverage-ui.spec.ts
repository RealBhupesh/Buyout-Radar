import { expect, test } from "@playwright/test";

const routePath = "/signals/source-coverage";

test.use({ javaScriptEnabled: false });

test("fictional coverage reads at 320px with no JavaScript, no network sources, and honest time/visibility", async ({
  page,
  baseURL,
}) => {
  if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1")
    throw new Error("Source coverage tests require a loopback fixture.");
  const blocked: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === "GET")
      await route.continue();
    else {
      blocked.push(`${request.method()} ${request.url()}`);
      await route.abort();
    }
  });
  await page.setViewportSize({ width: 320, height: 780 });
  expect((await page.goto(routePath))?.status()).toBe(200);
  await expect(
    page.getByRole("heading", {
      name: "Approved-source coverage",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText(/Fictional offline checks/)).toBeVisible();
  await expect(
    page.getByText(
      /does not show that an event did not happen or was withdrawn/,
    ),
  ).toBeVisible();
  const complete = page.getByRole("region", {
    name: "Complete supplied sample",
  });
  const partial = page.getByRole("region", { name: "Partial supplied sample" });
  await expect(
    complete.getByText("Complete supplied list", { exact: true }),
  ).toBeVisible();
  await expect(
    partial.getByText("Partial supplied list", { exact: true }),
  ).toBeVisible();
  await expect(complete.getByText("7 sources", { exact: true })).toBeVisible();
  await expect(complete.getByText("6 sources", { exact: true })).toBeVisible();
  await expect(
    complete.getByText("2026-12-18 09:00:00 UTC", { exact: true }).first(),
  ).toBeVisible();

  for (const [name, status] of [
    ["Aster Turbine notices", "Within freshness target"],
    ["Birch Materials disclosures", "Available after freshness target"],
    ["Canyon Tools updates", "Older than freshness target"],
    ["Dune Pump releases", "Held for review"],
    ["Elm Valve notices", "No observation by cutoff"],
    ["Granite Fastener bulletins", "Not eligible"],
  ]) {
    const card = complete.getByRole("article", { name, exact: true });
    await expect(card.getByText(status, { exact: true })).toBeVisible();
    await expect(
      card.getByText("Analyst next step:", { exact: true }),
    ).toBeVisible();
  }
  await expect(
    complete.getByRole("article", {
      name: "Fieldstone Components announcements",
    }),
  ).toContainText("outside its effective dates at the cutoff");
  const canyon = complete.getByRole("article", {
    name: "Canyon Tools updates",
  });
  await expect(
    canyon.getByText("2026-12-16 11:00:00 UTC", { exact: true }),
  ).toBeVisible();
  await expect(
    canyon.getByText("2026-12-16 11:30:00 UTC", { exact: true }),
  ).toBeVisible();
  await expect(
    canyon.getByText("2026-12-18 08:45:00 UTC", { exact: true }),
  ).toBeVisible();
  const dune = complete.getByRole("article", { name: "Dune Pump releases" });
  await expect(
    dune.getByText("No exact publication time", { exact: true }),
  ).toBeVisible();
  await expect(
    dune.getByText("First available to analyst", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dune.getByText("First recorded in supplied sample", { exact: true }),
  ).toBeVisible();
  const elm = complete.getByRole("article", { name: "Elm Valve notices" });
  await expect(elm).toContainText(
    "1 later observation excluded from this cutoff.",
  );
  await expect(elm.getByText("2026-12-18 09:01:00 UTC")).toHaveCount(0);
  await expect(
    partial.getByRole("article", { name: "Elm Valve notices" }),
  ).toContainText("Not visible in this sample");
  await expect(
    partial.getByText("No observation by cutoff", { exact: true }),
  ).toHaveCount(0);

  const disclosure = canyon.getByLabel("Provenance for Canyon Tools updates");
  await expect(canyon.getByText("Illustrative evidence SHA-256")).toBeHidden();
  await disclosure.focus();
  await expect(disclosure).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(canyon.getByText("Illustrative evidence SHA-256")).toBeVisible();
  await expect(disclosure).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  const jump = page.getByRole("link", { name: "Partial supplied sample" });
  await jump.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#coverage-partial$/);
  await expect(
    partial.getByRole("heading", { name: "Partial supplied sample" }),
  ).toBeFocused();
  expect(await page.content()).not.toContain(".example.invalid");
  expect(blocked).toEqual([]);
});
