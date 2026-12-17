import type {
  CorporateFact,
  CorporateHtmlReport,
} from "./corporate-html.ts";

export interface CorporateComparisonScope {
  basis: NonNullable<CorporateFact["basis"]>;
  periodEnd: string;
  durationMonths: CorporateFact["period"]["durationMonths"];
  metrics: readonly CorporateFact["metric"][];
}

type Observation = {
  captureId: string;
  raw: string;
  unit: CorporateFact["amount"]["unit"];
  normalizedCrore: number;
  locator: CorporateFact["locator"];
  sourceUrl: string;
  captureSha256: string;
  excerptSha256: string;
};

type Group = {
  metric: CorporateFact["metric"];
  status: "agree" | "disagree" | "single-source" | "missing";
  observations: Observation[];
  amountCrore: number | null;
};

const boundary =
  "Reconciliation of supplied captures for one explicit metric, basis and period. Matching numbers do not authenticate a publisher, establish historical availability or make the captures independent. Conflicts and incompleteness need analyst review.";

function exactAmount(fact: CorporateFact) {
  const raw = fact.amount.raw;
  if (raw.length > 28) return null;
  const digits = raw
    .replace(/^[-−]/, "")
    .replace(/^\((.+)\)$/, "$1")
    .replaceAll(",", "");
  if (!/^\d+(?:\.\d{1,4})?$/.test(digits)) return null;
  const [whole, fraction = ""] = digits.split(".");
  const magnitude =
    BigInt(whole + fraction.padEnd(4, "0")) *
    (fact.amount.unit === "INR lakh" ? 1n : 100n);
  return /^[-−(]/.test(raw) ? -magnitude : magnitude;
}

export function compareCapturedFinancialFacts(
  scope: CorporateComparisonScope,
  captures: readonly { captureId: string; report: CorporateHtmlReport }[],
): {
  status: "consistent" | "review" | "no-comparable-facts";
  scope: CorporateComparisonScope;
  groups: Group[];
  issues: string[];
  boundary: string;
} {
  if (
    captures.length > 8 ||
    scope.metrics.length === 0 ||
    scope.metrics.length > 4 ||
    new Set(scope.metrics).size !== scope.metrics.length ||
    new Set(captures.map((entry) => entry.captureId)).size !== captures.length
  )
    return {
      status: "review",
      scope,
      groups: [],
      issues: ["comparison-shape-invalid"],
      boundary,
    };
  const issues = new Set<string>();
  let comparableFacts = 0;
  for (const { report } of captures) {
    if (report.status !== "parsed") issues.add("capture-needs-review");
    // Narrative figures are preserved but never cast into a tabular metric.
    if (report.passages.length) issues.add("narrative-comparison-needs-review");
  }
  const groups: Group[] = scope.metrics.map((metric) => {
    const amounts = new Set<bigint>();
    const observations: Observation[] = [];
    const distinctDocuments = new Set<string>();
    for (const { captureId, report } of captures) {
      if (!report.source || report.status === "invalid") continue;
      for (const fact of report.facts) {
        if (
          fact.metric !== metric ||
          fact.basis !== scope.basis ||
          fact.period.end !== scope.periodEnd ||
          fact.period.durationMonths !== scope.durationMonths
        )
          continue;
        const amount = exactAmount(fact);
        if (
          amount === null ||
          !Number.isFinite(fact.amount.normalizedCrore) ||
          fact.source.url !== report.source.url ||
          fact.source.sha256 !== report.source.sha256
        ) {
          issues.add("inconsistent-capture-evidence");
          continue;
        }
        amounts.add(amount);
        distinctDocuments.add(report.source.url);
        comparableFacts++;
        observations.push({
          captureId,
          raw: fact.amount.raw,
          unit: fact.amount.unit,
          normalizedCrore: fact.amount.normalizedCrore,
          locator: fact.locator,
          sourceUrl: report.source.url,
          captureSha256: report.source.sha256,
          excerptSha256: fact.excerptSha256,
        });
      }
    }
    const status =
      amounts.size > 1
        ? "disagree"
        : !amounts.size
          ? "missing"
          : distinctDocuments.size > 1
            ? "agree"
            : "single-source";
    if (status !== "agree") issues.add("metric-" + status);
    return { metric, status, observations, amountCrore: null };
  });
  const status =
    comparableFacts === 0
      ? "no-comparable-facts"
      : issues.size
        ? "review"
        : "consistent";
  if (status === "consistent") {
    for (const group of groups)
      group.amountCrore = group.observations[0].normalizedCrore;
  }
  return { status, scope, groups, issues: [...issues], boundary };
}
