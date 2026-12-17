import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const harbor = {
  name: "Harbor Packworks",
  key: "sim-harbor/packaging-unit-report",
  sourceId: "harbor-board-confirmation",
  sha256: "0e1b8b55bd78324d2febe8c67cefc017ab9cd2f958a35db89dcf0eabc83ff4bb",
  locator: "Exhibit H · p. 2",
  publishedOn: "2026-12-18T07:10:00.000Z",
  availableOn: "2026-12-18T07:45:00.000Z",
};
const cedar = {
  name: "Cedar Motion Systems",
  key: "sim-cedar/leadership-transition",
};
const networkAttempt = "DEAL_BRIEF_RELEASE_NETWORK_ATTEMPT";
const offlineGuard =
  "data:text/javascript," +
  encodeURIComponent(`
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function deny() {
  process.stderr.write("${networkAttempt}\\n");
  throw new Error("No network in the deal-brief release proof.");
}
globalThis.fetch = deny;
net.Socket.prototype.connect = deny;
net.Server.prototype.listen = deny;
tls.connect = deny;
dgram.createSocket = deny;
for (const method of ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "reverse"]) {
  dns[method] = deny;
  dns.promises[method] = deny;
}
syncBuiltinESMExports();
`);

function sha(bytes: Buffer) {
  return createHash("sha256").update(bytes).digest("hex");
}

function replay(
  bytes: Buffer,
  scope: { scopeId: string; snapshotId: string; event: string; sha256: string },
  timezone = "UTC",
) {
  const run = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      offlineGuard,
      "pipeline/sourcing-deal-brief.ts",
      "--scope=" + scope.scopeId,
      "--snapshot=" + scope.snapshotId,
      "--event=" + scope.event,
      "--expect-sha256=" + scope.sha256,
      "--format=md",
    ],
    {
      cwd: repo,
      input: bytes,
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: "test",
        NO_COLOR: "1",
        LANG: "C.UTF-8",
        TZ: timezone,
      },
    },
  );
  if (run.error) throw run.error;
  expect(run.signal).toBeNull();
  expect(run.stderr.toString()).not.toContain(networkAttempt);
  return run;
}
async function chooseWatch(page: Page, company: string) {
  const select = page.getByRole("combobox", {
    name: "Decision for " + company,
    exact: true,
  });
  await expect(select).toBeEnabled();
  await select.selectOption({ label: "Watch" });
}

async function downloaded(page: Page, button: Locator, filename: string) {
  await expect(button).toBeEnabled();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button.click(),
  ]);
  expect(file.suggestedFilename()).toBe(filename);
  expect(await file.failure()).toBeNull();
  const filePath = await file.path();
  if (!filePath) throw new Error("Expected a local fixture download.");
  return readFile(filePath);
}

