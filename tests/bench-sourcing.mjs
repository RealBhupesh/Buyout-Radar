/**
 * Opt-in comparison, not a CI timing gate. Run from the checkout on Node 24+:
 *   node tests/bench-sourcing.mjs 86149f0c6f1fa3d130d83086249757cc42b02b8f
 * Loads only the named committed baseline and this checkout's implementation.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { rankSourcingSignals as candidate } from "../packages/engine/src/sourcing.ts";
import {
  sourcingPerformanceAsOf as asOf,
  sourcingPerformanceFixtures,
  sourcingPerformanceOptions as options,
} from "./sourcing-performance-fixture.ts";

const ref = process.argv[2] ?? "";
if (!/^[a-f0-9]{7,40}$/.test(ref))
  throw Error("Pass a local baseline commit SHA.");
const path = "packages/engine/src/sourcing.ts";
const typescript = execFileSync("git", ["show", ref + ":" + path], {
  encoding: "utf8",
});
const javascript = stripTypeScriptTypes(typescript, { mode: "strip" });
const data =
  "data:text/javascript;base64," + Buffer.from(javascript).toString("base64");
const { rankSourcingSignals: baseline } = await import(data);
const samples = 13;

const digest = (result) =>
  createHash("sha256").update(JSON.stringify(result)).digest("hex");
const median = (xs) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const time = (fn, input) => {
  const startCpu = process.cpuUsage();
  const wall = performance.now();
  fn(asOf, input, options);
  const cpu = process.cpuUsage(startCpu);
  return [performance.now() - wall, (cpu.user + cpu.system) / 1000];
};
const ms = (value) => +value.toFixed(2);
const summarize = (xs) => ({
  wallMedianMs: ms(median(xs.map((x) => x[0]))),
  cpuMedianMs: ms(median(xs.map((x) => x[1]))),
});

console.log(
  JSON.stringify({
    ref,
    node: process.version,
    cpu: cpus()[0]?.model,
    samples,
  }),
);
for (const [workload, input] of Object.entries(sourcingPerformanceFixtures())) {
  const before = digest(baseline(asOf, input, options));
  const after = digest(candidate(asOf, input, options));
  if (before !== after) throw Error(workload + " output differs from baseline");
  for (let i = 0; i < 4; i++) {
    baseline(asOf, input, options);
    candidate(asOf, input, options);
  }
  const a = [],
    b = [];
  for (let i = 0; i < samples; i++) {
    // Alternate baseline-first and candidate-first to reduce ordering bias.
    if (i % 2 === 0) {
      a.push(time(baseline, input));
      b.push(time(candidate, input));
    } else {
      b.push(time(candidate, input));
      a.push(time(baseline, input));
    }
  }
  console.log(
    JSON.stringify({
      workload,
      inputs: input.length,
      digest: before,
      baseline: summarize(a),
      candidate: summarize(b),
      pairedCpuReductionPct: ms(
        100 * median(a.map((x, i) => (x[1] - b[i][1]) / x[1])),
      ),
    }),
  );
}
