"use client";
import { useMemo, useState } from "react";
import {
  compareYears,
  type ChangeEffect,
  type ChangeFlag,
  type ChangeLine,
  type ChangeState,
  type ChangeValue,
  type Company,
  type YearComparison,
} from "@buyout/engine";
import { num } from "../lib/format";
import type { SourceSelection } from "./source-inspector";

/** Small figures keep enough decimals to show a move. */
const figure = (v: number) => {
  const size = Math.abs(v);
  return num(size, size === 0 || size >= 100 ? 0 : size >= 1 ? 1 : 2);
};
const minus = (v: number) => (v < 0 ? "−" : "");
const sign = (v: number) => (v < 0 ? "−" : v > 0 ? "+" : "");
const percent = (v: number) =>
  `${Math.abs(v * 100).toFixed(Math.abs(v) < 10 ? 1 : 0)}%`;

const STATE_TEXT: Record<ChangeState, string> = {
  net_cash: "Net cash",
  no_interest: "No interest",
  ebitda_not_positive: "Withheld",
  no_prior_year: "No prior year",
  no_revenue: "Withheld",
};
const EFFECT_TEXT: Record<ChangeEffect | ChangeFlag["effect"], string> = {
  better: "Better",
  worse: "Worse",
  little: "Little change",
  context: "Not scored",
  check: "Check",
};
const GROUPS = [
  "Earnings",
  "Cash",
  "Working capital",
  "Debt",
  "Ownership",
] as const;

function Effect({ value }: { value: keyof typeof EFFECT_TEXT }) {
  return (
    <span className={`change-effect effect-${value}`}>
      {EFFECT_TEXT[value]}
    </span>
  );
}

