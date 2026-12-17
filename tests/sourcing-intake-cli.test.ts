import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const fixture = readFileSync("docs/examples/sourcing-packet.json", "utf8");

function run(bytes: string, args: string[] = [], nodeFlags: string[] = []) {
  const result = spawnSync(
    process.execPath,
    [...nodeFlags, "scripts/run-sourcing-packet.mjs", ...args],
    { input: bytes, encoding: "utf8", timeout: 10_000 },
  );
  if (result.error) throw result.error;
  return result;
}

it("pins and ranks an owner-supplied fictional packet without emitting excerpts", () => {
  const pin =
    "2c3471efd3e22ddc6af94b9af76c21c175cf432f74cfd8f1c9c0f5c672a63444";
  expect(createHash("sha256").update(fixture).digest("hex")).toBe(pin);
  const reply = run(fixture, ["--expect-sha256=" + pin]);
  expect(reply.status).toBe(3); // The packet contains a known review item.
  const answer = JSON.parse(reply.stdout);
  expect(answer.packetSha256).toBe(pin);
  expect(answer.providedPinMatched).toBe(true);
  const ids = answer.report.candidates.map(
    ({ companyId }: { companyId: string }) => companyId,
  );
  expect(ids).toEqual(["sim-kestrel", "sim-harbor", "sim-cedar"]);
  expect(answer.report.review).toHaveLength(1);
  expect(reply.stdout).not.toContain("The notice does not announce a sale");
}, 15_000);

it("refuses to rank a changed packet when the original byte digest was pinned", () => {
  const pin = createHash("sha256").update(fixture).digest("hex");
  const result = run(fixture + " ", ["--expect-sha256=" + pin]);
  expect(result.status).toBe(2);
  expect(JSON.parse(result.stdout)).toMatchObject({
    status: "invalid-packet",
    reason: "packet-pin-mismatch",
    report: null,
  });
}, 15_000);

it("withholds all observations tied to an edited, no-longer-matching source excerpt", () => {
  const packet = JSON.parse(fixture);
  const source = packet.sources.find(
    ({ sourceId }: { sourceId: string }) => sourceId === "kestrel-board-notice",
  );
  source.excerpt += " Synthetic tamper marker.";
  const result = run(JSON.stringify(packet));
  expect(result.status).toBe(3);
  expect(result.stdout).not.toContain("Synthetic tamper marker");
  const answer = JSON.parse(result.stdout);
  expect(answer.status).toBe("partial");
  expect(
    answer.diagnostics.some(
      ({ scope }: { scope: string }) => scope === "source",
    ),
  ).toBe(true);
  expect(
    answer.report.candidates.map(
      ({ companyId }: { companyId: string }) => companyId,
    ),
  ).not.toContain("sim-kestrel");
}, 15_000);

it("rejects an oversized packet before attempting to rank or disclose content", () => {
  const result = run(" ".repeat(512_001));
  expect(result.status).toBe(2);
  expect(JSON.parse(result.stdout)).toEqual({
    status: "invalid-packet",
    reason: "invalid-bounded-stdin",
    report: null,
  });
}, 15_000);

it.runIf(process.features.typescript !== undefined)(
  "returns byte-identical output with native type stripping turned off",
  () => {
    const direct = run(fixture);
    const fallback = run(fixture, [], ["--no-experimental-strip-types"]);
    expect(direct.status).toBe(3);
    expect(fallback.status).toBe(direct.status);
    expect(fallback.stdout).toBe(direct.stdout);
  },
  15_000,
);
