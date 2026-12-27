import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import {
  CHANGE_THRESHOLDS,
  compareYears,
  compoundGrowth,
  percentChange,
  type Adjustment,
  type Company,
  type FinancialYear,
} from "../packages/engine/src/index";
import { ChangesView } from "../apps/web/components/changes-view";
import { base } from "./fixtures";

const universe = JSON.parse(
  readFileSync("apps/web/data/universe.json", "utf8"),
) as Company[];
/** Opening year unless overridden: revenue 1000, EBITDA 200, WC 180, net debt 50. */
const year = (y: number, o: Partial<FinancialYear> = {}): FinancialYear => ({
  ...base,
  year: y,
  ...o,
});
const compare = (
  a: Partial<FinancialYear>,
  b: Partial<FinancialYear>,
  adjustments: Adjustment[] = [],
) =>
  compareYears(
    { financials: [year(2025, a), year(2026, b)], adjustments },
    2025,
    2026,
  );
type Result = ReturnType<typeof compareYears>;
const line = (r: Result, key: string) => r.lines.find((l) => l.key === key)!;
const codes = (r: Result) => r.flags.map((f) => f.code);
const accepted = (y: number, amount: number): Adjustment => ({
  id: `a${y}`,
  year: y,
  label: "One-off",
  amount,
  quote: "q",
  page: 1,
  filingId: "f",
  status: "accepted",
});

describe("percentage change and CAGR", () => {
  it("is not given from a zero or negative base, or across a sign change", () => {
    expect(percentChange(100, 125)).toBe(0.25);
    expect(percentChange(100, 0)).toBe(-1);
    for (const [a, b] of [
      [0, 5],
      [-10, 5],
      [-10, -5],
      [10, -5],
    ])
      expect(percentChange(a, b)).toBeNull();
  });
  it("needs two or more years between positive figures", () => {
    expect(compoundGrowth(100, 121, 2)).toBeCloseTo(0.1, 12);
    expect(compoundGrowth(100, 121, 1)).toBeNull();
    expect(compoundGrowth(0, 121, 2)).toBeNull();
    expect(compoundGrowth(100, -121, 2)).toBeNull();
  });
});

