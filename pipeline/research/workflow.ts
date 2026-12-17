import { createHash } from "node:crypto";
import pilot from "../../apps/web/data/pilot.json" with { type: "json" };
import {
  readFilingCell,
  type FilingCell,
  type OriginalUnit,
  type ResearchMetric,
} from "./table.ts";

type Mode = "synthetic" | "filing";
type Basis = "Standalone" | "Consolidated";
type Stage = "plan" | "discover" | "inspect" | "route";
type Reason =
  | "matched_reviewed_cell"
  | "unsupported_company"
  | "unsupported_basis"
  | "period_not_in_manifest"
  | "missing_local_filing"
  | "filing_unavailable"
  | "filing_exceeds_limit"
  | "filing_fingerprint_mismatch"
  | "filing_page_unreadable"
  | "ambiguous_or_missing_cell"
  | "reviewed_amount_disagrees";

interface Request {
  mode: Mode;
  companyId: string;
  basis: Basis;
  years: number[];
  metrics: ResearchMetric[];
}

interface Source {
  sourceId: string;
  kind: "synthetic" | "official-filing";
  sha256: string;
  pdfPage: number;
  printedPage: string;
  url: string | null;
}

interface Citation extends Source {
  header: string;
  row: string;
}

interface Claim {
  year: number;
  metric: ResearchMetric;
  status: "verified" | "abstained" | "review";
  reason: Reason;
  amount?: { raw: number; unit: OriginalUnit; crore: number };
  citation?: Citation;
}

interface TraceEntry {
  stage: Stage;
  outcome: string;
  count?: number;
}

export interface ResearchWorkflowReport {
  mode: Mode | null;
  status: "answered" | "partial" | "abstained" | "review" | "invalid-request";
  claims: Claim[];
  trace: TraceEntry[];
  boundary: string;
}

interface ApprovedFile {
  source: Source;
  unit: OriginalUnit;
  facts: ReadonlyMap<number, Record<ResearchMetric, number>>;
  syntheticTable?: string;
}

interface WorkflowOptions {
  /** Trusted host supplies the explicitly approved local bytes, never an arbitrary URL. */
  loadFiling?: (sourceId: string) => Promise<Uint8Array | undefined>;
}

const maxFilingBytes = 25_000_000;
const shanthiId = "pilot-shanthi-gears";
const shanthiSource = "shanthi-2026";
const syntheticTable = [
  "10 YEAR FINANCIAL HIGHLIGHTS",
  "(₹ Lakhs)",
  "Particulars\t2025-26\t2024-25",
  "OPERATING RESULTS",
  "Revenue (Excluding excise duty)\t12,345.67\t10,000.00",
  "Profit after Tax (PAT)\t(250.50)\t700.00",
  "SOURCES AND APPLICATION",
].join("\n");

function fingerprint(bytes: string | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function asRequest(input: unknown): Request | null {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    return null;
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).some(
      (key) =>
        !["mode", "companyId", "basis", "years", "metrics"].includes(key),
    ) ||
    (value.mode !== "filing" && value.mode !== "synthetic") ||
    typeof value.companyId !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,69}$/.test(value.companyId) ||
    (value.basis !== "Standalone" && value.basis !== "Consolidated") ||
    !Array.isArray(value.years) ||
    value.years.length < 1 ||
    value.years.length > 5 ||
    Array.from(value.years).some(
      (year) => !Number.isInteger(year) || year < 1900 || year > 2100,
    ) ||
    new Set(value.years).size !== value.years.length ||
    !Array.isArray(value.metrics) ||
    value.metrics.length < 1 ||
    value.metrics.length > 2 ||
    Array.from(value.metrics).some(
      (metric) => metric !== "revenue" && metric !== "pat",
    ) ||
    new Set(value.metrics).size !== value.metrics.length
  )
    return null;

  return {
    mode: value.mode,
    companyId: value.companyId,
    basis: value.basis,
    years: [...value.years] as number[],
    metrics: [...value.metrics] as ResearchMetric[],
  };
}

function toCitationsUrl(url: string, pdfPage: number): string | null {
  const parsed = new URL(url);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "www.shanthigears.com" ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    parsed.search ||
    !parsed.pathname.toLowerCase().endsWith(".pdf")
  )
    return null;
  parsed.hash = "page=" + pdfPage;
  return parsed.href;
}

// No broad lookup: the official format is reviewed for one exact source only.
function discover(request: Request): ApprovedFile | null {
  if (request.mode === "synthetic") {
    if (
      !["fixture-foundry", "fixture-disagreement"].includes(request.companyId)
    )
      return null;
    return {
      source: {
        sourceId: "synthetic-highlights-v1",
        kind: "synthetic",
        sha256: fingerprint(syntheticTable),
        pdfPage: 1,
        printedPage: "synthetic page 1",
        url: null,
      },
      unit: "INR lakh",
      facts: new Map([
        [2025, { revenue: 10000, pat: 700 }],
        [
          2026,
          {
            revenue:
              request.companyId === "fixture-disagreement" ? 10000 : 12345.67,
            pat: -250.5,
          },
        ],
      ]),
      syntheticTable,
    };
  }
  if (request.companyId !== shanthiId) return null;
  const companies = pilot.companies.filter((item) => item.id === shanthiId);
  const documents = pilot.documents.filter((item) => item.id === shanthiSource);
  const [company] = companies,
    [document] = documents;
  if (
    companies.length !== 1 ||
    documents.length !== 1 ||
    company.basis !== "Standalone" ||
    company.lboReady ||
    company.reviewStatus !== "independent-review-pending" ||
    document.pdfPage !== 24 ||
    !/^[a-f0-9]{64}$/.test(document.sha256) ||
    company.history.length !== 5 ||
    company.history.some(
      (row, i) =>
        row.year !== 2022 + i ||
        row.sourceId !== document.id ||
        !Number.isFinite(row.rawRevenue) ||
        row.rawRevenue <= 0 ||
        !Number.isFinite(row.rawPat),
    )
  )
    return null;
  const url = toCitationsUrl(document.url, document.pdfPage);
  if (!url || !["INR crore", "INR lakh"].includes(document.units)) return null;

  return {
    source: {
      sourceId: document.id,
      kind: "official-filing",
      sha256: document.sha256,
      pdfPage: document.pdfPage,
      printedPage: document.printedPage,
      url,
    },
    unit: document.units as OriginalUnit,
    facts: new Map(
      company.history
        .filter((row) => row.sourceId === document.id)
        .map((row) => [row.year, { revenue: row.rawRevenue, pat: row.rawPat }]),
    ),
  };
}

