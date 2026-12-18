import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const packet = readFileSync(
  new URL("../docs/examples/sourcing-packet.json", import.meta.url),
);
const arms = [
  {
    name: "tsx-loader",
    argv: ["--import", "tsx", "pipeline/sourcing-intake.ts"],
    times: [],
  },
  {
    name: "operator-entry",
    argv: ["scripts/run-sourcing-packet.mjs"],
    times: [],
  },
];
const pairs = 16;
const warmups = 2;
let snapshot;
function invoke(arm) {
  const start = performance.now();
  const result = spawnSync(process.execPath, arm.argv, {
    cwd,
    input: packet,
    encoding: "utf8",
    timeout: 15_000,
  });
  const elapsed = performance.now() - start;
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    3,
    "Expected the bundled fictional conflict to be held.",
  );
  if (!snapshot) snapshot = result.stdout;
  assert.equal(
    result.stdout,
    snapshot,
    "Startup path changed the returned report bytes.",
  );
  return elapsed;
}
for (let run = 0; run < pairs + warmups; run++) {
  // Alternate order to reduce consistent cache/load bias for one path.
  for (const arm of run % 2 ? [...arms].reverse() : arms) {
    const elapsed = invoke(arm);
    if (run >= warmups) arm.times.push(elapsed);
  }
}
function summary(arm) {
  const values = [...arm.times].sort((a, b) => a - b);
  const median =
    (values[values.length / 2 - 1] + values[values.length / 2]) / 2;
  const p95 = values[Math.ceil(values.length * 0.95) - 1];
  return {
    path: arm.name,
    medianMs: +median.toFixed(1),
    p95Ms: +p95.toFixed(1),
    samples: values.length,
  };
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      nativeTypeScript: process.features?.typescript ?? false,
      corpus: "bundled fictional 7-source/8-observation packet",
      description:
        "Fresh child processes, warm filesystem; same packet bytes, JSON and review exit code. Includes local runtime startup, no network.",
      results: arms.map(summary),
    },
    null,
    2,
  ),
);
