import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = fileURLToPath(new URL("../", import.meta.url));
const offlineAttempt = "COLLECTION_RELEASE_NETWORK_ATTEMPT";
const guard =
  "data:text/javascript," +
  encodeURIComponent(`
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function deny() {
  process.stderr.write("${offlineAttempt}\\n");
  throw new Error("Network denied in offline collection release proof.");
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
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

function run(mode: "lifecycle" | "failure", timezone = "UTC") {
  const child = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      guard,
      "tests/fixtures/offline-collection-release-runner.ts",
      mode,
    ],
    {
      cwd: repo,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        LANG: "C.UTF-8",
        NO_COLOR: "1",
        NODE_ENV: "test",
        TZ: timezone,
      },
    },
  );
  if (child.error) throw child.error;
  expect(child.signal).toBeNull();
  expect(child.stderr).not.toContain(offlineAttempt);
  expect(child.status, child.stderr).toBe(0);
  expect(child.stderr).toBe("");
  return child.stdout;
}

it("reproduces the offline capture receipt, reviewed draft and inbox in a clean process", () => {
  const left = run("lifecycle");
  const right = run("lifecycle", "Asia/Kolkata");
  expect(right).toBe(left);
  const proof = JSON.parse(left);
  expect(proof).toMatchObject({
    transportCalls: 1,
    receipt: {
      schemaVersion: 1,
      sourceId: "release-notice",
      companyId: "fictional-stone",
      sourceUrl: "https://release.issuer.invalid/notices/review",
      parserKind: "press-release",
      sourceKind: "primary",
      fetchedOn: "2025-10-17T07:40:05.000Z",
      contentType: "text/html",
      htmlSha256:
        "1154b75fb40c265952559352cd54b2d91a6fbda0e53ffc54c83d423e1fdd26f1",
      byteCount: 409,
    },
    receiptSha256:
      "df1421ef1dabc789973f689dc922b8a605f6c0a1029954f01c01b31d676e778f",
    sourceSha256:
      "18b08fa0253ce909fa3f7d6bace9b66fea2ebd1a67e12b5794aecbf5820ae29c",
    locator: "article paragraph 1",
    rowStatus: "new",
  });
  expect(sha(JSON.stringify(proof.receipt))).toBe(proof.receiptSha256);
  expect(proof.receipt.htmlSha256).not.toBe(proof.receiptSha256);
  expect(proof.receipt.policySha256).toMatch(/^[0-9a-f]{64}$/);
  expect(proof.snapshotId).toMatch(/^[0-9a-f]{64}$/);
  expect(left).not.toMatch(/<!doctype|WRITE_SIDE_EFFECT_MARKER/);
}, 25_000);

it("never falls back to network or evidence when test transport is missing or fails", () => {
  const stdout = run("failure");
  const proof = JSON.parse(stdout);
  expect(proof).toMatchObject({
    omittedStatus: "held",
    thrownStatus: "held",
    stalledStatus: "held",
    aborted: true,
    transportCalls: 2,
  });
  expect(stdout).not.toMatch(
    /htmlSha256|receiptSha256|capture|not-a-public-error/,
  );
}, 15_000);
