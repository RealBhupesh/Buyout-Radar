import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { DEFAULT_BUY_BOX } from "../../apps/web/lib/research";

const simulateOutage = process.env.PLAYWRIGHT_DB_OUTAGE === "1";
async function expectNoPageOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("public home, pilot, evidence and underwriting round trip", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  expect((await page.goto("/"))?.status()).toBe(200);
  const dossier = page.getByRole("region", { name: "Shanthi Gears" });
  await expect(
    dossier.getByRole("link", { name: "Open Shanthi Gears dossier" }),
  ).toHaveAttribute("href", "/pilot/pilot-shanthi-gears");
  await expect(dossier).toContainText("Deal terms are illustrative");
  if (simulateOutage) {
    await expect(
      page.getByRole("heading", { name: "Screening data unavailable" }),
    ).toBeVisible();
    await expect(
      page.getByText("Sample universe", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "Ranked companies" }),
    ).toHaveCount(0);
    for (const path of ["/api/health", "/api/companies"]) {
      const response = await page.request.get(path);
      expect(response.status()).toBe(503);
      expect(response.headers()["cache-control"]).toBe("no-store");
    }
  } else {
    await expect(
      page.getByText("50 fictional companies", { exact: false }),
    ).toBeVisible();
  }
  await expectNoPageOverflow(page);
  await dossier.getByRole("link", { name: "Browse filing pilot" }).click();
  await expect(
    page.getByRole("heading", { name: "Filing pilot" }),
  ).toBeVisible();
  await page
    .getByRole("heading", { name: "Shanthi Gears", exact: true })
    .getByRole("link")
    .click();
  await expect(
    page.getByRole("heading", { name: "Shanthi Gears", exact: true }),
  ).toBeVisible();
  await expectNoPageOverflow(page);
  const fact = page.getByRole("button", {
    name: "Inspect FY2026 revenue",
    exact: true,
  });
  await fact.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("SHA-256");
  await expect(
    dialog.getByRole("link", { name: "Open original filing" }),
  ).toHaveAttribute("href", /^https:\/\/www\.shanthigears\.com\/.+#page=\d+$/);
  await page.keyboard.press("Escape");
  await expect(fact).toBeFocused();

  await page.getByRole("link", { name: "Open underwriting model" }).click();
  await expect(
    page.getByRole("heading", { name: "Shanthi Gears underwriting" }),
  ).toBeVisible();
  await expect(
    page.getByText("Filing-backed scenario · Independent review pending"),
  ).toBeVisible();
  await expect(
    page.getByText("hypothetical acquisition", { exact: false }),
  ).toBeVisible();
  await expectNoPageOverflow(page);
  await page.getByRole("link", { name: "Shanthi Gears", exact: true }).click();
  await page
    .getByRole("link", { name: "Official filing pilot", exact: true })
    .click();
  await page.getByRole("link", { name: "Back to Radar" }).click();
  await expect(dossier).toBeVisible();
});

test("saved pilot and all local notes remain backed up while screening is down", async ({
  page,
}) => {
  test.skip(!simulateOutage, "Requires offline database mode");
  await page.goto("/");
  await page.evaluate(
    (box) => {
      localStorage.setItem("buyout:buybox:v1", JSON.stringify(box));
      localStorage.setItem("buyout:saved:v1", JSON.stringify(["demo-01"]));
      localStorage.setItem(
        "buyout:note:demo-01:v1",
        JSON.stringify("Synthetic offline test note"),
      );
    },
    { ...DEFAULT_BUY_BOX, readiness: "unfunded" },
  );
  await page.getByRole("link", { name: "Open Shanthi Gears dossier" }).click();
  await page
    .getByRole("button", { name: "Save research", exact: true })
    .click();
  await page.getByRole("link", { name: "Saved research", exact: true }).click();
  await expect(
    page.getByText("Showing saved pilot profiles only"),
  ).toBeVisible();
  await expect(
    page.getByText(/Model status filtering is paused/),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Saved filing pilot" }),
  ).toContainText("Shanthi Gears");
  await expect(page.getByText("Aster Precision")).toHaveCount(0);
  await page.getByRole("button", { name: "Backup & restore" }).click();
  const backup = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download backup" }).click();
  const content = await readFile((await (await backup).path())!, "utf8");
  expect(content).toContain("demo-01");
  expect(content).toContain("Synthetic offline test note");
  expect(content).toContain("pilot-shanthi-gears");
  expect(content).toContain("unfunded");
});

test("first input waits for browser hydration instead of losing a selection", async ({
  page,
}) => {
  test.skip(simulateOutage, "Requires a populated demo universe");
  for (const path of ["/", "/company/demo-01"]) {
    let enableScripts!: () => void;
    const scripts = new Promise<void>((resolve) => {
      enableScripts = resolve;
    });
    const js = /\/_next\/static\/.*\.js(?:\?|$)/;
    await page.route(js, async (route) => {
      await scripts;
      await route.continue();
    });
    try {
      await page.goto(path, { waitUntil: "commit" });
      if (path === "/") {
        const mapFocus = page.getByRole("combobox", {
          name: "Focus a company on map",
        });
        const sector = page.getByRole("combobox", {
          name: "Sector",
          exact: true,
        });
        await expect(mapFocus).toBeDisabled();
        await expect(sector).toBeDisabled();
        enableScripts();
        await mapFocus.selectOption("demo-01");
        await expect(page.locator(".map-focus")).toContainText(
          "Aster Precision",
        );
        await sector.selectOption("Industrials");
        await expect(sector).toHaveValue("Industrials");
      } else {
        const growth = page.getByRole("slider", {
          name: "Revenue growth",
          exact: true,
        });
        await expect(growth).toBeDisabled();
        enableScripts();
        await growth.fill("0.15");
        await expect(growth.locator("..")).toContainText("15.0%");
      }
    } finally {
      enableScripts();
      await page.unrouteAll({ behavior: "wait" });
    }
  }
});