describe("year comparison", () => {
  const r = compare(
    {},
    {
      revenue: 1200,
      ebitda: 300,
      receivables: 180,
      inventory: 150,
      payables: 90,
      capex: 60,
      taxPaid: 50,
      interest: 15,
      debt: 160,
      cash: 40,
    },
  );
  it("matches hand calculations", () => {
    expect(line(r, "revenue")).toMatchObject({ change: 200, percent: 0.2 });
    expect(line(r, "margin").from.value).toBe(0.2);
    expect(line(r, "margin").to.value).toBe(0.25);
    expect(line(r, "margin").change).toBeCloseTo(0.05, 12);
    // Working capital 180 to 240; FCF 300 - 50 - 60 - 60 = 130.
    expect(line(r, "workingCapital")).toMatchObject({
      from: { value: 180 },
      to: { value: 240 },
    });
    expect(line(r, "conversion").to.value).toBeCloseTo(130 / 300, 12);
    expect(line(r, "conversion").from.state).toBe("no_prior_year");
    expect(line(r, "conversion").change).toBeNull();
    expect(line(r, "capexIntensity").change).toBeCloseTo(0.01, 12);
    expect(line(r, "workingCapitalDays").from.value).toBeCloseTo(65.7, 10);
    expect(line(r, "workingCapitalDays").to.value).toBeCloseTo(73, 10);
    expect(line(r, "netDebt")).toMatchObject({ change: 70, effect: "worse" });
    expect(line(r, "leverage").from.value).toBe(0.25);
    expect(line(r, "leverage").to.value).toBeCloseTo(0.4, 12);
    expect(line(r, "cover").to.value).toBe(20);
  });
  it("splits EBITDA into revenue at the old margin and margin on new revenue", () => {
    // 200 more revenue at 20% is 40; 5 points on 1200 is 60.
    expect(r.bridge!.growth).toBeCloseTo(40, 10);
    expect(r.bridge!.margin).toBeCloseTo(60, 10);
    expect(r.bridge!.change).toBe(100);
  });
  it("leaves the net debt remainder unattributed", () => {
    // -300 + 50 + 15 + 60 + 60 = -115, but net debt rose 70.
    expect(r.netDebtMovement!.items.map((i) => i.amount)).toEqual([
      -300, 50, 15, 60, 60,
    ]);
    expect(r.netDebtMovement!.other).toBe(185);
    expect(
      r.flags.find((f) => f.code === "net_debt_unexplained"),
    ).toMatchObject({
      effect: "check",
      message: expect.stringContaining("₹185 Cr"),
    });
  });
  it("adds up flows across non-adjacent years and refuses gaps", () => {
    const financials = [
      year(2024),
      year(2025, { ebitda: 100, capex: 10 }),
      year(2026, { revenue: 1210 }),
    ];
    const long = compareYears({ financials, adjustments: [] }, 2024, 2026);
    expect(long.span).toBe(2);
    expect(line(long, "revenue").cagr).toBeCloseTo(0.1, 12);
    expect(long.netDebtMovement!.items[0].amount).toBe(-300);
    expect(long.netDebtMovement!.items[3].amount).toBe(50);
    const gap = { financials: [financials[0], financials[2]], adjustments: [] };
    const across = compareYears(gap, 2024, 2026);
    expect(across.netDebtMovement).toBeNull();
    expect(line(across, "conversion").to.state).toBe("no_prior_year");
  });
  it("rejects reversed, equal, missing and duplicated years", () => {
    const c = { financials: [year(2025), year(2026)], adjustments: [] };
    expect(() => compareYears(c, 2026, 2025)).toThrow(/before/);
    expect(() => compareYears(c, 2026, 2026)).toThrow(/before/);
    expect(() => compareYears(c, 2024, 2026)).toThrow(/FY2024/);
    expect(() =>
      compareYears(
        { ...c, financials: [...c.financials, year(2026)] },
        2025,
        2026,
      ),
    ).toThrow(/FY2026/);
  });
  it("uses accepted adjustments only, and keeps cash lines on reported EBITDA", () => {
    const n = compare({}, {}, [
      accepted(2026, 50),
      { ...accepted(2025, 99), status: "review" },
    ]);
    expect(n.normalized).toBe(true);
    expect(line(n, "ebitda")).toMatchObject({
      label: "Reported EBITDA",
      change: 0,
    });
    expect(line(n, "normalizedEbitda")).toMatchObject({
      change: 50,
      field: null,
    });
    expect(line(n, "margin").to.value).toBe(0.25);
    expect(line(n, "leverage").to.value).toBe(0.2);
    expect(n.bridge!.closing).toBe(250);
    expect(n.netDebtMovement!.items[0].amount).toBe(-200);
    // Reported: (200 - 40 - 40 - 0) / 200.
    expect(line(n, "conversion").to.value).toBeCloseTo(0.6, 12);
    expect(compare({}, {}, [accepted(2024, 9)]).normalized).toBe(false);
  });
});

