import { readFile } from "node:fs/promises";
import { expect, test, type Locator, type Page } from "@playwright/test";

const inbox = "/signals/inbox";
const emptyShortlist = "No current opportunities on your shortlist yet.";
const unavailable =
  "Browser storage is unavailable. Decisions last until reload.";
const malformed = "Saved decisions for this snapshot could not be verified.";
const outage = process.env.PLAYWRIGHT_DB_OUTAGE === "1";
const harborDigest =
  "0e1b8b55bd78324d2febe8c67cefc017ab9cd2f958a35db89dcf0eabc83ff4bb";

function overview(page: Page) {
  return {
    shortlist: page.getByRole("region", { name: "My shortlist" }),
    watchlist: page.getByRole("region", { name: "My watchlist" }),
    review: page.getByRole("region", { name: "My review list" }),
    json: page.getByRole("button", { name: "Download shortlist (JSON)" }),
    csv: page.getByRole("button", { name: "Download shortlist (CSV)" }),
  };
}

function card(page: Page, company: string) {
  return page.getByRole("article", { name: company, exact: true });
}

async function openInbox(page: Page) {
  expect((await page.goto(inbox))?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "Analyst sourcing inbox", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Fictional simulation", { exact: true }),
  ).toBeVisible();
}

async function choose(page: Page, company: string, option: string) {
  const control = card(page, company).getByRole("combobox", {
    name: "Decision for " + company,
    exact: true,
  });
  await expect(control).toBeEnabled();
  await control.selectOption({ label: option });
}

async function assertNoExport(raw: Locator) {
  // Empty export may be withheld entirely or disabled, never active.
  if ((await raw.count()) > 0) await expect(raw).toBeDisabled();
}

async function download(page: Page, button: Locator, extension: string) {
  await expect(button).toBeEnabled();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button.click(),
  ]);
  expect(file.suggestedFilename()).toBe(
    "buyout-synthetic-shortlist." + extension,
  );
  expect(await file.failure()).toBeNull();
  const path = await file.path();
  if (!path) throw new Error("Download has no local file.");
  return readFile(path, "utf8");
}

