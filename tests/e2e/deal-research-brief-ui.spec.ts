import { expect, test } from "@playwright/test";

const path = "/signals/inbox";

test.beforeEach(({ baseURL }) => {
  if (
    !baseURL ||
    !["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname)
  )
    throw new Error("Draft workflow tests require a loopback fixture.");
});
const harborSha =
  "0e1b8b55bd78324d2febe8c67cefc017ab9cd2f958a35db89dcf0eabc83ff4bb";

test("a narrow-screen analyst explicitly selects a watched event and previews its evidence", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const unexpected: string[] = [];
  const origin = new URL(baseURL!).origin;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (new URL(request.url()).origin === origin && request.method() === "GET")
      await route.continue();
    else {
      unexpected.push(`${request.method()} ${request.url()}`);
      await route.abort();
    }
  });
  expect((await page.goto(path))?.status()).toBe(200);
  const panel = page.getByRole("region", { name: "Draft deal research brief" });
  const picker = panel.getByRole("combobox", {
    name: "Watched event for brief",
  });
  const preview = panel.getByRole("button", { name: "Preview research brief" });
  const download = panel.getByRole("button", {
    name: "Download draft brief (Markdown)",
  });
  const harbor = page.getByLabel("Decision for Harbor Packworks");
  const cedar = page.getByLabel("Decision for Cedar Motion Systems");
  const quarry = page.getByLabel("Decision for Quarry Field Services");
  await expect(panel).toContainText(
    "Fictional research for analyst review only",
  );
  await expect(picker).toBeDisabled();
  await expect(preview).toBeDisabled();
  await expect(download).toBeDisabled();
  await cedar.selectOption("watch");
  await quarry.selectOption("review");
  await expect(picker).toBeDisabled();
  await harbor.selectOption("watch");
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue("");
  await expect(picker.locator("option")).toHaveText([
    "Choose a watched event",
    "Harbor Packworks",
  ]);
  await expect(preview).toBeDisabled();
  await expect(download).toBeDisabled();
  await picker.focus();
  await page.keyboard.press("ArrowDown");
  await expect(picker).toHaveValue("sim-harbor/packaging-unit-report");
  const selected = panel.getByRole("region", {
    name: "Selected evidence: Harbor Packworks",
  });
  await expect(selected.getByText("Exhibit H · p. 2")).toBeVisible();
  await expect(
    selected.getByText("Published", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    selected.getByText("Available to analyst", { exact: true }).first(),
  ).toBeVisible();
  await expect(selected.getByText(harborSha, { exact: true })).toBeVisible();
  await expect(download).toBeDisabled();
  await page.keyboard.press("Tab");
  await expect(preview).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(panel.getByRole("status")).toHaveText(
    "Draft preview ready. Nothing was sent.",
  );
  await expect(preview).toBeFocused();
  const ready = panel.getByRole("region", {
    name: "Draft preview: Harbor Packworks",
  });
  const lineage = panel.getByRole("group", { name: "Evidence lineage" });
  await expect(lineage).toContainText("Fictional fixture");
  await expect(lineage).toContainText("does not authenticate");

  await expect(
    ready.getByRole("heading", { name: "Questions for analyst review" }),
  ).toBeVisible();
  await expect(ready.getByText(harborSha, { exact: true })).toBeVisible();
  await expect(ready.getByText("Later snapshot ID")).toBeHidden();
  await page.keyboard.press("Tab");
  const fingerprints = ready.getByText(
    "Snapshot cutoffs and input fingerprints",
  );
  await expect(fingerprints).toBeFocused();
  await page.keyboard.press("Space");
  await expect(ready.getByText("Later snapshot ID")).toBeVisible();
  await expect(ready.getByText("Shortlist JSON SHA-256")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.keyboard.press("Tab");
  await expect(download).toBeFocused();
  const pending = page.waitForEvent("download");
  await page.keyboard.press("Enter");
  const artifact = await pending;
  expect(artifact.suggestedFilename()).toBe("buyout-synthetic-deal-brief.md");
  expect(await artifact.failure()).toBeNull();

  // The delivered draft was pinned to the full shortlist, not merely the
  // selected event. Even changing another selection invalidates it.
  await cedar.selectOption("");
  await expect(ready).toHaveCount(0);
  await expect(download).toBeDisabled();
  await expect(picker).toHaveValue("sim-harbor/packaging-unit-report");
  await preview.click();
  await expect(download).toBeEnabled();
  await harbor.selectOption("review");
  await expect(ready).toHaveCount(0);
  await expect(picker).toBeDisabled();
  await expect(download).toBeDisabled();
  expect(unexpected).toEqual([]);
});

