import { buildFictionalSourceCoverage } from "../apps/web/app/signals/source-coverage/fixture.ts";

const usage =
  "Usage: npm run --silent sourcing:coverage (fixed fictional fixture only; no input or flags)";

function run() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  if (args.length) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const { complete, partial } = buildFictionalSourceCoverage();
  if (
    complete.status === "invalid" ||
    partial.status === "invalid" ||
    complete.provenance !== "synthetic" ||
    partial.provenance !== "synthetic"
  ) {
    console.error(
      "The fixed fictional coverage reports could not be prepared.",
    );
    process.exitCode = 1;
    return;
  }
  const status =
    complete.status === "ready" && partial.status === "ready"
      ? "ready"
      : "review-required";
  console.log(
    JSON.stringify({
      mode: "fictional-offline-coverage",
      status,
      complete,
      partial,
    }),
  );
  process.exitCode = status === "ready" ? 0 : 3;
}

try {
  run();
} catch {
  console.error("The fixed fictional coverage reports could not be prepared.");
  process.exitCode = 1;
}
