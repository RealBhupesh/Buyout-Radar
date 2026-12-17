import { DEFAULT_ASSUMPTIONS } from "./defaults";
import { runLbo } from "./lbo";
import { validateLboInputs } from "./validation";
import type { Assumptions, FinancialYear } from "./types";

type LboMetric = Exclude<keyof FinancialYear, "year">;
const required = {
  revenue: true,
  ebitda: true,
  depreciation: true,
  interest: true,
  taxPaid: true,
  pat: true,
  receivables: true,
  inventory: true,
  payables: true,
  capex: true,
  cash: true,
  debt: true,
  equity: true,
  shares: true,
} satisfies Record<LboMetric, true>;
const metrics = Object.keys(required) as LboMetric[];
const assumptionKeys = Object.keys(
  DEFAULT_ASSUMPTIONS,
) as (keyof Assumptions)[];
const boundary =
  "Input coverage only. Citation metadata is not independent verification. Model terms, if run, are illustrative assumptions, not an investment recommendation or a reviewed transaction.";

export interface LboEvidenceScope {
  companyId: string;
  /** Reviewed India filing period; only 31 March annual statements are supported. */
  fiscalYearEnd: string;
  basis: "Standalone" | "Consolidated";
  mode: "synthetic" | "filing";
}
type Amount = { raw: number; unit: "INR crore" | "INR lakh" | "shares" };
interface Citation {
  sourceId: string;
  kind: "synthetic" | "official-filing";
  sha256: string;
  pdfPage: number;
  header: string;
  row: string;
  url: string | null;
}
export interface LboEvidenceFact extends LboEvidenceScope {
  metric: LboMetric;
  status: "verified" | "abstained" | "review";
  amount?: Amount;
  citation?: Citation;
}
type Included = {
  metric: LboMetric;
  amount: Amount;
  normalized: { value: number; unit: "INR crore" | "shares" };
  citation: Citation;
};
type Reason =
  | "unknown-metric"
  | "out-of-scope"
  | "not-verified"
  | "invalid-citation"
  | "unsupported-unit"
  | "invalid-amount"
  | "duplicate-metric"
  | "source-version-mismatch"
  | "reused-source-cell"
  | "expected-value-mismatch";
type Excluded = {
  metric: LboMetric | null;
  reason: Reason;
  sourceId: string | null;
};

const identifier = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);
const text = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 180 && value.trim().length > 0;

function scopeIsValid(scope: LboEvidenceScope) {
  return (
    scope &&
    identifier(scope.companyId) &&
    typeof scope.fiscalYearEnd === "string" &&
    /^(?:19\d{2}|20\d{2}|2100)-03-31$/.test(scope.fiscalYearEnd) &&
    (scope.basis === "Standalone" || scope.basis === "Consolidated") &&
    (scope.mode === "synthetic" || scope.mode === "filing")
  );
}

function sameScope(a: LboEvidenceScope, b: LboEvidenceScope) {
  return (
    a.companyId === b.companyId &&
    a.fiscalYearEnd === b.fiscalYearEnd &&
    a.basis === b.basis &&
    a.mode === b.mode
  );
}

function bindsPeriod(header: string, year: number, date: string) {
  const label = header.trim();
  const previous = String(year - 1);
  const suffix = String(year).slice(-2);
  return [
    previous + "-" + suffix,
    previous + "–" + suffix,
    date,
    "FY" + year,
    "FY " + year,
  ].includes(label);
}

function checkedCitation(
  c: Citation | undefined,
  scope: LboEvidenceScope,
  year: number,
): Citation | null {
  if (
    !c ||
    c.kind !== (scope.mode === "filing" ? "official-filing" : "synthetic") ||
    !identifier(c.sourceId) ||
    typeof c.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/i.test(c.sha256) ||
    !Number.isSafeInteger(c.pdfPage) ||
    c.pdfPage < 1 ||
    !text(c.row) ||
    !text(c.header) ||
    !bindsPeriod(c.header, year, scope.fiscalYearEnd)
  )
    return null;

  if (scope.mode === "synthetic") {
    if (c.url !== null) return null;
  } else {
    if (typeof c.url !== "string" || c.url.length > 1024) return null;
    try {
      const url = new URL(c.url);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        (url.hash && url.hash !== "#page=" + c.pdfPage)
      )
        return null;
    } catch {
      return null;
    }
  }
  return {
    sourceId: c.sourceId,
    kind: c.kind,
    sha256: c.sha256.toLowerCase(),
    pdfPage: c.pdfPage,
    header: c.header.trim(),
    row: c.row.trim(),
    url: c.url,
  };
}

