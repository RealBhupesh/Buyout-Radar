import { score, type Label } from "../score";
import type { RoutedItem } from "../../ai/verify";
import { toCrore } from "../../ai/schema";

/** One hand-labelled annual report. Labels are keyed `<category>:p<page>`, amounts in crore. */
export interface KeyReport {
  id: string;
  split: "dev" | "heldout";
  url: string;
  pdfSha256: string;
  labels: (Label & { page: number; quote: string })[];
}

export interface RealEval {
  datasetKind: "real-filings";
  promptVersion: string;
  reports: number;
  labels: number;
  accepted: {
    precision: number | null;
    recall: number | null;
    f1: number | null;
  };
  acceptedOrReview: { recall: number | null };
  reviewRate: number | null;
  /** Counted automatically; classify each by hand in `notes` after the run. */
  errors: { kind: "missed" | "spurious"; count: number }[];
  /** Accepted-row F1 on at least eight held-out reports with at least one label; otherwise null. */
  realWorldAccuracy: number | null;
  notes: string;
}

export const MIN_HELDOUT = 8;
const asLabel = (r: RoutedItem): Label => ({
  key: `${r.answer.category}:p${r.answer.page}`,
  amount: toCrore(r.answer),
});

export function evaluate(
  runs: { report: KeyReport; routed: RoutedItem[] }[],
  promptVersion: string,
): RealEval {
  const expected = runs.flatMap((r) =>
    r.report.labels.map(({ key, amount }) => ({
      key: `${r.report.id}/${key}`,
      amount,
    })),
  );
  const pick = (statuses: RoutedItem["status"][]) =>
    runs.flatMap((r) =>
      r.routed
        .filter((x) => statuses.includes(x.status))
        .map((x) => {
          const l = asLabel(x);
          return { key: `${r.report.id}/${l.key}`, amount: l.amount };
        }),
    );
  const accepted = score(expected, pick(["accepted"]));
  const broad = score(expected, pick(["accepted", "review"]));
  const routed = runs.flatMap((r) => r.routed);
  const enough = runs.length >= MIN_HELDOUT && expected.length > 0;
  return {
    datasetKind: "real-filings",
    promptVersion,
    reports: runs.length,
    labels: expected.length,
    accepted: {
      precision: accepted.precision,
      recall: accepted.recall,
      f1: accepted.f1,
    },
    acceptedOrReview: { recall: broad.recall },
    reviewRate: routed.length
      ? routed.filter((r) => r.status === "review").length / routed.length
      : null,
    errors: [
      { kind: "missed", count: accepted.falseNegative },
      { kind: "spurious", count: accepted.falsePositive },
    ],
    realWorldAccuracy: enough ? accepted.f1 : null,
    notes: "",
  };
}

/**
 * The answer key must be fixed before the model sees the held-out reports:
 * twelve reports, the four with the lowest fingerprints are `dev`.
 */
export function validateKey(key: KeyReport[]): string[] {
  const issues: string[] = [];
  if (key.length !== 12)
    issues.push(`Answer key needs 12 reports, has ${key.length}`);
  if (new Set(key.map((r) => r.id)).size !== key.length)
    issues.push("Duplicate report id");
  const bySha = [...key].sort((a, b) => a.pdfSha256.localeCompare(b.pdfSha256));
  bySha.forEach((r, i) => {
    const want = i < 4 ? "dev" : "heldout";
    if (r.split !== want)
      issues.push(
        `${r.id}: split must be ${want} (four lowest fingerprints are dev)`,
      );
  });
  for (const r of key) {
    if (!/^[0-9a-f]{64}$/.test(r.pdfSha256))
      issues.push(`${r.id}: pdfSha256 invalid`);
    if (!r.url.startsWith("https://"))
      issues.push(`${r.id}: url must be https`);
    for (const l of r.labels) {
      if (!Number.isInteger(l.page) || l.page < 1)
        issues.push(`${r.id}: label page invalid`);
      if (!l.quote.trim())
        issues.push(`${r.id}: label on p.${l.page} has no quote`);
      if (!Number.isFinite(l.amount))
        issues.push(`${r.id}: label amount invalid`);
    }
  }
  return issues;
}
