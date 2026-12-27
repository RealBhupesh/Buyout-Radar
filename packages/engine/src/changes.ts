import { DEFAULT_ASSUMPTIONS } from "./defaults";
import { cashMetrics, normalizedEbitda } from "./earnings";
import type { Company, FinancialYear } from "./types";

/**
 * Cut-offs for the "what stands out" flags. Unreviewed simplifications chosen
 * for mid-cap industrial companies, not tested against real deals. Each applies
 * to the whole move between the two years, however far apart they are.
 */
export const CHANGE_THRESHOLDS = Object.freeze({
  /** Revenue, EBITDA or debt move, as a share of the opening figure. */
  materialMove: 0.05,
  /** EBITDA margin move, 0.02 is two percentage points. */
  marginMove: 0.02,
  /** Receivables growth minus revenue growth. */
  receivablesAhead: 0.1,
  /** Working-capital days. */
  workingCapitalDays: 10,
  /** Net debt / EBITDA move, with net cash counted as zero. */
  leverageTurns: 0.5,
  /** EBITDA / interest below which cover is flagged; the model's own floor. */
  coverFloor: DEFAULT_ASSUMPTIONS.coverageFloor,
  /** Cash conversion move, 0.25 is 25 percentage points. */
  conversionMove: 0.25,
  /** Capex / revenue move. */
  capexMove: 0.03,
  /** Share-count move that needs an explanation. */
  shareCountMove: 0.05,
  /** Net debt movement left over, as a share of EBITDA over the period. */
  unexplainedShare: 0.25,
});
/** Moves smaller than these are called "little change", neither good nor bad. */
export const LITTLE_CHANGE = Object.freeze({
  relative: 0.01,
  ratio: 0.005,
  days: 1,
  turns: 0.05,
  /** Interest cover, in turns. */
  cover: 0.5,
  /** Interest cover above this in both years is not compared. */
  ampleCover: 20,
});

export type ChangeKind = "amount" | "ratio" | "days" | "multiple" | "shares";
/** Why a value is not a plain number. */
export type ChangeState =
  | "net_cash"
  | "no_interest"
  | "ebitda_not_positive"
  | "no_prior_year"
  | "no_revenue";
export interface ChangeValue {
  value: number | null;
  state: ChangeState | null;
}
/** From the view of a lender or buyer. "context" is not scored either way. */
export type ChangeEffect = "better" | "worse" | "little" | "context";
export type ChangeGroup =
  "Earnings" | "Cash" | "Working capital" | "Debt" | "Ownership";
export interface ChangeLine {
  key: string;
  label: string;
  group: ChangeGroup;
  kind: ChangeKind;
  /** Set when both values are reported figures with their own source. */
  field: Exclude<keyof FinancialYear, "year"> | null;
  from: ChangeValue;
  to: ChangeValue;
  change: number | null;
  /** Null ("n/m") when the opening figure is zero or negative, or the sign flips. */
  percent: number | null;
  /** Compound annual growth; only for two or more years between positive figures. */
  cagr: number | null;
  effect: ChangeEffect;
}
export interface ChangeFlag {
  code: string;
  effect: "better" | "worse" | "check";
  message: string;
  why: string;
}
export interface EbitdaBridge {
  opening: number;
  /** Extra revenue at the opening margin. */
  growth: number;
  /** Change in margin on closing revenue. */
  margin: number;
  closing: number;
  change: number;
}
export interface NetDebtMovement {
  opening: number;
  /** Signed effects on net debt: positive raises it. */
  items: {
    key: "ebitda" | "taxPaid" | "interest" | "capex" | "workingCapital";
    label: string;
    amount: number;
  }[];
  /** What the statements in this dataset do not itemise. Never attributed. */
  other: number;
  closing: number;
  change: number;
}

/** Percentage change, or null when the opening figure makes it meaningless. */
export const percentChange = (from: number, to: number) =>
  from > 0 && to >= 0 ? (to - from) / from : null;
export const compoundGrowth = (from: number, to: number, years: number) =>
  years >= 2 && from > 0 && to > 0 ? (to / from) ** (1 / years) - 1 : null;

/** Strictly past a limit, ignoring floating-point noise at the limit itself. */
const past = (move: number | null, limit: number): move is number =>
  move !== null && move - limit > 1e-9;
const plain = (value: number): ChangeValue => ({ value, state: null });
const without = (state: ChangeState): ChangeValue => ({ value: null, state });
const workingCapital = (f: FinancialYear) =>
  f.receivables + f.inventory - f.payables;
