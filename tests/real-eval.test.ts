import { describe, expect, it } from "vitest";
import {
  evaluate,
  validateKey,
  type KeyReport,
} from "../pipeline/eval/real/evaluate";
import type { RoutedItem } from "../pipeline/ai/verify";

const sha = (n: number) => n.toString(16).padStart(64, "0");
const report = (n: number, labels: KeyReport["labels"] = []): KeyReport => ({
  id: `r${n}`,
  split: "heldout",
  url: `https://example.com/r${n}.pdf`,
  pdfSha256: sha(n),
  labels,
});
const label = (page: number, amount: number) => ({
  key: `one-off:p${page}`,
  amount,
  page,
  quote: `An exceptional charge of INR ${amount} crore.`,
});
const routed = (
  page: number,
  amount: number,
  status: RoutedItem["status"] = "accepted",
): RoutedItem => ({
  answer: {
    item: "charge",
    amount,
    unit: "crore",
    quote: "q",
    page,
    category: "one-off",
    direction: "add",
  },
  alternatives: [],
  status,
  reason: "",
});
const eight = (labels: KeyReport["labels"][] = []) =>
  Array.from({ length: 8 }, (_, i) => ({
    report: report(i, labels[i] ?? []),
    routed: [] as RoutedItem[],
  }));

describe("evaluate", () => {
  it("withholds accuracy below eight reports", () => {
    const e = evaluate(eight().slice(0, 7), "v");
    expect(e.reports).toBe(7);
    expect(e.realWorldAccuracy).toBeNull();
  });

  it("withholds accuracy with no labels", () => {
    const e = evaluate(eight(), "v");
    expect(e.labels).toBe(0);
    expect(e.realWorldAccuracy).toBeNull();
  });

  it("reports f1 otherwise", () => {
    const runs = eight([[label(12, 4.78), label(30, 1.5)]]);
    runs[0].routed = [routed(12, 4.78), routed(40, 9.99)];
    const e = evaluate(runs, "notes-v1.1");
    expect(e.accepted).toEqual({ precision: 0.5, recall: 0.5, f1: 0.5 });
    expect(e.realWorldAccuracy).toBe(0.5);
    expect(e.errors).toEqual([
      { kind: "missed", count: 1 },
      { kind: "spurious", count: 1 },
    ]);
  });

  it("counts review items toward recall only in acceptedOrReview", () => {
    const runs = eight([[label(12, 4.78)]]);
    runs[0].routed = [routed(12, 4.78, "review")];
    const e = evaluate(runs, "v");
    expect(e.accepted.recall).toBe(0);
    expect(e.acceptedOrReview.recall).toBe(1);
    expect(e.reviewRate).toBe(1);
  });
});

describe("validateKey", () => {
  const twelve = () =>
    Array.from({ length: 12 }, (_, i) => ({
      ...report(i + 1, [label(3, 1)]),
      split: (i < 4 ? "dev" : "heldout") as KeyReport["split"],
    }));

  it("accepts twelve reports split by fingerprint", () => {
    expect(validateKey(twelve())).toEqual([]);
  });

  it("rejects a split that does not follow the fingerprint rule", () => {
    const key = twelve();
    key[0].split = "heldout";
    key[11].split = "dev";
    expect(validateKey(key).join(" ")).toMatch(/split/);
  });

  it("rejects a label without a quote", () => {
    const key = twelve();
    key[5].labels[0].quote = "";
    expect(validateKey(key).join(" ")).toMatch(/quote/);
  });

  it("rejects fewer than twelve reports", () => {
    expect(validateKey(twelve().slice(0, 11)).join(" ")).toMatch(/12 reports/);
  });
});