function matchesExpected(metric: LboMetric, actual: number, expected: number) {
  // Absorb floating-point conversion noise only, never discrepancies driven by
  // visible precision, large values, a different scale, or different share counts.
  return (
    Number.isFinite(expected) &&
    (actual === expected ||
      (metric !== "shares" &&
        Math.abs(actual - expected) <=
          Math.min(
            1e-9,
            4 *
              Number.EPSILON *
              Math.max(1, Math.abs(actual), Math.abs(expected)),
          )))
  );
}

export interface LboEvidenceAssessment {
  status: "input-complete" | "abstained";
  base: FinancialYear | null;
  included: Included[];
  excluded: Excluded[];
  missing: LboMetric[];
  issues: string[];
  boundary: string;
}

/**
 * Inspect structured outputs from the trusted filing parser/review pipeline.
 * Status alone is not sufficient: recheck scope, source-cell metadata and units.
 * This pure function does not reopen a filing or authenticate caller assertions.
 */
export function assessLboEvidence(
  scope: LboEvidenceScope,
  facts: readonly LboEvidenceFact[],
  expectedBase?: FinancialYear,
): LboEvidenceAssessment {
  const excluded: Excluded[] = [];
  const included: Included[] = [];
  const issues: string[] = [];
  const abstain = (): LboEvidenceAssessment => ({
    status: "abstained",
    base: null,
    included,
    excluded,
    missing: metrics.filter(
      (metric) => !included.some((f) => f.metric === metric),
    ),
    issues,
    boundary,
  });
  if (!scopeIsValid(scope) || !Array.isArray(facts) || facts.length > 256) {
    issues.push(
      "Expected a valid annual scope and at most 256 evidence records",
    );
    return abstain();
  }
  const year = Number(scope.fiscalYearEnd.slice(0, 4));
  if (expectedBase !== undefined && expectedBase?.year !== year) {
    issues.push("Expected financials belong to a different fiscal year");
    return abstain();
  }

  const candidates: Included[] = [];
  for (const fact of facts) {
    const metric =
      fact && Object.hasOwn(required, fact.metric) ? fact.metric : null;
    const sourceId = identifier(fact?.citation?.sourceId)
      ? fact.citation.sourceId
      : null;
    const exclude = (reason: Reason) =>
      excluded.push({ metric, sourceId, reason });
    if (metric === null) {
      exclude("unknown-metric");
      continue;
    }
    if (!sameScope(fact, scope)) {
      exclude("out-of-scope");
      continue;
    }
    if (fact.status !== "verified") {
      exclude("not-verified");
      continue;
    }
    const citation = checkedCitation(fact.citation, scope, year);
    if (!citation) {
      exclude("invalid-citation");
      continue;
    }
    const amount = fact.amount;
    const shares = metric === "shares";
    if (
      !amount ||
      (shares
        ? amount.unit !== "shares"
        : amount.unit !== "INR lakh" && amount.unit !== "INR crore")
    ) {
      exclude("unsupported-unit");
      continue;
    }
    if (
      !Number.isFinite(amount.raw) ||
      (shares && (!Number.isSafeInteger(amount.raw) || amount.raw <= 0))
    ) {
      exclude("invalid-amount");
      continue;
    }

    const raw = amount.raw === 0 ? 0 : amount.raw;
    const value = amount.unit === "INR lakh" ? raw / 100 : raw;
    if ((raw !== 0 && value === 0) || !Number.isFinite(value)) {
      exclude("invalid-amount");
      continue;
    }
    candidates.push({
      metric,
      citation,
      amount: { raw, unit: amount.unit },
      normalized: { value, unit: shares ? "shares" : "INR crore" },
    });
  }

  // Reused evidence cells cannot support separately named metrics. Compare by
  // fingerprint rather than mutable source ID or URL; the period is fixed.
  const cellKey = (c: Citation) =>
    JSON.stringify([c.sha256, c.pdfPage, c.row.toLowerCase()]);
  const counts = new Map<string, Set<LboMetric>>();
  const versions = new Map<string, Set<string>>();
  for (const fact of candidates) {
    const key = cellKey(fact.citation);
    const fields = counts.get(key) ?? new Set<LboMetric>();
    fields.add(fact.metric);
    counts.set(key, fields);
    const { sourceId, sha256 } = fact.citation;
    const fingerprints = versions.get(sourceId) ?? new Set<string>();
    fingerprints.add(sha256);
    versions.set(sourceId, fingerprints);
  }
  for (const metric of metrics) {
    const matching = candidates.filter((f) => f.metric === metric);
    for (const fact of matching) {
      const reason =
        matching.length > 1
          ? "duplicate-metric"
          : versions.get(fact.citation.sourceId)!.size > 1
            ? "source-version-mismatch"
            : counts.get(cellKey(fact.citation))!.size > 1
              ? "reused-source-cell"
              : expectedBase &&
                  !matchesExpected(
                    metric,
                    fact.normalized.value,
                    expectedBase[metric],
                  )
                ? "expected-value-mismatch"
                : null;
      if (reason)
        excluded.push({ metric, reason, sourceId: fact.citation.sourceId });
      else included.push(fact);
    }
  }
  const key = (f: Excluded) => JSON.stringify([f.metric, f.reason, f.sourceId]);
  excluded.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  if (included.length !== metrics.length) return abstain();

  const base = Object.fromEntries([
    ["year", year],
    ...included.map((f) => [f.metric, f.normalized.value]),
  ]) as unknown as FinancialYear;
  issues.push(...validateLboInputs(base, [], DEFAULT_ASSUMPTIONS));
  if (issues.length) return abstain();
  return {
    status: "input-complete",
    base,
    included,
    excluded,
    missing: [],
    issues,
    boundary,
  };
}

