import { describe, expect, it } from "vitest";
import {
  precedentIssues,
  precedentSummary,
  type Precedent,
} from "../apps/web/lib/precedents";

const deal = (over: Partial<Precedent> = {}): Precedent => ({
  id: "a-b",
  target: "Target Ltd",
  acquirer: "Buyer Ltd",
  announced: "2021-06-01",
  sector: "Industrials",
  stakeAcquiredPct: 51,
  pricePerShare: 200,
  equityValue: 1200,
  evEbitda: 12,
  openOffer: true,
  sourceUrl: "https://www.bseindia.com/x.pdf",
  sourceTitle: "Public announcement",
  note: "Stated in the public announcement.",
  ...over,
});

describe("precedentIssues", () => {
  it("accepts a complete, sourced deal", () => {
    expect(precedentIssues([deal()])).toEqual([]);
  });
  it("requires an https source and a real date", () => {
    expect(
      precedentIssues([deal({ sourceUrl: "http://x" })]).join(" "),
    ).toMatch(/source/);
    expect(
      precedentIssues([deal({ announced: "2021-13-40" })]).join(" "),
    ).toMatch(/date/);
  });
  it("rejects an implausible multiple or stake", () => {
    expect(precedentIssues([deal({ evEbitda: 0.5 })]).join(" ")).toMatch(
      /EV\/EBITDA/,
    );
    expect(precedentIssues([deal({ evEbitda: 140 })]).join(" ")).toMatch(
      /EV\/EBITDA/,
    );
    expect(
      precedentIssues([deal({ stakeAcquiredPct: 120 })]).join(" "),
    ).toMatch(/stake/);
  });
  it("rejects duplicate ids", () => {
    expect(precedentIssues([deal(), deal()]).join(" ")).toMatch(/Duplicate/);
  });
  it("allows undisclosed values as null", () => {
    expect(
      precedentIssues([
        deal({
          evEbitda: null,
          equityValue: null,
          pricePerShare: null,
          stakeAcquiredPct: null,
        }),
      ]),
    ).toEqual([]);
  });
});

describe("precedentSummary", () => {
  it("takes the median of disclosed multiples only", () => {
    const s = precedentSummary([
      deal({ id: "a", evEbitda: 10 }),
      deal({ id: "b", evEbitda: 14 }),
      deal({ id: "c", evEbitda: null }),
      deal({ id: "d", evEbitda: 20 }),
    ]);
    expect(s).toEqual({ deals: 4, disclosed: 3, medianEvEbitda: 14 });
  });
  it("averages the middle pair for an even count", () => {
    expect(
      precedentSummary([
        deal({ id: "a", evEbitda: 10 }),
        deal({ id: "b", evEbitda: 14 }),
      ]).medianEvEbitda,
    ).toBe(12);
  });
  it("withholds the median when nothing is disclosed", () => {
    expect(
      precedentSummary([deal({ evEbitda: null })]).medianEvEbitda,
    ).toBeNull();
  });
});

import { readFileSync } from "node:fs";
describe("published precedents", () => {
  const deals = JSON.parse(
    readFileSync("apps/web/data/precedents.json", "utf8"),
  ) as Precedent[];
  it("has 12 or more sourced deals with no issues", () => {
    expect(deals.length).toBeGreaterThanOrEqual(12);
    expect(precedentIssues(deals)).toEqual([]);
  });
});
