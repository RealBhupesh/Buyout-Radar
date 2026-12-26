/**
 * Indian control transactions in industrials and auto components, recorded
 * only as their primary source states them. Undisclosed values are null.
 */
export interface Precedent {
  id: string;
  target: string;
  acquirer: string;
  /** YYYY-MM-DD */
  announced: string;
  sector: "Industrials" | "Auto components";
  /** Stake bought in the primary transaction, % of shares. */
  stakeAcquiredPct: number | null;
  /** INR per share. */
  pricePerShare: number | null;
  /** INR crore, 100% of equity at the deal price. */
  equityValue: number | null;
  /** Only when the source states it; never computed here. */
  evEbitda: number | null;
  openOffer: boolean;
  sourceUrl: string;
  sourceTitle: string;
  note: string;
}

const validDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  // An impossible date is NaN (toISOString would throw) or rolls over to another day.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function precedentIssues(deals: Precedent[]): string[] {
  const issues: string[] = [];
  const ids = new Set<string>();
  for (const d of deals) {
    const at = d.id || "(no id)";
    if (ids.has(d.id)) issues.push(`${at}: Duplicate id`);
    ids.add(d.id);
    if (!d.target.trim() || !d.acquirer.trim())
      issues.push(`${at}: target and acquirer required`);
    if (!/^https:\/\//.test(d.sourceUrl) || !d.sourceTitle.trim())
      issues.push(`${at}: https source with a title required`);
    if (!validDate(d.announced)) issues.push(`${at}: announced date invalid`);
    if (d.evEbitda !== null && !(d.evEbitda >= 1 && d.evEbitda <= 100))
      issues.push(`${at}: EV/EBITDA outside 1–100×`);
    if (
      d.stakeAcquiredPct !== null &&
      !(d.stakeAcquiredPct > 0 && d.stakeAcquiredPct <= 100)
    )
      issues.push(`${at}: stake outside 0–100%`);
    for (const k of ["pricePerShare", "equityValue"] as const)
      if (d[k] !== null && !(d[k]! > 0))
        issues.push(`${at}: ${k} must be positive`);
  }
  return issues;
}

export function precedentSummary(deals: Precedent[]) {
  const multiples = deals
    .flatMap((d) => (d.evEbitda === null ? [] : [d.evEbitda]))
    .sort((a, b) => a - b);
  const mid = Math.floor(multiples.length / 2);
  return {
    deals: deals.length,
    disclosed: multiples.length,
    medianEvEbitda: !multiples.length
      ? null
      : multiples.length % 2
        ? multiples[mid]
        : (multiples[mid - 1] + multiples[mid]) / 2,
  };
}
