"use client";
import {
  FUNNEL_STAGES,
  type FunnelCriteria,
  type FunnelExit,
  type FunnelResult,
} from "@buyout/engine";
import { hurdleLabel, stageRule, type FunnelSettings } from "../lib/funnel";

const LABELS: Record<FunnelExit, string> = {
  data: "Data",
  size: "Size",
  quality: "Quality",
  debt: "Debt",
  price: "Price",
  control: "Control",
  shortlist: "Shortlist",
};

const FIELDS: {
  key: keyof FunnelSettings;
  label: string;
  step: number;
  scale?: number;
}[] = [
  { key: "minFitScore", label: "Min fit score", step: 5 },
  { key: "maxNetDebtToEbitda", label: "Max net debt / EBITDA", step: 0.25 },
  {
    key: "maxDiscountToMarket",
    label: "Max discount to market %",
    step: 5,
    scale: 100,
  },
  { key: "minPromoterPct", label: "Min promoter holding %", step: 5 },
];

/** Universe on the left, shortlist on the right; each bar is the companies that left there. */
export function SourcingFunnel({
  result,
  criteria,
  settings,
  onSettings,
  selected,
  onSelect,
}: {
  result: FunnelResult;
  criteria: FunnelCriteria;
  settings: FunnelSettings;
  onSettings: (s: FunnelSettings) => void;
  selected: FunnelExit | null;
  onSelect: (s: FunnelExit | null) => void;
}) {
  const total = result.rows.length;
  let remaining = total;
  return (
    <section className="funnel-panel" aria-labelledby="funnel-title">
      <div className="panel-title">
        <h2 id="funnel-title">Sourcing funnel</h2>
        <span>
          {total} screened · {result.counts.shortlist} shortlisted
        </span>
      </div>
      <ol className="funnel-stages">
        {[...FUNNEL_STAGES, "shortlist" as const].map((stage) => {
          const before = remaining,
            left = result.counts[stage];
          remaining -= stage === "shortlist" ? 0 : left;
          const active = selected === stage;
          return (
            <li key={stage}>
              <button
                className={`funnel-stage ${active ? "active" : ""} ${stage === "shortlist" ? "is-shortlist" : ""}`}
                aria-pressed={active}
                onClick={() => onSelect(active ? null : stage)}
                title={stageRule(stage, criteria)}
              >
                <span className="funnel-label">{LABELS[stage]}</span>
                <span className="funnel-bar" aria-hidden>
                  <i
                    style={{ width: `${total ? (100 * before) / total : 0}%` }}
                  />
                </span>
                <strong className="funnel-count">{left}</strong>
                <span className="funnel-rule">
                  {stageRule(stage, criteria)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <details className="funnel-settings">
        <summary>Funnel tests</summary>
        <p className="fine-print">
          Size uses the Buy Box market-value range. Price is the hurdle equity
          value for a {hurdleLabel()} under base assumptions against recorded
          market value.
        </p>
        <div className="funnel-inputs">
          {FIELDS.map(({ key, label, step, scale = 1 }) => (
            <label key={key}>
              <span>{label}</span>
              <input
                type="number"
                min={0}
                step={step}
                value={Math.round(settings[key] * scale * 100) / 100}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v >= 0)
                    onSettings({ ...settings, [key]: v / scale });
                }}
              />
            </label>
          ))}
        </div>
      </details>
    </section>
  );
}
