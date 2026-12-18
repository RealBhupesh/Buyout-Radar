import { loadPinnedFiling } from "./research/local-filing";
import { runResearchWorkflow } from "./research/workflow";

const usage =
  "Usage: npm run --silent research:brief -- [--filing|--disagreement] [--json] [--basis=Standalone|Consolidated]";
type WorkflowResult = Awaited<ReturnType<typeof runResearchWorkflow>>;

function printBrief(result: WorkflowResult) {
  const isFiling = result.mode === "filing";
  console.log(
    isFiling
      ? "# Shanthi Gears filing brief"
      : "# Fixture Foundry · synthetic research brief",
  );
  console.log("\nStatus:", result.status);
  console.log("\n" + result.boundary + "\n");
  for (const claim of result.claims) {
    const label =
      "FY" +
      claim.year +
      " " +
      (claim.metric === "pat" ? "profit after tax" : "revenue");
    if (claim.status !== "verified" || !claim.amount || !claim.citation) {
      console.log(
        "- " +
          label +
          ": " +
          (claim.status === "review"
            ? "Needs review; amount withheld"
            : claim.status) +
          " (" +
          claim.reason +
          ")",
      );
      if (claim.citation)
        console.log(
          "  Inspect " +
            claim.citation.sourceId +
            " · PDF page " +
            claim.citation.pdfPage +
            " · " +
            claim.citation.row +
            " · " +
            claim.citation.header,
        );
      continue;
    }
    const { amount, citation } = claim;
    console.log(
      "- " +
        label +
        ": " +
        amount.raw +
        " " +
        amount.unit +
        " (" +
        amount.crore +
        " INR crore)",
    );
    console.log(
      "  Evidence: " +
        citation.sourceId +
        ", PDF page " +
        citation.pdfPage +
        ", printed page " +
        citation.printedPage +
        ".",
    );
    console.log("  Table: " + citation.row + " · " + citation.header);
    console.log("  SHA-256: " + citation.sha256);
    if (citation.kind === "official-filing") console.log("  " + citation.url);
  }
  console.log(
    "\nChecks: " +
      result.trace
        .map(({ stage, outcome }) => stage + "=" + outcome)
        .join(", "),
  );
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const known = new Set([
    "--filing",
    "--disagreement",
    "--json",
    "--basis=Standalone",
    "--basis=Consolidated",
  ]);
  const selectedBasis = args.filter((flag) => flag.startsWith("--basis="));
  if (
    args.some((arg) => !known.has(arg)) ||
    new Set(args).size !== args.length ||
    selectedBasis.length > 1 ||
    (args.includes("--filing") && args.includes("--disagreement"))
  ) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const isFiling = args.includes("--filing");
  const basis = args.includes("--basis=Consolidated")
    ? "Consolidated"
    : "Standalone";
  const result = await runResearchWorkflow(
    {
      mode: isFiling ? "filing" : "synthetic",
      companyId: isFiling
        ? "pilot-shanthi-gears"
        : args.includes("--disagreement")
          ? "fixture-disagreement"
          : "fixture-foundry",
      basis,
      years: [2025, 2026],
      metrics: ["revenue", "pat"],
    },
    { loadFiling: isFiling ? loadPinnedFiling : undefined },
  );
  if (args.includes("--json")) console.log(JSON.stringify(result, null, 2));
  else printBrief(result);
  // A report containing partial/unavailable evidence is still printable but
  // cannot be interpreted as a fully successful automated verification.
  if (result.status !== "answered") process.exitCode = 3;
}
main().catch(() => {
  console.error("Research brief could not run. No evidence was verified.");
  process.exitCode = 1;
});
