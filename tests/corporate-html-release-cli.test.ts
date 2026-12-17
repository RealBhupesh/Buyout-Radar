import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = fileURLToPath(new URL("../", import.meta.url));
const exactInput = readFileSync(
  new URL("./fixtures/acceptance-corporate-release.json", import.meta.url),
  "utf8",
);
const capture = JSON.parse(exactInput) as {
  kind: "press-release";
  sourceUrl: string;
  html: string;
  fetchedOn: string;
};
const expectedPin =
  "b83c5a5ebd07da44535538a91f890dedf78f6d7e31fa1d25499a3876084490ef";
const sha = (bytes: string) => createHash("sha256").update(bytes).digest("hex");
const networkAttempt = "OFFLINE_RELEASE_NETWORK_ATTEMPT";
const guarded = `
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function denied() {
  process.stderr.write("${networkAttempt}\\n");
  throw new Error("Network is prohibited in saved-HTML acceptance.");
}
globalThis.fetch = denied;
net.Socket.prototype.connect = denied;
net.Server.prototype.listen = denied;
tls.connect = denied;
dgram.createSocket = denied;
for (const method of ["lookup", "lookupService", "resolve", "resolve4", "resolve6", "reverse"]) {
  dns[method] = denied;
  dns.promises[method] = denied;
}
syncBuiltinESMExports();
`;
const offline = "data:text/javascript," + encodeURIComponent(guarded);
const allowed = "--allow-host=issuer.invalid";
const pin = "--expect-sha256=" + expectedPin;
const extract = "pipeline/sourcing-parse-html.ts";

function run(body: string, flags: string[], timezone = "UTC") {
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      offline,
      extract,
      ...flags,
    ],
    {
      cwd: repo,
      input: body,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        SystemRoot: process.env.SystemRoot,
        LANG: "C.UTF-8",
        NODE_ENV: "test",
        TZ: timezone,
      },
    },
  );
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  expect(result.stderr).not.toContain(networkAttempt);
  return result;
}

it("replays a full saved page byte-identically without a provider or network", () => {
  expect(sha(exactInput)).toBe(expectedPin);
  const one = run(exactInput, [allowed, pin]);
  const two = run(exactInput, [allowed, pin], "Pacific/Kiritimati");
  expect(one.status).toBe(0);
  expect(two.status).toBe(0);
  expect(one.stderr).toBe("");
  expect(two.stderr).toBe("");
  expect(one.stdout).toBe(two.stdout);
  const report = JSON.parse(one.stdout);
  expect(report).toMatchObject({
    status: "parsed",
    inputSha256: expectedPin,
    providedPinMatched: true,
    source: {
      url: capture.sourceUrl,
      title: "Fictional Release Fixture · Strategic review",
      publishedOn: "2026-12-16",
      sha256: sha(capture.html),
    },
    facts: [],
    warnings: [],
  });
  expect(report.boundary).toMatch(/supplied|offline/i);
  expect(report.passages).toHaveLength(3);
  expect(report.passages[0]).toMatchObject({
    locator: { kind: "passage", container: "article", paragraphIndex: 1 },
    excerpt:
      "The board announced a review of the fictional motion-controls unit. It did not announce a transaction.",
    source: { sha256: sha(capture.html) },
  });
  for (const passage of report.passages) {
    expect(passage.excerptSha256).toBe(sha(passage.excerpt));
  }
  expect(one.stdout).not.toMatch(
    /assets\.issuer\.invalid|not evidence\.|<!doctype/i,
  );
}, 30_000);

it("reports an unsupported saved page for review and refuses altered pinned bytes", () => {
  const unhelpfulCapture = JSON.stringify({
    ...capture,
    html: "<!doctype html><html><head><title>Fictional landing page</title></head><body><h1>Investor library</h1><p>There is no dated release here.</p></body></html>",
  });
  const review = run(unhelpfulCapture, [allowed]);
  expect(review.status).toBe(3);
  expect(review.stderr).toBe("");
  const reason = JSON.parse(review.stdout);
  expect(reason).toMatchObject({
    status: "review",
    source: { publishedOn: null },
    facts: [],
    passages: [],
  });
  expect(reason.warnings).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ code: "missing-publication-date" }),
      expect.objectContaining({ code: "missing-or-ambiguous-press-container" }),
    ]),
  );

  const tampered = run(exactInput + " ", [allowed, pin]);
  expect(tampered.status).toBe(2);
  const rejected = JSON.parse(tampered.stdout);
  expect(rejected).toMatchObject({
    status: "invalid",
    source: null,
    facts: [],
    passages: [],
    inputSha256: sha(exactInput + " "),
    providedPinMatched: false,
    warnings: [{ code: "capture-envelope-pin-mismatch", locator: null }],
  });
  expect(tampered.stdout).not.toContain("motion-controls unit");

  const noPolicy = run(exactInput, []);
  expect(noPolicy.status).toBe(2);
  expect(noPolicy.stdout).toBe("");
  expect(noPolicy.stderr).toMatch(/--allow-host=/);

  const otherHost = run(exactInput, ["--allow-host=unrelated.invalid"]);
  expect(otherHost.status).toBe(2);
  expect(JSON.parse(otherHost.stdout)).toMatchObject({
    status: "invalid",
    source: null,
    facts: [],
    passages: [],
    warnings: expect.arrayContaining([
      expect.objectContaining({ code: "unapproved-source-url" }),
    ]),
  });
}, 30_000);