describe("awkward figures", () => {
  it("withholds ratios on negative EBITDA and still ranks the move", () => {
    const r = compare({}, { ebitda: -20, pat: -60 });
    expect(line(r, "ebitda")).toMatchObject({
      percent: null,
      change: -220,
      effect: "worse",
    });
    expect(line(r, "pat")).toMatchObject({ percent: null, effect: "worse" });
    for (const key of ["leverage", "cover", "conversion"])
      expect(line(r, key).to).toEqual({
        value: null,
        state: "ebitda_not_positive",
      });
    expect(line(r, "leverage").effect).toBe("worse");
    expect(line(r, "cover").effect).toBe("worse");
    expect(codes(r)).toContain("ebitda_lost");
    expect(r.bridge!.growth + r.bridge!.margin).toBeCloseTo(-220, 10);
    const back = compare({ ebitda: -20 }, {});
    expect(codes(back)).toContain("ebitda_regained");
    expect(line(back, "leverage").effect).toBe("better");
  });
  it("shows net cash as a state, never as a negative multiple", () => {
    const into = compare({}, { cash: 150 });
    expect(line(into, "leverage").to).toEqual({
      value: null,
      state: "net_cash",
    });
    expect(line(into, "leverage").effect).toBe("better");
    expect(line(into, "netDebt")).toMatchObject({
      change: -100,
      percent: null,
    });
    const both = compare({ cash: 150 }, { cash: 160 });
    expect(line(both, "leverage").effect).toBe("context");
    expect(line(both, "netDebt").percent).toBeNull();
    expect(line(compare({ cash: 150 }, {}), "leverage").effect).toBe("worse");
  });
  it("handles no interest, very high cover and no revenue", () => {
    const none = compare({ interest: 0 }, { interest: 50 });
    expect(line(none, "cover")).toMatchObject({
      from: { state: "no_interest" },
      change: null,
      effect: "worse",
    });
    expect(line(none, "interest").percent).toBeNull();
    const high = compare({ interest: 0.1 }, { interest: 1 });
    expect(line(high, "cover").effect).toBe("context");
    const empty = compare({ revenue: 0 }, {});
    expect(empty.bridge).toBeNull();
    expect(line(empty, "margin").from.state).toBe("no_revenue");
  });
});

describe("what stands out", () => {
  it("says nothing when nothing moved", () => {
    // Same balance sheet both years, so make the cash flow close as well.
    const r = compare({}, { debt: 50, cash: 108 });
    expect(
      codes(compare({}, {})).filter((c) => c !== "net_debt_unexplained"),
    ).toEqual([]);
    expect(r.netDebtMovement!.other).toBe(0);
    expect(codes(r)).toEqual([]);
  });
  it.each([
    ["margin_fell", { ebitda: 180 }, { ebitda: 179 }],
    ["margin_rose", { ebitda: 220 }, { ebitda: 221 }],
    ["revenue_fell", { revenue: 950 }, { revenue: 949 }],
    ["receivables_ahead", { receivables: 132 }, { receivables: 133 }],
    ["working_capital_up", { inventory: 157 }, { inventory: 158 }],
    ["working_capital_down", { inventory: 103 }, { inventory: 102 }],
    ["capex_up", { capex: 70 }, { capex: 71 }],
    ["capex_down", { capex: 10 }, { capex: 9 }],
    ["leverage_rose", { debt: 200 }, { debt: 201 }],
    ["cover_low", { interest: 80 }, { interest: 81 }],
    ["share_count", { shares: 10.5 }, { shares: 10.6 }],
    ["share_count", { shares: 9.5 }, { shares: 9.4 }],
    [
      "debt_up_ebitda_down",
      { ebitda: 189, debt: 110 },
      { ebitda: 189, debt: 111 },
    ],
    [
      "debt_up_ebitda_down",
      { ebitda: 190, debt: 111 },
      { ebitda: 189, debt: 111 },
    ],
  ] as [string, Partial<FinancialYear>, Partial<FinancialYear>][])(
    "%s fires past its threshold and not at it",
    (code, at, past) => {
      expect(codes(compare({}, at))).not.toContain(code);
      expect(codes(compare({}, past))).toContain(code);
    },
  );
  it("flags cash conversion moves, and negative cash only once", () => {
    const run = (capex: number) =>
      compareYears(
        {
          financials: [year(2024), year(2025), year(2026, { capex })],
          adjustments: [],
        },
        2025,
        2026,
      );
    // Conversion is 0.6 in FY2025 and (160 - capex) / 200 in FY2026.
    expect(codes(run(89))).not.toContain("conversion_fell");
    expect(codes(run(91))).toContain("conversion_fell");
    expect(codes(run(170))).toContain("cash_negative");
    expect(codes(run(170))).not.toContain("conversion_fell");
  });
  it("counts net cash as zero leverage", () => {
    const r = compare({ cash: 150 }, { debt: 200 });
    expect(r.flags.find((f) => f.code === "leverage_rose")!.message).toBe(
      "Net debt / EBITDA rose from net cash to 0.8×.",
    );
    expect(codes(compare({ debt: 200 }, { cash: 150 }))).toContain(
      "leverage_fell",
    );
  });
  it("asks for a check on share jumps and never calls them dilution", () => {
    const gna = compareYears(
      universe.find((c) => c.id === "univ-gna-axles")!,
      2023,
      2024,
    );
    const flag = gna.flags.find((f) => f.code === "share_count")!;
    expect(flag.effect).toBe("check");
    expect(flag.message).toContain("rose 100.0%");
    expect(line(gna, "shares").effect).toBe("context");
    expect(flag.message + flag.why).not.toMatch(/dilut/i);
  });
  it("keeps its thresholds fixed and shares the model's cover floor", () => {
    expect(Object.isFrozen(CHANGE_THRESHOLDS)).toBe(true);
    expect(CHANGE_THRESHOLDS.coverFloor).toBe(2.5);
  });
});