const netDebt = (f: FinancialYear) => f.debt - f.cash;

const leverage = (f: FinancialYear, ebitda: number): ChangeValue =>
  netDebt(f) < 0
    ? without("net_cash")
    : ebitda > 0
      ? plain(netDebt(f) / ebitda)
      : without("ebitda_not_positive");
const cover = (f: FinancialYear, ebitda: number): ChangeValue =>
  f.interest <= 0
    ? without("no_interest")
    : ebitda > 0
      ? plain(ebitda / f.interest)
      : without("ebitda_not_positive");
const perRevenue = (f: FinancialYear, amount: number): ChangeValue =>
  f.revenue > 0 ? plain(amount / f.revenue) : without("no_revenue");

type Better = "up" | "down" | null;
const judge = (
  move: number,
  better: Better,
  tolerance: number,
): ChangeEffect =>
  Math.abs(move) < tolerance || move === 0
    ? "little"
    : better === null
      ? "context"
      : move > 0 === (better === "up")
        ? "better"
        : "worse";

const signed = (v: number, digits: number) =>
  `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}`;
const asPercent = (v: number) => `${signed(v * 100, 1)}%`;
const asTurns = (v: number) => `${signed(v, 1)}×`;

/**
 * Compares two fiscal years of one company. The years need not be adjacent.
 * EBITDA, margin, leverage and cover use normalized EBITDA; cash conversion and
 * the net debt movement use reported EBITDA, as the cash history does. The
 * caller is responsible for refusing companies with open data-quality issues.
 */
