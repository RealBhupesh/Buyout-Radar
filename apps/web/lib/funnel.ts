import {
  DEFAULT_ASSUMPTIONS,
  maxEntryPrice,
  qualityMetrics,
  type FunnelCriteria,
  type FunnelRow,
  type FunnelStage,
} from "@buyout/engine";
import type { BuyBox, Research } from "./research";

/** Funnel settings not already in the Buy Box. Size comes from the Buy Box. */
/** Browser storage key; included in research backups. */
export const FUNNEL_KEY = "buyout:funnel:v1";
export type FunnelSettings = Omit<
  FunnelCriteria,
  "minMarketCap" | "maxMarketCap"
>;
export const DEFAULT_FUNNEL: FunnelSettings = {
  minFitScore: 60,
  maxNetDebtToEbitda: 2,
  maxDiscountToMarket: 0.1,
  minPromoterPct: 40,
};
export const funnelCriteria = (
  box: BuyBox,
  s: FunnelSettings,
): FunnelCriteria => ({
  ...s,
  minMarketCap: box.minCap,
  maxMarketCap: box.maxCap,
});

/** Upper bound for each threshold; all are at least 0. */
const MAX_FUNNEL: FunnelSettings = {
  minFitScore: 100,
  maxNetDebtToEbitda: 20,
  maxDiscountToMarket: 1,
  minPromoterPct: 100,
};
export function isFunnelSettings(x: unknown): x is FunnelSettings {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return false;
  const s = x as Record<string, unknown>;
  const keys = Object.keys(DEFAULT_FUNNEL) as (keyof FunnelSettings)[];
  return (
    Object.keys(s).length === keys.length &&
    keys.every(
      (k) =>
        typeof s[k] === "number" &&
        Number.isFinite(s[k]) &&
        (s[k] as number) >= 0 &&
        (s[k] as number) <= MAX_FUNNEL[k],
    )
  );
}

/** The base-case hurdle every company's price test uses. */
export const BASE_HURDLE = DEFAULT_ASSUMPTIONS.hurdleRate;
export const hurdleLabel = (rate: number = BASE_HURDLE) =>
  `${Math.round(rate * 100)}% IRR`;

/** Plain-English reason a company leaves at each stage. */
export function stageRule(
  stage: FunnelStage | "shortlist",
  c: FunnelCriteria,
  hurdleRate: number = BASE_HURDLE,
) {
  const cr = (n: number) => `₹${n.toLocaleString("en-IN")} Cr`;
  return {
    data: "Data incomplete: open evidence or accounting issues",
    size: `Wrong size: market value outside ${cr(c.minMarketCap)}–${cr(c.maxMarketCap)}`,
    quality: `Weak fit: screening score below ${c.minFitScore}`,
    debt: `Already levered: net debt above ${c.maxNetDebtToEbitda}× EBITDA, or EBITDA not positive`,
    price: `Too expensive: a ${hurdleLabel(hurdleRate)} needs more than ${Math.round(c.maxDiscountToMarket * 100)}% below market, or no price earns it`,
    control: `No control seller: promoters hold under ${c.minPromoterPct}%`,
    shortlist: "Shortlist: passes every test",
  }[stage];
}

/** The funnel's view of one analysed company. Unknown values are null, never guessed. */
export function funnelRow(r: Research): FunnelRow {
  const complete = r.issues.length === 0;
  const hurdle =
    complete && r.company.marketCap > 0
      ? (() => {
          try {
            return maxEntryPrice(
              r.latest,
              r.company.adjustments,
              r.assumptions,
            );
          } catch {
            return null;
          }
        })()
      : null;
  return {
    id: r.company.id,
    dataComplete: complete,
    marketCap: r.company.marketCap > 0 ? r.company.marketCap : null,
    fitScore: complete ? r.fitScore : null,
    netDebtToEbitda: complete
      ? qualityMetrics(r.company.financials).netDebtToEbitda
      : null,
    hurdleDiscount: hurdle
      ? hurdle.equityValue / r.company.marketCap - 1
      : null,
    promoterPct: r.company.promoterPct,
  };
}