export interface LboEvidenceReplay {
  schema: "buyout-lbo-evidence-v1";
  scope: LboEvidenceScope;
  facts: LboEvidenceFact[];
  /** Complete explicit terms, never defaults injected when replaying. */
  assumptions: Assumptions;
}

/** An explicit, reproducible scenario. No unsupported evidence or adjustments enter the model. */
export function runEvidenceLbo(
  scope: LboEvidenceScope,
  facts: readonly LboEvidenceFact[],
  assumptions: Assumptions,
) {
  const evidence = assessLboEvidence(scope, facts);
  if (!evidence.base)
    return { evidence, replay: null, model: null, modelIssues: [] };
  const errors = validateLboInputs(evidence.base, [], assumptions);
  if (errors.length)
    return { evidence, replay: null, model: null, modelIssues: errors };
  try {
    const explicit = Object.fromEntries(
      assumptionKeys.map((key) => [key, assumptions[key]]),
    ) as unknown as Assumptions;
    const model = runLbo(evidence.base, [], explicit);
    const exactScope = {
      companyId: scope.companyId,
      fiscalYearEnd: scope.fiscalYearEnd,
      basis: scope.basis,
      mode: scope.mode,
    };
    const replay: LboEvidenceReplay = {
      schema: "buyout-lbo-evidence-v1",
      scope: exactScope,
      facts: evidence.included.map((f) => ({
        ...exactScope,
        metric: f.metric,
        status: "verified",
        amount: f.amount,
        citation: f.citation,
      })),
      assumptions: explicit,
    };
    return { evidence, replay, model, modelIssues: [] };
  } catch (error) {
    return {
      evidence,
      replay: null,
      model: null,
      modelIssues: [
        error instanceof Error
          ? error.message
          : "Scenario could not be calculated",
      ],
    };
  }
}

export function replayEvidenceLbo(snapshot: LboEvidenceReplay) {
  if (snapshot?.schema !== "buyout-lbo-evidence-v1")
    throw new Error("Unsupported LBO evidence replay schema");
  return runEvidenceLbo(snapshot.scope, snapshot.facts, snapshot.assumptions);
}