test("two fixture snapshots, review/watch decisions and portable evidence survive a DB outage", async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("Expected loopback fixture.");
  const external: string[] = [];
  const origin = new URL(baseURL).origin;
  await page.route("**/*", async (route) => {
    if (new URL(route.request().url()).origin === origin)
      await route.continue();
    else {
      external.push(new URL(route.request().url()).origin);
      await route.abort();
    }
  });
  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(outage ? 503 : 200);
  if (outage) expect(health.headers()["cache-control"]).toBe("no-store");

  await openInbox(page);
  await expect(page.getByText("Earlier cutoff", { exact: true })).toBeVisible();
  await expect(page.getByText("Later cutoff", { exact: true })).toBeVisible();
  const state = overview(page);
  await expect(state.shortlist.getByText(emptyShortlist)).toBeVisible();
  await assertNoExport(state.json);
  await assertNoExport(state.csv);
  for (const [label, status] of [
    ["Redwood Lab Supply", "New"],
    ["Harbor Packworks", "Changed"],
    ["Kestrel Components", "Unchanged"],
    ["Cedar Motion Systems", "Not observed again"],
    ["Quarry Field Services", "Needs review"],
  ]) {
    await expect(
      card(page, label).getByText(status, { exact: true }),
    ).toBeVisible();
  }

  await expect(card(page, "Cedar Motion Systems")).toContainText(
    /does not mean the event ended, was withdrawn or never happened/,
  );
  await expect(card(page, "Kestrel Components")).toContainText(
    /priority change alone is not new evidence/,
  );

  const harbor = card(page, "Harbor Packworks");
  await harbor.getByText("Compare source evidence", { exact: true }).click();
  await expect(
    harbor.getByRole("region", { name: "Earlier evidence" }),
  ).toBeVisible();
  await expect(
    harbor.getByRole("region", { name: "Later evidence" }),
  ).toContainText(harborDigest);

  await choose(page, "Harbor Packworks", "Watch");
  await choose(page, "Cedar Motion Systems", "Watch");
  await choose(page, "Quarry Field Services", "Review");
  await expect(state.shortlist).toContainText("Harbor Packworks");
  await expect(state.shortlist).not.toContainText(
    /Cedar Motion Systems|Quarry Field Services/,
  );
  await expect(state.watchlist).toContainText("Cedar Motion Systems");
  await expect(state.review).toContainText("Quarry Field Services");

  await page.reload();
  await expect(state.shortlist).toContainText("Harbor Packworks");
  await expect(state.watchlist).toContainText("Cedar Motion Systems");
  await expect(state.review).toContainText("Quarry Field Services");

  const json = await download(page, state.json, "json");
  const result = JSON.parse(json);
  expect(result).toMatchObject({
    format: "buyout-radar-sourcing-shortlist",
    version: 1,
    mode: "synthetic",
    prior: { snapshotId: expect.stringMatching(/^[a-f0-9]{64}$/) },
    current: { snapshotId: expect.stringMatching(/^[a-f0-9]{64}$/) },
  });
  expect(result.prior.snapshotId).not.toBe(result.current.snapshotId);
  expect(Date.parse(result.prior.asOf)).toBe(
    Date.parse("2026-12-17T09:00:00Z"),
  );
  expect(Date.parse(result.current.asOf)).toBe(
    Date.parse("2026-12-18T09:00:00Z"),
  );
  expect(result.rows).toHaveLength(2);
  expect(result.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        companyId: "sim-harbor",
        comparisonStatus: "changed",
        evidenceStatus: "current-snapshot",
      }),
      expect.objectContaining({
        companyId: "sim-cedar",
        comparisonStatus: "not-reobserved",
        evidenceStatus: "historical-only",
        after: null,
      }),
    ]),
  );
  expect(json).toContain(harborDigest);
  expect(json).not.toMatch(
    /sim-quarry|No buyer selection or closed sale is announced/,
  );

  const csv = await download(page, state.csv, "csv");
  expect(csv).toContain("source_sha256");
  expect(csv).toContain(harborDigest);
  expect(csv).toContain("historical-only");
  expect(csv).not.toMatch(
    /sim-quarry|No buyer selection or closed sale is announced/,
  );
  expect(external).toEqual([]);
});

test("unavailable browser storage is explicit and does not become a persisted decision", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (
        this === window.localStorage &&
        key.startsWith("buyout-sourcing-inbox:v1:")
      )
        throw new DOMException(
          "Synthetic storage failure",
          "QuotaExceededError",
        );
      return original.call(this, key, value);
    };
  });
  await openInbox(page);
  const state = overview(page);
  await choose(page, "Harbor Packworks", "Watch");
  await expect(
    page.getByRole("status").filter({ hasText: unavailable }),
  ).toBeVisible();
  await expect(state.shortlist).toContainText("Harbor Packworks");
  await page.reload();
  await expect(state.shortlist.getByText(emptyShortlist)).toBeVisible();
  await assertNoExport(state.json);
  await assertNoExport(state.csv);
});

test("malformed saved decisions are not silently restored or exported", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.getItem;
    Storage.prototype.getItem = function (key: string) {
      if (
        this === window.localStorage &&
        key.startsWith("buyout-sourcing-inbox:v1:")
      )
        return "{invalid decision data";
      return original.call(this, key);
    };
  });
  await openInbox(page);
  const state = overview(page);
  await expect(
    page.getByRole("status").filter({ hasText: malformed }),
  ).toBeVisible();
  await expect(state.shortlist.getByText(emptyShortlist)).toBeVisible();
  await assertNoExport(state.json);
  await assertNoExport(state.csv);
});
