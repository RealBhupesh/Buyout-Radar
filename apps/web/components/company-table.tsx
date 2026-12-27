"use client";
import Link from "next/link";
import { IntentLink } from "./intent-link";
import { useState } from "react";
import type { ResearchRow, BuyBox } from "../lib/research";
import { inBuyBox } from "../lib/research";
import { crore, multiple, pct } from "../lib/format";
import { CompanyWorkflowSummary } from "./company-workflow";
import { hurdleLabel } from "../lib/funnel";
import { Glyph } from "./icons";
export function CompanyTable({
  rows,
  buyBox,
  saved,
  onSave,
  selected,
  onCompare,
  showWorkflow = false,
  hurdleDiscounts,
  precedentMedian = null,
}: {
  rows: ResearchRow[];
  buyBox: BuyBox;
  saved: string[];
  onSave: (id: string) => void;
  selected: string[];
  onCompare: (id: string) => void;
  showWorkflow?: boolean;
  /** Hurdle equity value / market value - 1, by company id. */
  hurdleDiscounts?: Map<string, number | null>;
  /** Median disclosed EV / EBITDA of precedent control deals, for reference. */
  precedentMedian?: number | null;
}) {
  const [limit, setLimit] = useState(12);
  if (!rows.length)
    return (
      <div className="empty-state">
        <MarkEmpty />
        <h2>No companies in this view.</h2>
        <p>
          Try another search, broaden the Buy Box, or save a company from Radar.
        </p>
        <Link className="button tonal" href="/">
          Explore companies on Radar
        </Link>
      </div>
    );
  return (
    <>
      <div className="table-scroll">
        <table className="company-table">
          <caption className="sr-only">
            Ranked buyout research companies. All amounts in INR crore.
          </caption>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Compare</span>
              </th>
              <th scope="col">Company</th>
              <th scope="col">Market cap</th>
              <th scope="col">
                Entry EV / EBITDA
                {precedentMedian !== null && (
                  <span className="th-note">
                    precedent median {multiple(precedentMedian)}
                  </span>
                )}
              </th>
              <th scope="col">Cash conversion</th>
              <th scope="col">Model IRR</th>
              {hurdleDiscounts && (
                <th
                  scope="col"
                  title={`Equity value that earns a ${hurdleLabel()} under base assumptions, against recorded market value`}
                >
                  Price for {hurdleLabel()} vs market
                </th>
              )}
              <th scope="col">Research signal</th>
              {showWorkflow && <th scope="col">Research workflow</th>}
              <th scope="col">
                <span className="sr-only">Save</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((r) => (
              <tr key={r.company.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`Compare ${r.company.name}`}
                    checked={selected.includes(r.company.id)}
                    disabled={
                      selected.length >= 4 && !selected.includes(r.company.id)
                    }
                    onChange={() => onCompare(r.company.id)}
                  />
                </td>
                <td>
                  <div className="company-identity">
                    <IntentLink href={`/company/${r.company.id}`}>
                      <strong>{r.company.name}</strong>
                      <span>
                        {r.company.ticker} · {r.company.sector}
                      </span>
                    </IntentLink>
                  </div>
                </td>
                <td>{crore(r.company.marketCap)}</td>
                <td
                  className={
                    precedentMedian !== null &&
                    r.assumptions.entryMultiple > precedentMedian
                      ? "above-precedent"
                      : undefined
                  }
                  title={
                    precedentMedian !== null &&
                    r.assumptions.entryMultiple > precedentMedian
                      ? "Above the median of disclosed precedent control deals"
                      : undefined
                  }
                >
                  {multiple(r.assumptions.entryMultiple)}
                </td>
                <td>
                  <div className="conversion-cell">
                    <span>{pct(r.cash.averageConversion, 0)}</span>
                    <div className="conversion-track">
                      <i
                        style={{
                          width: `${Math.max(0, Math.min(100, (r.cash.averageConversion ?? 0) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                </td>
                <td
                  className={
                    r.irr !== null && r.irr >= buyBox.minIrr
                      ? "return-good"
                      : ""
                  }
                >
                  <strong>{r.valid ? pct(r.irr) : "Unavailable"}</strong>
                </td>
                {hurdleDiscounts && (
                  <td className="hurdle-cell">
                    {signedPct(hurdleDiscounts.get(r.company.id) ?? null)}
                  </td>
                )}
                <td>
                  <span
                    className={
                      !r.valid
                        ? "signal issue"
                        : inBuyBox(r, buyBox)
                          ? "signal qualified"
                          : "signal"
                    }
                  >
                    {r.status === "incomplete"
                      ? "Data incomplete"
                      : r.status === "unfunded"
                        ? "Funding shortfall"
                        : inBuyBox(r, buyBox)
                          ? "In your Buy Box"
                          : "Outside Buy Box"}
                  </span>
                </td>
                {showWorkflow && (
                  <td>
                    <CompanyWorkflowSummary
                      companyId={r.company.id}
                      name={r.company.name}
                    />
                  </td>
                )}
                <td>
                  <button
                    className={`save-button ${saved.includes(r.company.id) ? "saved" : ""}`}
                    onClick={() => onSave(r.company.id)}
                    aria-label={`${saved.includes(r.company.id) ? "Unsave" : "Save"} ${r.company.name}`}
                    aria-pressed={saved.includes(r.company.id)}
                  >
                    <Glyph name="save" size={17} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-bottom">
        <span>
          Showing {Math.min(limit, rows.length)} of {rows.length}{" "}
          {rows.length === 1 ? "company" : "companies"}
        </span>
        {limit < rows.length && (
          <button
            className="text-button"
            onClick={() => setLimit((n) => n + 12)}
          >
            Show {Math.min(12, rows.length - limit)} more{" "}
            <Glyph name="plus" size={14} />
          </button>
        )}
        <span>INR crore · Five-year hold</span>
      </div>
    </>
  );
}
function signedPct(v: number | null) {
  if (v === null) return "n/a";
  const s = `${Math.abs(v * 100).toFixed(0)}%`;
  return v >= 0 ? `+${s}` : `−${s}`;
}
function MarkEmpty() {
  return (
    <svg
      width="64"
      height="64"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="28" cy="28" r="19" stroke="currentColor" strokeWidth="3" />
      <path
        d="m42 42 14 14M18 28h20"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
