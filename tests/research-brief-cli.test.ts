import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

function runBrief(...flags: string[]) {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", "pipeline/research-brief.ts", ...flags],
    { encoding: "utf8", timeout: 10_000 },
  );
  if (result.error) throw result.error;
  return result;
}

it("runs the labeled offline fixture as a machine-readable research brief", () => {
  const result = runBrief("--json");
  expect(result.status).toBe(0);
  const report = JSON.parse(result.stdout);
  expect(report).toMatchObject({ mode: "synthetic", status: "answered" });
  expect(report.claims).toHaveLength(4);
  for (const claim of report.claims) {
    expect(claim).toMatchObject({
      status: "verified",
      citation: { kind: "synthetic", url: null },
    });
  }
}, 15_000);

it("route disagreements for review without passing off a nearby amount", () => {
  const result = runBrief("--disagreement", "--json");
  expect(result.status).toBe(3);
  const report = JSON.parse(result.stdout);
  const claim = report.claims.find(
    (item: { year: number; metric: string }) =>
      item.year === 2026 && item.metric === "revenue",
  );
  expect(claim).toMatchObject({
    status: "review",
    reason: "reviewed_amount_disagrees",
  });
  expect(claim).not.toHaveProperty("amount");
}, 15_000);

it("does not take document paths or an arbitrary URL on the operator CLI", () => {
  const result = runBrief("--source=/tmp/file.pdf");
  expect(result.status).toBe(2);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("Usage:");
}, 15_000);
