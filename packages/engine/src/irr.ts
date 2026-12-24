/** Lowest rate reported for a near-total loss; an exact total loss is -1. */
const MIN_RATE = -0.999999999;
/** Rates above this are treated as unbounded. */
const MAX_RATE = 2 ** 40;

/**
 * IRR of one outflow and one later inflow, which is every modeled sponsor
 * return because interim distributions are not modeled. Exact, no iteration.
 */
export function terminalIrr(
  invested: number,
  proceeds: number,
  years: number,
): number | null {
  if (!(invested > 0) || !(proceeds >= 0) || proceeds === Infinity) return null;
  if (proceeds === 0) return -1;
  const rate = Math.pow(proceeds / invested, 1 / years) - 1;
  return rate > MAX_RATE ? null : Math.max(MIN_RATE, rate);
}

/** Conventional periodic IRR. Multiple sign-change cash flows are deliberately unsupported. */
export function irr(flows: number[]): number | null {
  if (
    flows.length < 2 ||
    flows.some((v) => !Number.isFinite(v)) ||
    flows[0] >= 0 ||
    flows.slice(1).some((v) => v < 0)
  )
    return null;
  const paid = flows.flatMap((v, i) => (i > 0 && v > 0 ? [i] : []));
  if (paid.length === 0) return -1;
  if (paid.length === 1) return terminalIrr(-flows[0], flows[paid[0]], paid[0]);
  const npv = (r: number) =>
    flows.reduce((sum, v, i) => sum + v / Math.pow(1 + r, i), 0);
  let low = MIN_RATE,
    high = 1;
  while (npv(high) > 0 && high < MAX_RATE) high *= 2;
  if (npv(high) > 0) return null;
  for (let i = 0; i < 180; i++) {
    const mid = (low + high) / 2;
    if (mid === low || mid === high) break; // No representable rate between.
    if (npv(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
