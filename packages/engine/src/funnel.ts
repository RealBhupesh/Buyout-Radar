/** Sourcing funnel: each company leaves at the first test it fails. */
export const FUNNEL_STAGES = [
  "data",
  "size",
  "quality",
  "debt",
  "price",
  "control",
] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];
export type FunnelExit = FunnelStage | "shortlist";

export interface FunnelCriteria {
  /** INR crore */
  minMarketCap: number;
  maxMarketCap: number;
  /** 0 to 100 */
  minFitScore: number;
  maxNetDebtToEbitda: number;
  /** 0.10 means the hurdle price may sit at most 10% below market. */
  maxDiscountToMarket: number;
  /** Percent of shares one seller can deliver. */
  minPromoterPct: number;
}
export interface FunnelRow {
  id: string;
  dataComplete: boolean;
  marketCap: number | null;
  fitScore: number | null;
  netDebtToEbitda: number | null;
  /** Hurdle equity value / market value - 1. Negative: the buyer must pay below market. */
  hurdleDiscount: number | null;
  promoterPct: number | null;
}
export interface FunnelResult {
  counts: Record<FunnelExit, number>;
  rows: { id: string; exit: FunnelExit }[];
}

const atLeast = (v: number | null, min: number) => v !== null && v >= min;
const atMost = (v: number | null, max: number) => v !== null && v <= max;

/** A null in the value a stage reads fails that stage. */
const PASSES: Record<
  FunnelStage,
  (r: FunnelRow, c: FunnelCriteria) => boolean
> = {
  data: (r) => r.dataComplete,
  size: (r, c) =>
    atLeast(r.marketCap, c.minMarketCap) && atMost(r.marketCap, c.maxMarketCap),
  quality: (r, c) => atLeast(r.fitScore, c.minFitScore),
  debt: (r, c) => atMost(r.netDebtToEbitda, c.maxNetDebtToEbitda),
  price: (r, c) => atLeast(r.hurdleDiscount, -c.maxDiscountToMarket),
  control: (r, c) => atLeast(r.promoterPct, c.minPromoterPct),
};

export function screenFunnel(
  rows: FunnelRow[],
  criteria: FunnelCriteria,
): FunnelResult {
  const counts = Object.fromEntries(
    [...FUNNEL_STAGES, "shortlist"].map((s) => [s, 0]),
  ) as Record<FunnelExit, number>;
  const placed = rows.map((r) => {
    const exit: FunnelExit =
      FUNNEL_STAGES.find((s) => !PASSES[s](r, criteria)) ?? "shortlist";
    counts[exit]++;
    return { id: r.id, exit };
  });
  return { counts, rows: placed };
}
