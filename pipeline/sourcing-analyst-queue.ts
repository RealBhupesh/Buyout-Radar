import { planSourcingAnalystQueue } from "./sourcing/analyst-queue.ts";
import { buildFictionalAnalystQueueFixtures } from "./sourcing/analyst-queue-demo.ts";

const usage =
  "Usage: npm run --silent sourcing:analyst-queue (fixed fictional inputs only)";

function main() {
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
  const { standard, optional, empty } = buildFictionalAnalystQueueFixtures();
  const plain = planSourcingAnalystQueue(standard);
  const alternate = planSourcingAnalystQueue(optional);
  const nothing = planSourcingAnalystQueue(empty);
  if (
    plain.status !== "ok" ||
    alternate.status !== "ok" ||
    nothing.status !== "ok" ||
    plain.mode !== "synthetic" ||
    alternate.mode !== "synthetic" ||
    nothing.mode !== "synthetic" ||
    plain.asOf !== alternate.asOf ||
    plain.asOf !== nothing.asOf ||
    plain.snapshotId !== alternate.snapshotId ||
    plain.scopeId !== alternate.scopeId ||
    plain.discovery.diversified ||
    !alternate.discovery.diversified ||
    alternate.discovery.comparisonGate?.status !== "matched" ||
    nothing.discovery.selected.length !== 0
  ) {
    console.error("The fixed fictional queue example could not be prepared.");
    process.exitCode = 1;
    return;
  }
  console.log(
    JSON.stringify({
      mode: "fictional-offline-analyst-queue",
      asOf: plain.asOf,
      defaultDiscovery: plain.discovery,
      diversifiedDiscovery: alternate.discovery,
      datedFollowUp: plain.followUp,
      eligibleEmptyDiscovery: {
        ...nothing.discovery,
        reason: "no-eligible-visible-candidates",
      },
      boundary:
        "One fictional pinned snapshot pair and explicit dates, not a live feed or a complete follow-up schedule. Diversification is optional and does not change default ranking, dates, confidence or source eligibility. Historical follow-ups are not fresh or withdrawn events. Nothing schedules or sends an action.",
    }),
  );
}

try {
  main();
} catch {
  console.error("The fixed fictional queue example could not be prepared.");
  process.exitCode = 1;
}