export function compareYears(
  company: Pick<Company, "financials" | "adjustments">,
  fromYear: number,
  toYear: number,
) {
  const years = [...company.financials].sort((x, y) => x.year - y.year);
  if (!(fromYear < toYear))
    throw new Error("The first year must be before the second");
  const pick = (year: number) => {
    const found = years.filter((f) => f.year === year);
    if (found.length !== 1)
      throw new Error(`FY${year} needs exactly one annual statement`);
    return found[0];
  };
  const a = pick(fromYear),
    b = pick(toYear),
    span = toYear - fromYear;
  const ebitdaA = normalizedEbitda(a.ebitda, company.adjustments, a.year),
    ebitdaB = normalizedEbitda(b.ebitda, company.adjustments, b.year);
  const normalized = company.adjustments.some(
    (x) => x.status === "accepted" && (x.year === a.year || x.year === b.year),
  );

  const ebitdaLabel = normalized ? "Reported EBITDA" : "EBITDA";

  const amount = (
    key: string,
    label: string,
    group: ChangeGroup,
    from: number,
    to: number,
    better: Better,
    field: ChangeLine["field"] = null,
    flow = false,
  ): ChangeLine => ({
    key,
    label,
    group,
    kind: key === "shares" ? "shares" : "amount",
    field,
    from: plain(from),
    to: plain(to),
    change: to - from,
    percent: percentChange(from, to),
    cagr: flow ? compoundGrowth(from, to, span) : null,
    effect: judge(
      to - from,
      better,
      LITTLE_CHANGE.relative * Math.max(Math.abs(from), Math.abs(to)),
    ),
  });
  const reported = (
    field: NonNullable<ChangeLine["field"]>,
    label: string,
    group: ChangeGroup,
    better: Better,
    flow = false,
  ) => amount(field, label, group, a[field], b[field], better, field, flow);
  const derived = (
    key: string,
    label: string,
    group: ChangeGroup,
    kind: "ratio" | "days" | "multiple",
    from: ChangeValue,
    to: ChangeValue,
    better: Better,
    effect?: ChangeEffect,
  ): ChangeLine => {
    const change =
      from.value === null || to.value === null ? null : to.value - from.value;
    const tolerance =
      LITTLE_CHANGE[
        kind === "ratio" ? "ratio" : kind === "days" ? "days" : "turns"
      ];
    return {
      key,
      label,
      group,
      kind,
      field: null,
      from,
      to,
      change,
      percent: null,
      cagr: null,
      effect:
        effect ??
        (change === null ? "context" : judge(change, better, tolerance)),
    };
  };

  const conversion = (f: FinancialYear): ChangeValue => {
    const prior = years.find((y) => y.year === f.year - 1);
    if (!prior) return without("no_prior_year");
    const value = cashMetrics([prior, f]).years[1].conversion;
    return value === null ? without("ebitda_not_positive") : plain(value);
  };
  const [marginA, marginB] = [
    perRevenue(a, ebitdaA),
    perRevenue(b, ebitdaB),
  ] as const;
  const [conversionA, conversionB] = [conversion(a), conversion(b)] as const;
  const [capexA, capexB] = [
    perRevenue(a, a.capex),
    perRevenue(b, b.capex),
  ] as const;
  const days = (f: FinancialYear) => perRevenue(f, workingCapital(f) * 365);
  const [daysA, daysB] = [days(a), days(b)] as const;
  const [leverageA, leverageB] = [
    leverage(a, ebitdaA),
    leverage(b, ebitdaB),
  ] as const;
  const [coverA, coverB] = [cover(a, ebitdaA), cover(b, ebitdaB)] as const;

  // States still rank: net cash beats any debt, and debt on no earnings is worst.
  const debtRank = (v: ChangeValue) =>
    v.state === "net_cash" ? -1 : v.state ? Infinity : v.value!;
  const coverRank = (v: ChangeValue, ebitda: number) =>
    v.value ?? (v.state === "no_interest" && ebitda > 0 ? Infinity : -Infinity);
  const rankEffect = (
    from: number,
    to: number,
    better: Better,
    tolerance: number,
  ): ChangeEffect =>
    from === to
      ? "context"
      : Number.isFinite(from) && Number.isFinite(to)
        ? judge(to - from, better, tolerance)
        : to > from === (better === "up")
          ? "better"
          : "worse";
  const [coverRankA, coverRankB] = [
    coverRank(coverA, ebitdaA),
    coverRank(coverB, ebitdaB),
  ];

  const lines: ChangeLine[] = [
    reported("revenue", "Revenue", "Earnings", "up", true),
    reported("ebitda", ebitdaLabel, "Earnings", "up", true),
    ...(normalized
      ? [
          amount(
            "normalizedEbitda",
            "Normalized EBITDA",
            "Earnings",
            ebitdaA,
            ebitdaB,
            "up",
            null,
            true,
          ),
        ]
      : []),
    derived(
      "margin",
      "EBITDA margin",
      "Earnings",
      "ratio",
      marginA,
      marginB,
      "up",
    ),
    reported("pat", "Profit after tax", "Earnings", "up", true),
    derived(
      "conversion",
      "Cash conversion",
      "Cash",
      "ratio",
      conversionA,
      conversionB,
      "up",
    ),
    reported("capex", "Capex", "Cash", null),
    derived(
      "capexIntensity",
      "Capex / revenue",
      "Cash",
      "ratio",
      capexA,
      capexB,
      null,
    ),
    reported("receivables", "Receivables", "Working capital", null),
    reported("inventory", "Inventory", "Working capital", null),
    reported("payables", "Payables", "Working capital", null),
    amount(
      "workingCapital",
      "Working capital",
      "Working capital",
      workingCapital(a),
      workingCapital(b),
      null,
    ),
    derived(
      "workingCapitalDays",
      "Working capital days",
      "Working capital",
      "days",
      daysA,
      daysB,
      "down",
    ),
    reported("debt", "Total debt", "Debt", "down"),
    reported("cash", "Cash", "Debt", "up"),
    amount("netDebt", "Net debt", "Debt", netDebt(a), netDebt(b), "down"),
    derived(
      "leverage",
      "Net debt / EBITDA",
      "Debt",
      "multiple",
      leverageA,
      leverageB,
      "down",
      rankEffect(
        debtRank(leverageA),
        debtRank(leverageB),
        "down",
        LITTLE_CHANGE.turns,
      ),
    ),
    reported("interest", "Interest expense", "Debt", "down"),
    derived(
      "cover",
      "Interest cover",
      "Debt",
      "multiple",
      coverA,
      coverB,
      "up",
      Math.min(coverRankA, coverRankB) > LITTLE_CHANGE.ampleCover
        ? "context"
        : rankEffect(coverRankA, coverRankB, "up", LITTLE_CHANGE.cover),
    ),
    reported("shares", "Share count", "Ownership", null),
  ];

  const bridge: EbitdaBridge | null =
    a.revenue > 0 && b.revenue > 0
      ? {
          opening: ebitdaA,
          growth: (b.revenue - a.revenue) * marginA.value!,
          margin: (marginB.value! - marginA.value!) * b.revenue,
          closing: ebitdaB,
          change: ebitdaB - ebitdaA,
        }
      : null;

  // Every year after the first must be present, or the flows are incomplete.
  const period = years.filter((f) => f.year > fromYear && f.year <= toYear);
  const total = (field: "ebitda" | "taxPaid" | "interest" | "capex") =>
    period.reduce((sum, f) => sum + f[field], 0);
  const complete =
    period.length === span &&
    new Set(period.map((f) => f.year)).size === period.length;
  let netDebtMovement: NetDebtMovement | null = null;
  if (complete) {
    const items: NetDebtMovement["items"] = [
      { key: "ebitda", label: ebitdaLabel, amount: -total("ebitda") },
      { key: "taxPaid", label: "Tax paid", amount: total("taxPaid") },
      { key: "interest", label: "Interest expense", amount: total("interest") },
      { key: "capex", label: "Capex", amount: total("capex") },
      {
        key: "workingCapital",
        label: "Working capital change",
        amount: workingCapital(b) - workingCapital(a),
      },
    ];
    const change = netDebt(b) - netDebt(a);
    netDebtMovement = {
      opening: netDebt(a),
      items,
      other: change - items.reduce((sum, i) => sum + i.amount, 0),
      closing: netDebt(b),
      change,
    };
  }

  const flags: ChangeFlag[] = [];
  const flag = (
    when: boolean,
    code: string,
    effect: ChangeFlag["effect"],
    message: () => string,
    why: string,
  ) => {
    if (when) flags.push({ code, effect, message: message(), why });
  };
  const t = CHANGE_THRESHOLDS;
  const revenueMove = percentChange(a.revenue, b.revenue);
  const ebitdaMove = percentChange(ebitdaA, ebitdaB);
  const receivablesMove = percentChange(a.receivables, b.receivables);
  const sharesMove = percentChange(a.shares, b.shares);
  const difference = (from: ChangeValue, to: ChangeValue) =>
    from.value === null || to.value === null ? null : to.value - from.value;
  const marginMove = difference(marginA, marginB);
  const daysMove = difference(daysA, daysB);
  const conversionMove = difference(conversionA, conversionB);
  const capexMove = difference(capexA, capexB);
  const turns = (v: ChangeValue) => (v.state === "net_cash" ? 0 : v.value);
  const leverageMove =
    turns(leverageA) === null || turns(leverageB) === null
      ? null
      : turns(leverageB)! - turns(leverageA)!;
  const describeLeverage = (v: ChangeValue) =>
    v.state === "net_cash" ? "net cash" : asTurns(v.value!);
  const points = (v: number) => `${Math.abs(v * 100).toFixed(1)} points`;

  flag(
    ebitdaA > 0 && ebitdaB <= 0,
    "ebitda_lost",
    "worse",
    () => `EBITDA went from positive to ${ebitdaB < 0 ? "negative" : "zero"}.`,
    "Acquisition debt is sized on EBITDA, so there is nothing to size it on.",
  );
  flag(
    ebitdaA <= 0 && ebitdaB > 0,
    "ebitda_regained",
    "better",
    () => `EBITDA went from ${ebitdaA < 0 ? "negative" : "zero"} to positive.`,
    "One positive year is a short record to size debt on.",
  );
  flag(
    revenueMove !== null && past(-revenueMove, t.materialMove),
    "revenue_fell",
    "worse",
    () => `Revenue fell ${asPercent(-revenueMove!)}.`,
    "Fixed costs are spread over fewer sales when revenue shrinks.",
  );
  flag(
    marginMove !== null && past(-marginMove, t.marginMove),
    "margin_fell",
    "worse",
    () =>
      `EBITDA margin fell ${points(marginMove!)}, to ${asPercent(marginB.value!)}.`,
    "Less of each rupee of sales is left to service debt.",
  );
  flag(
    past(marginMove, t.marginMove),
    "margin_rose",
    "better",
    () =>
      `EBITDA margin rose ${points(marginMove!)}, to ${asPercent(marginB.value!)}.`,
    "Debt sized on this year depends on the higher margin lasting.",
  );
  flag(
    ebitdaA > 0 &&
      past(b.debt - a.debt, t.materialMove * ebitdaA) &&
      (ebitdaMove === null || past(-ebitdaMove, t.materialMove)),
    "debt_up_ebitda_down",
    "worse",
    () => "Total debt rose while EBITDA fell.",
    "There is more to repay and less to repay it from.",
  );
  flag(
    past(leverageMove, t.leverageTurns),
    "leverage_rose",
    "worse",
    () =>
      `Net debt / EBITDA rose from ${describeLeverage(leverageA)} to ${describeLeverage(leverageB)}.`,
    "Existing debt is refinanced at closing and uses up room for new debt.",
  );
  flag(
    leverageMove !== null && past(-leverageMove, t.leverageTurns),
    "leverage_fell",
    "better",
    () =>
      `Net debt / EBITDA fell from ${describeLeverage(leverageA)} to ${describeLeverage(leverageB)}.`,
    "Less existing debt has to be refinanced at closing.",
  );
  flag(
    coverB.value !== null && coverB.value < t.coverFloor,
    "cover_low",
    "worse",
    () =>
      `Interest cover is ${asTurns(coverB.value!)} in FY${b.year}, below ${asTurns(t.coverFloor)}.`,
    "The buyout model uses the same floor to limit new debt.",
  );
  flag(
    receivablesMove !== null &&
      revenueMove !== null &&
      receivablesMove > 0 &&
      past(receivablesMove - revenueMove, t.receivablesAhead),
    "receivables_ahead",
    "worse",
    () =>
      `Receivables grew ${asPercent(receivablesMove!)} while revenue ${revenueMove! < 0 ? "fell" : "grew"} ${asPercent(Math.abs(revenueMove!))}.`,
    "Sales are taking longer to turn into cash. Check collections and terms.",
  );
  flag(
    daysMove !== null && past(Math.abs(daysMove), t.workingCapitalDays),
    daysMove !== null && daysMove > 0
      ? "working_capital_up"
      : "working_capital_down",
    daysMove !== null && daysMove > 0 ? "worse" : "better",
    () =>
      `Working capital ${daysMove! > 0 ? "rose" : "fell"} by ${Math.abs(daysMove!).toFixed(0)} days of revenue, to ${signed(daysB.value!, 0)}.`,
    daysMove !== null && daysMove > 0
      ? "More cash is tied up that could otherwise repay debt."
      : "Cash released once may not repeat in later years.",
  );
  flag(
    conversionB.value !== null && conversionB.value < 0,
    "cash_negative",
    "worse",
    () =>
      `Free cash flow before interest was negative in FY${b.year}, at ${asPercent(conversionB.value!)} of EBITDA.`,
    "Interest and repayments would have needed another source of cash.",
  );
  flag(
    conversionMove !== null &&
      past(Math.abs(conversionMove), t.conversionMove) &&
      !(conversionB.value! < 0),
    conversionMove !== null && conversionMove > 0
      ? "conversion_rose"
      : "conversion_fell",
    conversionMove !== null && conversionMove > 0 ? "better" : "worse",
    () =>
      `Cash conversion ${conversionMove! > 0 ? "rose" : "fell"} from ${asPercent(conversionA.value!)} to ${asPercent(conversionB.value!)} of EBITDA.`,
    "Debt is repaid from cash, not EBITDA. One year can be swung by timing.",
  );
  flag(
    capexMove !== null && past(Math.abs(capexMove), t.capexMove),
    capexMove !== null && capexMove > 0 ? "capex_up" : "capex_down",
    "check",
    () =>
      `Capex went from ${asPercent(capexA.value!)} to ${asPercent(capexB.value!)} of revenue.`,
    capexMove !== null && capexMove > 0
      ? "Check how much is maintenance and how much is new capacity."
      : "Check whether maintenance has been put off.",
  );
  flag(
    sharesMove !== null && past(Math.abs(sharesMove), t.shareCountMove),
    "share_count",
    "check",
    () =>
      `Share count ${sharesMove! > 0 ? "rose" : "fell"} ${asPercent(Math.abs(sharesMove!))}. The cause is not in this dataset.`,
    sharesMove !== null && sharesMove > 0
      ? "Check for a bonus issue, a split or newly issued shares before comparing anything per share."
      : "Check for a share consolidation or a buyback before comparing anything per share.",
  );
  flag(
    netDebtMovement !== null &&
      Math.abs(netDebtMovement.other) >
        t.unexplainedShare * Math.abs(total("ebitda")),
    "net_debt_unexplained",
    "check",
    () =>
      `₹${Math.abs(netDebtMovement!.other).toFixed(0)} Cr of the net debt movement is not itemised in this dataset.`,
    "Read the cash flow statement in the annual report to see what it was.",
  );

  return {
    from: a.year,
    to: b.year,
    span,
    /** True when an accepted adjustment changes EBITDA in either year. */
    normalized,
    lines,
    bridge,
    netDebtMovement,
    flags,
  };
}
export type YearComparison = ReturnType<typeof compareYears>;
