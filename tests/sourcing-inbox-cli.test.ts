import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const fixture = readFileSync(
  "packages/engine/fixtures/sourcing-inbox-demo.json",
  "utf8",
);
function run(bytes: string, args: string[] = []) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "pipeline/sourcing-inbox.ts", ...args],
    {
      input: bytes,
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  if (result.error) throw result.error;
  return result;
}

it("distinguishes new, changed, unchanged, not reobserved and review in two offline packets", () => {
  const pin = createHash("sha256").update(fixture).digest("hex");
  const result = run(fixture, ["--expect-sha256=" + pin]);
  expect(result.status).toBe(3);
  const inbox = JSON.parse(result.stdout);
  expect(inbox.status).toBe("review-required");
  expect(inbox.providedPinMatched).toBe(true);
  const rows = Object.fromEntries(
    inbox.comparison.rows.map((r: { companyId: string; status: string }) => [
      r.companyId,
      r.status,
    ]),
  );
  expect(rows).toMatchObject({
    "sim-redwood": "new",
    "sim-harbor": "changed",
    "sim-kestrel": "unchanged",
    "sim-cedar": "not-reobserved",
    "sim-quarry": "review",
  });
  expect(result.stdout).not.toContain("The notice does not announce a sale");
  expect(result.stdout).not.toContain('"status": "withdrawn"');
}, 20_000);

it("exports only an explicitly watched current-snapshot opportunity, never every high score", () => {
  const input = JSON.parse(fixture);
  const observed = JSON.parse(run(fixture).stdout);
  input.decisions = [
    {
      dedupeKey: "sim-redwood/future-notice",
      snapshotId: observed.comparison.current.snapshotId,
      scopeId: observed.comparison.scopeId,
      decision: "watch",
    },
  ];
  const result = run(JSON.stringify(input), ["--shortlist=json"]);
  expect(result.status).toBe(3); // Other held evidence still needs review.
  expect(() => JSON.parse(result.stdout)).not.toThrow();
  expect(result.stdout).toContain("sim-redwood");
  expect(result.stdout).not.toContain("sim-kestrel");
  expect(result.stdout).not.toContain("The notice does not announce a sale");
}, 20_000);

it("rejects a stale shortlist choice and a changed exact input pin", () => {
  const input = JSON.parse(fixture);
  const observed = JSON.parse(run(fixture).stdout);
  input.decisions = [
    {
      dedupeKey: "sim-kestrel/review-of-non-core-unit",
      snapshotId: observed.comparison.prior.snapshotId,
      scopeId: observed.comparison.scopeId,
      decision: "watch",
    },
  ];
  const stale = run(JSON.stringify(input), ["--shortlist=csv"]);
  expect(stale.stdout).not.toContain("sim-kestrel");
  const pin = createHash("sha256").update(fixture).digest("hex");
  const mismatched = run(fixture + " ", ["--expect-sha256=" + pin]);
  expect(mismatched.status).toBe(2);
  expect(JSON.parse(mismatched.stdout)).toMatchObject({
    issue: "inbox-pin-mismatch",
    comparison: null,
  });
}, 20_000);