type Inspection = { text: string } | { reason: Reason };
async function inspect(
  file: ApprovedFile,
  { loadFiling }: WorkflowOptions,
): Promise<Inspection> {
  if (file.syntheticTable) return { text: file.syntheticTable };
  if (!loadFiling) return { reason: "missing_local_filing" };

  let bytes: Uint8Array | undefined;
  try {
    bytes = await loadFiling(file.source.sourceId);
  } catch {
    return { reason: "filing_unavailable" };
  }
  if (!bytes || bytes.byteLength === 0)
    return { reason: "missing_local_filing" };
  if (bytes.byteLength > maxFilingBytes)
    return { reason: "filing_exceeds_limit" };
  // Copy so a loader cannot modify data between validation and parsing.
  const pinned = Uint8Array.from(bytes);
  if (fingerprint(pinned) !== file.source.sha256)
    return { reason: "filing_fingerprint_mismatch" };

  try {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: pinned });
    try {
      const { pages } = await parser.getText({
        partial: [file.source.pdfPage],
      });
      const page = pages.find((entry) => entry.num === file.source.pdfPage);
      return page ? { text: page.text } : { reason: "filing_page_unreadable" };
    } finally {
      await parser.destroy();
    }
  } catch {
    return { reason: "filing_page_unreadable" };
  }
}

function resultForCell(
  claim: Pick<Claim, "year" | "metric">,
  cell: FilingCell | null,
  source: ApprovedFile,
  expected: number,
): Claim {
  if (!cell)
    return { ...claim, status: "review", reason: "ambiguous_or_missing_cell" };
  const citation = {
    ...source.source,
    header: cell.header,
    row: cell.row,
  };
  if (cell.amount !== expected || cell.unit !== source.unit)
    return {
      ...claim,
      status: "review",
      reason: "reviewed_amount_disagrees",
      citation,
    };
  return {
    ...claim,
    status: "verified",
    reason: "matched_reviewed_cell",
    amount: {
      raw: cell.amount,
      unit: cell.unit,
      crore: cell.unit === "INR lakh" ? cell.amount / 100 : cell.amount,
    },
    citation,
  };
}

/** Read-only structured agent workflow. No model, network, database or side effects. */
export async function runResearchWorkflow(
  input: unknown,
  options: WorkflowOptions = {},
): Promise<ResearchWorkflowReport> {
  const request = asRequest(input);
  const boundary =
    request?.mode === "synthetic"
      ? "Synthetic exercise, not a real issuer or an investment recommendation."
      : "Published filing figures only. This is not an independent audit, a deal recommendation, or approval to publish other figures.";
  if (!request)
    return {
      mode: null,
      status: "invalid-request",
      claims: [],
      trace: [{ stage: "plan", outcome: "invalid_request" }],
      boundary,
    };

  const plan = request.years.flatMap((year) =>
    request.metrics.map((metric) => ({ metric, year })),
  );
  const trace: TraceEntry[] = [
    { stage: "plan", outcome: "bounded_claim_set", count: plan.length },
  ];
  const file = request.basis === "Standalone" ? discover(request) : null;
  const unavailable =
    request.basis !== "Standalone"
      ? "unsupported_basis"
      : "unsupported_company";

  trace.push({
    stage: "discover",
    outcome: file ? "approved_source_found" : unavailable,
    count: file ? 1 : 0,
  });
  const intersectsManifest =
    file && request.years.some((year) => file.facts.has(year));
  const inspection =
    file && intersectsManifest ? await inspect(file, options) : null;
  trace.push({
    stage: "inspect",
    outcome: inspection
      ? "text" in inspection
        ? request.mode === "synthetic"
          ? "synthetic_table_loaded"
          : "pdf_fingerprint_and_page_matched"
        : inspection.reason
      : "no_in_scope_filing_to_inspect",
  });

  const claims = plan.map((target): Claim => {
    if (!file) return { ...target, status: "abstained", reason: unavailable };
    const reviewed = file.facts.get(target.year);
    if (!reviewed || !inspection)
      return {
        ...target,
        status: "abstained",
        reason: "period_not_in_manifest",
      };
    if ("reason" in inspection)
      return {
        ...target,
        status:
          inspection.reason === "missing_local_filing" ? "abstained" : "review",
        reason: inspection.reason,
      };
    return resultForCell(
      target,
      readFilingCell(inspection.text, target.year, target.metric),
      file,
      reviewed[target.metric],
    );
  });

  const verified = claims.filter((claim) => claim.status === "verified").length;
  const status = claims.some((claim) => claim.status === "review")
    ? "review"
    : verified === claims.length
      ? "answered"
      : verified > 0
        ? "partial"
        : "abstained";
  trace.push({ stage: "route", outcome: status, count: verified });
  return { mode: request.mode, status, claims, trace, boundary };
}
