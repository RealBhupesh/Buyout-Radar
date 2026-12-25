"use client";
import Link from "next/link";
import { useState } from "react";
import type { ScreeningRow, BuyBox } from "../lib/research";
import { buyBoxChecks, inBuyBox } from "../lib/research";
import { crore, multiple, pct } from "../lib/format";
import { CompanyWorkflowSummary } from "./company-workflow";
import { PanelDialog } from "./dialog";
import { Glyph } from "./icons";

function signalLabel(row: ScreeningRow, box: BuyBox) {
  if (row.status === "incomplete") return "Data incomplete";
  if (row.status === "unfunded") return "Funding shortfall";
  return inBuyBox(row, box) ? "In your Buy Box" : "Outside Buy Box";
}

function ScreeningDetails({
  row,
  box,
  onClose,
}: {
  row: ScreeningRow;
  box: BuyBox;
  onClose: () => void;
}) {
  const checks = buyBoxChecks(row, box);
  const { company, model } = row;
  const criteria = [
    [
      "Model IRR",
      row.valid && row.irr !== null ? pct(row.irr) : null,
      `At least ${pct(box.minIrr)}`,
      checks.irr,
    ],
    [
      "Cash conversion",
      row.cash.averageConversion === null
        ? null
        : pct(row.cash.averageConversion),
      `At least ${pct(box.minConversion)}`,
      checks.conversion,
    ],
    [
      "Promoter pledge",
      `${company.pledgedPct.toFixed(1)}%`,
      `At most ${box.maxPledge}%`,
      checks.pledge,
    ],
    [
      "Market cap",
      crore(company.marketCap),
      `${crore(box.minCap)} – ${crore(box.maxCap)}`,
      checks.marketCap,
    ],
  ] as const;
  return (
    <PanelDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Buy Box · ${company.name}`}
      description={`${signalLabel(row, box)}. Base case for ${company.ticker} · ${company.dataKind === "demo" ? "Fictional company" : "Published financials"}.`}
    >
      {!row.valid && (
        <p className="signal-reason">
          {row.issues.length
            ? row.issues.join(". ")
            : model?.fundingGap
              ? `The base case needs ${crore(model.fundingGap)} of additional funding.`
              : "Check projected earnings and cash flows."}{" "}
          Returns are withheld.
        </p>
      )}
      <dl className="screening-checks">
        {criteria.map(([label, value, threshold, passes]) => (
          <div key={label}>
            <dt>
              {label}
              <span>{threshold}</span>
            </dt>
            <dd>
              {value ?? "Unavailable"}
              <span data-passed={passes}>
                {passes ? "Meets" : value === null ? "Withheld" : "Outside"}
              </span>
            </dd>
          </div>
        ))}
      </dl>
      <Link className="button primary" href={`/company/${company.id}`}>
        Open company <Glyph name="arrow" size={15} />
      </Link>
    </PanelDialog>
  );
}

export function CompanyTable({
  rows,
  buyBox,
  saved,
  onSave,
  selected,
  onCompare,
  showWorkflow = false,
}: {
  rows: ScreeningRow[];
  buyBox: BuyBox;
  saved: string[];
  onSave: (id: string) => void;
  selected: string[];
  onCompare: (id: string) => void;
  showWorkflow?: boolean;
}) {
  const [limit, setLimit] = useState(12);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const inspected =
    inspectedId && rows.find((r) => r.company.id === inspectedId);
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
              <th scope="col">Entry EV / EBITDA</th>
              <th scope="col">Cash conversion</th>
              <th scope="col">Model IRR</th>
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
                    <Link href={`/company/${r.company.id}`}>
                      <strong>{r.company.name}</strong>
                      <span>
                        {r.company.ticker} · {r.company.sector}
                      </span>
                    </Link>
                  </div>
                </td>
                <td data-label="Market cap">{crore(r.company.marketCap)}</td>
                <td data-label="Entry">
                  {multiple(r.assumptions.entryMultiple)}
                </td>
                <td data-label="Cash conv.">
                  {pct(r.cash.averageConversion, 0)}
                </td>
                <td
                  data-label="Model IRR"
                  className={
                    r.irr !== null && r.irr >= buyBox.minIrr
                      ? "return-good"
                      : ""
                  }
                >
                  <strong>{r.valid ? pct(r.irr) : "Unavailable"}</strong>
                </td>
                <td>
                  <button
                    type="button"
                    className={r.valid ? "signal" : "signal issue"}
                    aria-haspopup="dialog"
                    aria-label={`${signalLabel(r, buyBox)} · Buy Box checks for ${r.company.name}`}
                    onClick={() => setInspectedId(r.company.id)}
                  >
                    {signalLabel(r, buyBox)}
                  </button>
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
      {inspected && (
        <ScreeningDetails
          row={inspected}
          box={buyBox}
          onClose={() => setInspectedId(null)}
        />
      )}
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
