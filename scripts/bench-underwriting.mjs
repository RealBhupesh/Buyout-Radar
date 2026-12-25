// Run with node --import tsx. An optional baseline directory must contain a
// trusted copy of packages/engine/src. Both engines use the same funded cases.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as current from "../packages/engine/src/index.ts";
import { DEMO_COMPANIES } from "../apps/web/lib/demo.ts";

const baseline = process.argv[2]
  ? await import(
      pathToFileURL(resolve(process.argv[2], "packages/engine/src/index.ts"))
    )
  : null;
const cases = DEMO_COMPANIES.filter((c) => !c.qualityIssues.length)
  .map((c) => [
    c.financials.at(-1),
    c.adjustments,
    current.companyAssumptions(c),
  ])
  .filter((args) => current.runLbo(...args).investable);
const flows = cases.map((args) => {
  const m = current.runLbo(...args);
  return [
    -m.sponsorEquity,
    ...Array(args[2].holdYears - 1).fill(0),
    m.exitEquity,
  ];
});
assert(cases.length > 0);

const operations = {
  "Terminal IRR": (e, i) => e.irr(flows[i]),
  "Full LBO": (e, i) => e.runLbo(...cases[i]).irr,
  "Exit hurdle": (e, i) => e.solveHurdle(...cases[i], "exitMultiple"),
  "Growth hurdle": (e, i) => e.solveHurdle(...cases[i], "growthRate"),
  "Multiple sensitivity": (e, i) =>
    e.sensitivity(...cases[i], "multiples").cells[2][2],
  "EBITDA headroom": (e, i) => e.ebitdaHeadroom(...cases[i]).funding,
};

// Calibrate whole passes through the universe so even sub-microsecond
// operations have a measurable interval. Consume every result.
function sampler(engine, operation) {
  let passes = 1;
  function measure() {
    let sum = 0;
    const start = performance.now();
    for (let pass = 0; pass < passes; pass++)
      for (let i = 0; i < cases.length; i++) sum += operation(engine, i) ?? 0;
    const elapsed = performance.now() - start;
    assert(Number.isFinite(sum));
    return elapsed;
  }
  while (passes < 131072 && measure() < 95) passes *= 2;
  measure();
  const samples = [];
  return {
    sample: () => samples.push((measure() * 1000) / (passes * cases.length)),
    median: () => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)],
  };
}

console.log(
  `Node ${process.version} · ${cases.length} funded demo companies · median µs per call over 11 samples`,
);
for (const [name, operation] of Object.entries(operations)) {
  if (baseline) {
    for (let i = 0; i < cases.length; i++) {
      const a = operation(baseline, i);
      const b = operation(current, i);
      assert(
        a === b || (a !== null && b !== null && Math.abs(a - b) < 1e-9),
        `${name} differs for case ${i}: ${a} versus ${b}`,
      );
    }
  }
  const old = baseline && sampler(baseline, operation);
  const updated = sampler(current, operation);
  for (let round = 0; round < 11; round++) {
    if (round % 2 === 0) old?.sample();
    updated.sample();
    if (round % 2 !== 0) old?.sample();
  }
  const time = updated.median();
  console.log(
    name,
    time.toFixed(3),
    old
      ? `(baseline ${old.median().toFixed(3)}, ${(old.median() / time).toFixed(1)}×)`
      : "",
  );
}