test("an outage-safe browser brief exactly replays from the downloaded pinned shortlist", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(45_000);
  if (!baseURL) throw new Error("Expected loopback-only fixture.");
  const origin = new URL(baseURL).origin;
  expect(new URL(origin).hostname).toBe("127.0.0.1");
  const blocked: string[] = [];
  await page.route("**/*", async (route) => {
    const destination = new URL(route.request().url());
    if (destination.origin === origin) await route.continue();
    else {
      blocked.push(destination.origin);
      await route.abort();
    }
  });
  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(503);
  expect(health.headers()["cache-control"]).toBe("no-store");
  expect((await page.goto("/signals/inbox"))?.status()).toBe(200);
  await expect(
    page.getByText("Fictional simulation", { exact: true }),
  ).toBeVisible();

  await chooseWatch(page, harbor.name);
  await chooseWatch(page, cedar.name);
  const json = await downloaded(
    page,
    page.getByRole("button", {
      name: "Download shortlist (JSON)",
      exact: true,
    }),
    "buyout-synthetic-shortlist.json",
  );
  const shortlist = JSON.parse(json.toString("utf8"));
  expect(shortlist).toMatchObject({
    format: "buyout-radar-sourcing-shortlist",
    mode: "synthetic",
    rows: expect.arrayContaining([
      expect.objectContaining({
        dedupeKey: harbor.key,
        evidenceStatus: "current-snapshot",
        after: expect.objectContaining({
          sources: expect.arrayContaining([
            {
              sourceId: harbor.sourceId,
              kind: "primary",
              sha256: harbor.sha256,
              locator: harbor.locator,
              publishedOn: harbor.publishedOn,
              availableOn: harbor.availableOn,
            },
          ]),
        }),
      }),
      expect.objectContaining({
        dedupeKey: cedar.key,
        evidenceStatus: "historical-only",
        after: null,
      }),
    ]),
  });
  const pin = {
    scopeId: shortlist.scopeId,
    snapshotId: shortlist.current.snapshotId,
    event: harbor.key,
    sha256: sha(json),
  };
  const draft = page.getByRole("region", { name: "Draft deal research brief" });
  await draft
    .getByRole("combobox", { name: "Watched event for brief" })
    .selectOption(harbor.key);
  await draft.getByRole("button", { name: "Preview research brief" }).click();
  await expect(
    draft.getByText(harbor.locator, { exact: false }).first(),
  ).toBeVisible();
  const preview = draft.getByRole("region", {
    name: "Draft preview: " + harbor.name,
    exact: true,
  });
  await expect(preview.getByText(harbor.sha256, { exact: true })).toBeVisible();
  await preview
    .getByText("Snapshot cutoffs and input fingerprints", { exact: true })
    .click();
  await expect(preview.getByText(pin.sha256, { exact: true })).toBeVisible();
  const markdown = await downloaded(
    page,
    draft.getByRole("button", { name: "Download draft brief (Markdown)" }),
    "buyout-synthetic-deal-brief.md",
  );
  const rendered = markdown.toString("utf8");
  for (const evidence of [
    "- Company ID: sim-harbor",
    "- Event ID: packaging-unit-report",
    harbor.sourceId,
    harbor.sha256,
    harbor.locator,
    harbor.publishedOn,
    harbor.availableOn,
    pin.sha256,
    pin.snapshotId,
  ]) {
    expect(rendered).toContain(evidence);
  }
  expect(rendered).toMatch(/fictional|synthetic/i);
  expect(rendered).toMatch(/draft/i);
  expect(rendered).not.toMatch(
    /sim-cedar|sim-quarry|closed sale is announced/i,
  );

  const independentlyRendered = replay(json, pin, "Asia/Kolkata");
  expect(
    independentlyRendered.status,
    independentlyRendered.stderr.toString(),
  ).toBe(0);
  expect(independentlyRendered.stderr.toString()).toBe("");
  expect(independentlyRendered.stdout).toEqual(markdown);

  const stale = replay(json, {
    ...pin,
    snapshotId: shortlist.prior.snapshotId,
  });
  const altered = replay(Buffer.concat([json, Buffer.from("\n")]), pin);
  const historical = replay(json, { ...pin, event: cedar.key });
  // A freshly pinned string cannot establish public-filing collection custody.
  const relabeled = Buffer.from(
    JSON.stringify({ ...shortlist, mode: "filing" }),
  );
  const unprovenLineage = replay(relabeled, { ...pin, sha256: sha(relabeled) });
  for (const refused of [stale, altered, historical, unprovenLineage]) {
    expect([2, 3]).toContain(refused.status);
    expect(refused.stdout).toHaveLength(0);
    expect(refused.stderr.toString()).not.toContain(harbor.sha256);
  }
  expect(stale.status).toBe(2);
  expect(JSON.parse(stale.stderr.toString())).toEqual({
    status: "invalid",
    reason: "shortlist-snapshot-mismatch",
  });
  expect(altered.status).toBe(2);
  expect(JSON.parse(altered.stderr.toString())).toEqual({
    status: "invalid",
    reason: "shortlist-pin-mismatch",
  });
  expect(historical.status).toBe(3);
  expect(JSON.parse(historical.stderr.toString())).toEqual({
    status: "review-required",
    reason: "historical-only",
  });
  expect(unprovenLineage.status).toBe(3);
  expect(JSON.parse(unprovenLineage.stderr.toString())).toEqual({
    status: "review-required",
    reason: "lineage-not-attested",
  });
  expect(blocked).toEqual([]);
});