describe("real companies", () => {
  const pairs = universe.flatMap((c) =>
    c.financials.flatMap((a) =>
      c.financials
        .filter((b) => b.year > a.year)
        .map((b) => [c.name, a.year, b.year, c] as const),
    ),
  );
  it("covers every pair of years in all nine companies", () => {
    expect(universe).toHaveLength(9);
    expect(pairs).toHaveLength(90);
  });
  it.each(pairs)("%s FY%i to FY%i reconciles", (_, from, to, c) => {
    const r = compareYears(c, from, to);
    const a = c.financials.find((f) => f.year === from)!,
      b = c.financials.find((f) => f.year === to)!;
    const { bridge, netDebtMovement: m } = r;
    expect(bridge!.growth + bridge!.margin).toBeCloseTo(b.ebitda - a.ebitda, 8);
    expect(
      m!.opening + m!.items.reduce((s, i) => s + i.amount, 0) + m!.other,
    ).toBeCloseTo(b.debt - b.cash, 8);
    for (const l of r.lines) {
      for (const v of [l.from, l.to, l.change, l.percent, l.cagr])
        if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
      // A figure offered as reported must have a filing page behind it.
      if (l.field)
        for (const y of [from, to])
          expect(
            c.sources.some((s) => s.field === l.field && s.year === y),
          ).toBe(true);
    }
  });
});

describe("Changes tab", () => {
  const render = (company: Company, complete = true) =>
    renderToStaticMarkup(
      createElement(ChangesView, { company, complete, onSelect: () => {} }),
    );
  it("explains a one-year history, whatever else is open", () => {
    const one = {
      ...universe[0],
      financials: universe[0].financials.slice(-1),
    };
    for (const complete of [true, false])
      expect(render(one, complete)).toContain(
        "Only FY2026 is on record. Changes need at least two annual statements.",
      );
  });
  it("shows no figures while data issues are open", () => {
    const html = render(universe[0], false);
    expect(html).toContain("Changes withheld");
    expect(html).not.toContain("<table");
  });
  it("names normalized EBITDA when an adjustment is accepted", () => {
    expect(render(universe[0])).not.toContain("Normalized EBITDA");
    const html = render({
      ...universe[0],
      adjustments: [accepted(2026, 10)],
    });
    expect(html).toContain("Normalized EBITDA");
    expect(html).toContain("How normalized EBITDA moved");
  });
});