export function ChangesView({
  company,
  complete,
  onSelect,
}: {
  company: Company;
  complete: boolean;
  onSelect: (s: SourceSelection) => void;
}) {
  const years = useMemo(
    () =>
      [...new Set(company.financials.map((f) => f.year))].sort((a, b) => a - b),
    [company],
  );
  const [from, setFrom] = useState(years.at(-2)),
    [to, setTo] = useState(years.at(-1)!);
  const comparison = useMemo(
    () =>
      complete && from !== undefined ? compareYears(company, from, to) : null,
    [company, complete, from, to],
  );
  if (from === undefined)
    return (
      <section className="work-section">
        <h2>Nothing to compare yet</h2>
        <p className="section-explainer">
          Only FY{to} is on record. Changes need at least two annual statements.
        </p>
      </section>
    );
  if (!comparison)
    return (
      <section className="work-section">
        <h2>Changes withheld</h2>
        <p className="section-explainer">
          Resolve the data issues listed above first.
        </p>
      </section>
    );
  return (
    <div className="changes-view">
      <section className="work-section" aria-label="What stands out">
        <div className="work-section-heading change-heading">
          <h2>What stands out</h2>
          <div className="change-years">
            <label className="year-select">
              From
              <select
                aria-label="Compare from year"
                value={from}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setFrom(next);
                  if (to <= next) setTo(years.find((y) => y > next)!);
                }}
              >
                {years.slice(0, -1).map((y) => (
                  <option key={y} value={y}>
                    FY{y}
                  </option>
                ))}
              </select>
            </label>
            <label className="year-select">
              to
              <select
                aria-label="Compare to year"
                value={to}
                onChange={(e) => setTo(Number(e.target.value))}
              >
                {years
                  .filter((y) => y > from)
                  .map((y) => (
                    <option key={y} value={y}>
                      FY{y}
                    </option>
                  ))}
              </select>
            </label>
          </div>
        </div>
        {comparison.flags.length ? (
          <ul className="change-flags">
            {comparison.flags.map((f) => (
              <li key={f.code}>
                <Effect value={f.effect} />
                <p>
                  <strong>{f.message}</strong> {f.why}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="section-explainer">
            No move between these years passes the flag thresholds.
          </p>
        )}
        <p className="fine-print">
          Better and worse are from the view of a lender or buyer. The
          thresholds are fixed judgment calls that have not been reviewed, and
          they do not scale with the number of years compared.
        </p>
      </section>
      <Figures company={company} comparison={comparison} onSelect={onSelect} />
      <Bridge comparison={comparison} />
      <NetDebt comparison={comparison} />
    </div>
  );
}

function valueText(company: Company, line: ChangeLine, v: ChangeValue) {
  if (v.state) return STATE_TEXT[v.state];
  const value = v.value!;
  switch (line.kind) {
    case "ratio":
      return `${minus(value)}${percent(value)}`;
    case "days":
      return `${minus(value)}${num(Math.abs(value))}`;
    case "multiple":
      return `${num(value, value >= 100 ? 0 : 1)}×`;
    case "shares":
      // Sample share counts are illustrative and not in absolute units.
      return company.dataKind === "verified"
        ? `${num(value / 1e7, 2)} Cr`
        : num(value, 1);
    default:
      return line.key === "netDebt" && value < 0
        ? `Net cash ${figure(value)}`
        : `${minus(value)}${figure(value)}`;
  }
}
function changeText(company: Company, line: ChangeLine) {
  const c = line.change;
  if (c === null) {
    if (line.key === "leverage") {
      if (line.from.state === "net_cash" && line.to.state === "net_cash")
        return "Still net cash";
      if (line.to.state === "net_cash") return "Now net cash";
      if (line.from.state === "net_cash") return "No longer net cash";
    }
    return "n/m";
  }
  if (c === 0) return "No change";
  const size = Math.abs(c);
  switch (line.kind) {
    case "ratio":
      return size < 0.0005
        ? "Under 0.1 pts"
        : `${sign(c)}${(size * 100).toFixed(1)} pts`;
    case "days":
      return size < 0.5 ? "Under 1 day" : `${sign(c)}${num(size)} days`;
    case "multiple":
      return size < 0.05
        ? "Under 0.1×"
        : `${sign(c)}${num(size, size >= 100 ? 0 : 1)}×`;
    case "shares":
      return company.dataKind === "verified"
        ? `${sign(c)}${num(size / 1e7, 2)} Cr`
        : `${sign(c)}${num(size, 1)}`;
    default:
      return `${sign(c)}${figure(c)}`;
  }
}

function Figures({
  company,
  comparison,
  onSelect,
}: {
  company: Company;
  comparison: YearComparison;
  onSelect: (s: SourceSelection) => void;
}) {
  const { from, to, lines, normalized, span } = comparison;
  const cell = (line: ChangeLine, year: number, v: ChangeValue) => {
    const text = valueText(company, line, v),
      field = line.field;
    return field ? (
      <button
        className="financial-source"
        aria-label={`${line.label}, FY${year}: ${text}. Open source`}
        onClick={() => onSelect({ year, field })}
      >
        {text}
      </button>
    ) : (
      text
    );
  };
  return (
    <section className="work-section" aria-label="Figures compared">
      <div className="work-section-heading">
        <h2>
          FY{from} against FY{to}
        </h2>
        <span>₹ Cr unless marked</span>
      </div>
      <p className="section-explainer">
        Select an underlined figure to see its source page.
        {normalized
          ? " Margin, leverage and interest cover use normalized EBITDA. Cash conversion uses reported EBITDA."
          : " No accepted adjustments apply to these years, so EBITDA is as reported."}
      </p>
      <div className="table-scroll">
        <table className="financial-table change-table">
          <caption className="sr-only">
            {company.name}: FY{from} and FY{to} figures, the change, and whether
            it is better or worse for a lender or buyer
          </caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">FY{from}</th>
              <th scope="col">FY{to}</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          {GROUPS.map((group) => (
            <tbody key={group}>
              <tr className="change-group">
                <th scope="rowgroup" colSpan={4}>
                  {group}
                </th>
              </tr>
              {lines
                .filter((l) => l.group === group)
                .map((line) => (
                  <tr key={line.key}>
                    <th scope="row">{line.label}</th>
                    <td>{cell(line, from, line.from)}</td>
                    <td>{cell(line, to, line.to)}</td>
                    <td>
                      <div className="change-cell">
                        <span className="change-amount">
                          {line.change !== null && line.change !== 0 && (
                            <i aria-hidden="true">
                              {line.change > 0 ? "▲" : "▼"}
                            </i>
                          )}
                          {changeText(company, line)}
                        </span>
                        <span className="change-rate">
                          {(line.kind === "amount" || line.kind === "shares") &&
                            line.change !== 0 &&
                            (line.percent === null
                              ? "% n/m"
                              : `${sign(line.percent)}${percent(line.percent)}`)}
                          {line.cagr !== null && (
                            <small>
                              CAGR {minus(line.cagr)}
                              {percent(line.cagr)}
                            </small>
                          )}
                        </span>
                        {line.change !== 0 && <Effect value={line.effect} />}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="fine-print">
        Changes are worked out before rounding. n/m means not meaningful: no
        percentage is given from a zero or negative figure or across a change of
        sign. Leverage and cover are withheld when EBITDA is not positive.
        Capex, working capital amounts and share count are not scored, because a
        rise can be good or bad.
        {span > 1 &&
          ` CAGR is the compound annual rate over ${span} years between two positive figures.`}
        {company.dataKind === "verified" &&
          " EBITDA leaves out other income and exceptional items; profit after tax includes them."}
      </p>
    </section>
  );
}

interface Step {
  label: string;
  /** Total bars start at zero; the rest continue from the running figure. */
  total?: boolean;
  value: number;
  tone: "total" | "better" | "worse" | "unknown";
}
function Waterfall({ steps }: { steps: Step[] }) {
  let running = 0;
  const bars = steps.map((s) => {
    const start = s.total ? 0 : running;
    running = s.total ? s.value : running + s.value;
    return { ...s, start, end: running };
  });
  const low = Math.min(0, ...bars.map((b) => b.end)),
    high = Math.max(0, ...bars.map((b) => b.end)),
    size = high - low || 1;
  const at = (v: number) => ((v - low) / size) * 100;
  return (
    <ul className="change-bridge">
      {bars.map((b) => (
        <li
          key={b.label}
          className={`bridge-row ${b.total ? "bridge-end" : ""}`}
        >
          <span>{b.label}</span>
          <div className="bridge-track" aria-hidden="true">
            <i
              className={`bar-${b.tone}`}
              style={{
                minWidth: b.value === 0 ? 0 : 2,
                left: `${at(Math.min(b.start, b.end))}%`,
                width: `${(Math.abs(b.end - b.start) / size) * 100}%`,
              }}
            />
            {low < 0 && <b style={{ left: `${at(0)}%` }} />}
          </div>
          <strong>
            {b.total ? minus(b.value) : sign(b.value)}
            {figure(b.value)}
          </strong>
        </li>
      ))}
    </ul>
  );
}

function Bridge({ comparison }: { comparison: YearComparison }) {
  const { bridge, normalized, from, to } = comparison;
  const name = normalized ? "normalized EBITDA" : "EBITDA";
  const tone = (v: number): Step["tone"] => (v < 0 ? "worse" : "better");
  return (
    <section className="work-section" aria-label="EBITDA bridge">
      <div className="work-section-heading">
        <h2>How {name} moved</h2>
        {bridge && (
          <span>
            {sign(bridge.change)}₹{figure(bridge.change)} Cr
          </span>
        )}
      </div>
      {bridge ? (
        <>
          <Waterfall
            steps={[
              {
                label: `FY${from}`,
                total: true,
                value: bridge.opening,
                tone: "total",
              },
              {
                label: "Revenue change",
                value: bridge.growth,
                tone: tone(bridge.growth),
              },
              {
                label: "Margin change",
                value: bridge.margin,
                tone: tone(bridge.margin),
              },
              {
                label: `FY${to}`,
                total: true,
                value: bridge.closing,
                tone: "total",
              },
            ]}
          />
          <p className="fine-print">
            ₹ Cr. Revenue change is the extra or lost revenue at the FY{from}{" "}
            margin. Margin change is the move in margin on FY{to} revenue. The
            two add up to the full change before rounding. This is arithmetic,
            not a cause.
          </p>
        </>
      ) : (
        <p className="section-explainer">
          Withheld: both years need positive revenue.
        </p>
      )}
    </section>
  );
}

function NetDebt({ comparison }: { comparison: YearComparison }) {
  const { netDebtMovement: m, normalized, from, to, span } = comparison;
  const tone = (v: number): Step["tone"] => (v > 0 ? "worse" : "better");
  const end = (year: number, value: number): Step => ({
    label: `FY${year} net ${value < 0 ? "cash" : "debt"}`,
    total: true,
    value,
    tone: "total",
  });
  return (
    <section className="work-section" aria-label="Net debt movement">
      <div className="work-section-heading">
        <h2>How net debt moved</h2>
        {m && (
          <span>
            {sign(m.change)}₹{figure(m.change)} Cr
          </span>
        )}
      </div>
      {m ? (
        <>
          <p className="section-explainer">
            A plus raises net debt and a minus lowers it.
            {span > 1 &&
              ` Flows are the total of FY${from + 1} to FY${to}, ${span} years.`}
          </p>
          <Waterfall
            steps={[
              end(from, m.opening),
              ...m.items.map((i) => ({
                label: i.label,
                value: i.amount,
                tone: tone(i.amount),
              })),
              {
                label: "Other / not itemised",
                value: m.other,
                tone: "unknown" as const,
              },
              end(to, m.closing),
            ]}
          />
          <p className="fine-print">
            ₹ Cr. Net cash is shown as a negative.
            {normalized &&
              " Reported EBITDA is used here, not normalized."}{" "}
            Interest is the expense charged, which can differ from the cash
            paid. Other / not itemised is whatever is left over. This dataset
            holds no dividends, acquisitions, share issues or other income, so
            the remainder is not explained here.
          </p>
        </>
      ) : (
        <p className="section-explainer">
          Withheld: a year between FY{from} and FY{to} is missing.
        </p>
      )}
    </section>
  );
}
