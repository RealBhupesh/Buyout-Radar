import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing";
import {
  sourcingPerformanceAsOf as asOf,
  sourcingPerformanceFixtures,
  sourcingPerformanceOptions as options,
} from "./sourcing-performance-fixture";

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

// Whole-report digests captured with the exact same inputs at baseline 86149f0.
// These pin ranking, bounded output, evidence order, aliases, and audit counts;
// no hardware-dependent timing is asserted.
const baseline: Record<string, string> = {
  high: "9070fcec952748384bcb233488238470d43f858fbe5f059b729d81ec4f47e454",
  duplicates:
    "488bbe6e640be5ca40526dab7a7f32c64f2284fe42170db99f21cb111388f4ce",
  conflicts: "7a25534bfa90d38abc899a7fbae81e95caeb9154514f415cf0dac50e2a3a8b16",
  mixed: "2d719f3842cbdaebeb5fe4854a127c7859aa073dd2ab7c32407b356e7fce3d1e",
};

describe("sourcing optimization without semantic drift", () => {
  const fixtures = sourcingPerformanceFixtures();
  it.each(Object.keys(fixtures))(
    "preserves the complete 10,000-row %s snapshot",
    (name) => {
      const input = fixtures[name];
      const report = rankSourcingSignals(asOf, input, options);
      expect(digest(report)).toBe(baseline[name]);
      expect(
        digest(rankSourcingSignals(asOf, [...input].reverse(), options)),
      ).toBe(baseline[name]);
    },
  );

  it("preserves millisecond cutoffs with more unique dates than the local cache", () => {
    const asOf = "2026-12-17T09:00:00.500Z";
    const input = fixtures.high.slice(0, 502).map((row, i) => ({
      ...row,
      availableOn: "2026-12-17T09:00:00." + String(i).padStart(3, "0") + "Z",
    }));
    const report = rankSourcingSignals(asOf, input, options);
    expect(report.counts).toMatchObject({
      future: 1,
      invalid: 0,
      eligibleCompanies: 501,
    });
    expect(
      digest(rankSourcingSignals(asOf, [...input].reverse(), options)),
    ).toBe(digest(report));
  });
});
