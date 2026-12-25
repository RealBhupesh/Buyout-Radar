// The general solver doubles its upper bracket until it reaches 1e12.
const maxRate = 2 ** 40;

/** Conventional periodic IRR. Multiple sign-change cash flows are deliberately unsupported. */
export function irr(flows: number[]): number | null {
  const years = flows.length - 1;
  if (years < 1 || !Number.isFinite(flows[0]) || flows[0] >= 0) return null;
  let interim = false;
  for (let i = 1; i <= years; i++) {
    if (!Number.isFinite(flows[i]) || flows[i] < 0) return null;
    if (i < years && flows[i] > 0) interim = true;
  }
  // The buyout model distributes cash only at exit. Its IRR is exactly the
  // annualized equity multiple. Keep the bracket for extreme ratios and for
  // cash flows with intermediate distributions.
  if (!interim) {
    if (flows[years] === 0) return -1;
    const multiple = flows[years] / -flows[0];
    if (Number.isFinite(multiple) && multiple > 0) {
      const rate = multiple ** (1 / years) - 1;
      return rate > maxRate ? null : Math.max(-0.999999999, rate);
    }
  }
  const npv = (r: number) =>
    flows.reduce((sum, v, i) => sum + v / Math.pow(1 + r, i), 0);
  let low = -0.999999999,
    high = 1;
  while (npv(high) > 0 && high < maxRate) high *= 2;
  if (npv(high) > 0) return null;
  for (let i = 0; i < 180; i++) {
    const mid = (low + high) / 2;
    if (mid === low || mid === high) break;
    if (npv(mid) > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