test("changing Watch to Pass cannot revive a pending draft", async ({
  page,
}) => {
  expect((await page.goto(path))?.status()).toBe(200);
  const harbor = page.getByLabel("Decision for Harbor Packworks");
  const panel = page.getByRole("region", { name: "Draft deal research brief" });
  const picker = panel.getByRole("combobox", {
    name: "Watched event for brief",
  });
  const preview = panel.getByRole("button", { name: "Preview research brief" });
  const download = panel.getByRole("button", {
    name: "Download draft brief (Markdown)",
  });
  await harbor.selectOption("watch");
  await picker.selectOption({ label: "Harbor Packworks" });
  await page.evaluate(() => {
    const original = crypto.subtle.digest.bind(crypto.subtle);
    let started = 0;
    let finished = 0;
    const pause = new Promise<void>((resolve) => {
      document.addEventListener("release-brief-digest", () => resolve(), {
        once: true,
      });
    });
    Object.defineProperty(crypto.subtle, "digest", {
      async value(...args: Parameters<SubtleCrypto["digest"]>) {
        // Next may hash unrelated client data as prefetch completes. Gate only
        // the exact canonical shortlist that this workflow signs and checks.
        if (
          !new TextDecoder()
            .decode(args[1])
            .startsWith('{\n  "format": "buyout-radar-sourcing-shortlist",')
        )
          return original(...args);
        started++;
        document.body.dataset.briefDigestsStarted = String(started);
        if (started === 1) await pause;
        try {
          return await original(...args);
        } finally {
          document.body.dataset.briefDigestsFinished = String(++finished);
        }
      },
    });
  });
  await preview.click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-brief-digests-started",
    "1",
  );
  await expect(panel.getByRole("status")).toHaveText(
    "Preparing a local draft.",
  );
  await harbor.selectOption("pass");
  await expect(download).toBeDisabled();
  await expect(panel.getByRole("status")).toBeEmpty();
  await page.evaluate(() =>
    document.dispatchEvent(new Event("release-brief-digest")),
  );
  // Wait for both the UI input digest and the generation boundary's own
  // revalidation, so the result cannot merely be waiting on the hash.
  await expect(page.locator("body")).toHaveAttribute(
    "data-brief-digests-finished",
    "2",
  );
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(
    panel.getByRole("heading", { name: "Draft preview: Harbor Packworks" }),
  ).toHaveCount(0);
  await expect(panel.getByRole("status")).toBeEmpty();
  await expect(download).toBeDisabled();
});

test.describe("draft preview without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the offline boundary survives without presenting an active download", async ({
    page,
  }) => {
    expect((await page.goto(path))?.status()).toBe(200);
    const panel = page.getByRole("region", {
      name: "Draft deal research brief",
    });
    const notice = panel.locator("noscript p");
    await expect(notice).toBeVisible();
    await expect(notice).toHaveText(
      "Enable JavaScript to preview or download a draft brief.",
    );
    await expect(
      panel.getByRole("combobox", { name: "Watched event for brief" }),
    ).toBeDisabled();
    await expect(
      panel.getByRole("button", { name: "Preview research brief" }),
    ).toBeDisabled();
    await expect(
      panel.getByRole("button", { name: "Download draft brief (Markdown)" }),
    ).toBeDisabled();
  });
});
