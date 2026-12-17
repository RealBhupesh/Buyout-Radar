import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const repo = fileURLToPath(new URL("../", import.meta.url));
const signal = "COVERAGE_RELEASE_NETWORK_ATTEMPT";
const offline =
  "data:text/javascript," +
  encodeURIComponent(`
import net from "node:net";
import tls from "node:tls";
import dns from "node:dns";
import dgram from "node:dgram";
import { syncBuiltinESMExports } from "node:module";
function deny() {
  process.stderr.write("${signal}\\n");
  throw new Error("No network in the offline source-coverage release proof.");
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

function run(args: string[] = [], tz = "UTC", input = "") {
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=" + repo,
      "--import",
      offline,
      "pipeline/sourcing-coverage.ts",
      ...args,
    ],
    {
      cwd: repo,
      input,
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 512 * 1024,
      env: {
        PATH: process.env.PATH,
        SystemRoot: process.env.SystemRoot,
        NODE_ENV: "test",
        LANG: "C.UTF-8",
        NO_COLOR: "1",
        TZ: tz,
      },
    },
  );
  if (result.error) throw result.error;
  expect(result.signal).toBeNull();
  expect(result.stderr).not.toContain(signal);
  return result;
}

it("reports only the named fictional sources and only evidence visible at the fixed cutoff", () => {
  const result = run();
  // Exit 3 is the expected review-required outcome of this illustrative example.
  expect(result.status, result.stderr).toBe(3);
  expect(result.stderr).toBe("");
  const asOf = "2026-12-18T09:00:00.000Z";
  const { mode, status, complete, partial } = JSON.parse(result.stdout);
  expect(mode).toBe("fictional-offline-coverage");
  expect(status).toBe("review-required");
  expect(complete).toMatchObject({
    status: "review-required",
    issue: "coverage-incomplete",
    asOf,
    provenance: "synthetic",
    visibility: "complete",
    counts: {
      requested: 7,
      expected: 6,
      fresh: 1,
      stale: 1,
      late: 1,
      held: 1,
      notEligible: 2,
      missing: 1,
      notVisible: 0,
      ignoredAfterCutoff: 1,
    },
  });
  expect(complete.boundary).toMatch(/synthetic example/i);
  expect(
    complete.rows.map(
      ({ sourceId, status, reason }: Record<string, string>) => ({
        sourceId,
        status,
        reason,
      }),
    ),
  ).toEqual([
    {
      sourceId: "aster-notices",
      status: "fresh",
      reason: "within-freshness-horizon",
    },
    {
      sourceId: "birch-disclosures",
      status: "late",
      reason: "available-after-freshness-horizon",
    },
    {
      sourceId: "canyon-updates",
      status: "stale",
      reason: "publication-outside-freshness-horizon",
    },
    { sourceId: "dune-releases", status: "held", reason: "observation-held" },
    {
      sourceId: "elm-notices",
      status: "missing",
      reason: "no-observation-by-cutoff",
    },
    {
      sourceId: "fieldstone-announcements",
      status: "not-eligible",
      reason: "approval-not-current",
    },
    {
      sourceId: "granite-bulletins",
      status: "not-eligible",
      reason: "observation-not-eligible",
    },
  ]);
  expect(complete.rows[0].latest).toMatchObject({
    publishedOn: "2026-12-17T09:00:00.000Z",
    availableOn: asOf,
    evidenceSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
  });
  expect(complete.rows[1].latest).toMatchObject({
    publishedOn: "2026-12-17T02:00:00.000Z",
    availableOn: "2026-12-18T07:00:00.000Z",
  });
  expect(complete.rows[3].latest).toMatchObject({
    eligibility: "held",
    evidenceSha256: null,
    publishedOn: null,
  });
  expect(complete.rows[4]).toMatchObject({
    ignoredAfterCutoff: 1,
    latest: null,
  });
  expect(partial).toMatchObject({
    status: "review-required",
    issue: "coverage-incomplete",
    provenance: "synthetic",
    asOf,
    visibility: "partial",
    counts: { requested: 1, expected: 1, missing: 0, notVisible: 1, fresh: 0 },
    rows: [
      {
        sourceId: "elm-notices",
        status: "not-visible-in-slice",
        reason: "incomplete-input-visibility",
        latest: null,
      },
    ],
  });
  expect(result.stdout).not.toMatch(
    /https?:\/\/|example\.invalid|sourceUrl|<html|live-feed|"withdrawn"|2026-12-18T09:01:00/i,
  );

  for (const excludedPin of ["elm-too-late-for-cutoff", "dune-previous"]) {
    expect(result.stdout).not.toContain(
      createHash("sha256")
        .update("coverage-example:" + excludedPin)
        .digest("hex"),
    );
  }

  // Arbitrary piped content cannot replace the bundled view or turn replay into a live feed.
  const independent = run(
    [],
    "Pacific/Kiritimati",
    '{"mode":"live","asOf":"2099-01-01T00:00:00.000Z"}',
  );
  expect(independent.status, independent.stderr).toBe(3);
  expect(independent.stderr).toBe("");
  expect(independent.stdout).toBe(result.stdout);
}, 25_000);

it("rejects operator supplied destinations instead of exposing a live collection option", () => {
  const result = run(["--source-url=https://external.example.invalid/never"]);
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).not.toMatch(/external\.example\.invalid|sourceUrl/);
}, 15_000);
