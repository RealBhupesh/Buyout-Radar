"use client";
import { useMemo } from "react";
import {
  LBO_FIT_FACTORS,
  TAKEOVER_RULES,
  type Assumptions,
  type Company,
} from "@buyout/engine";
import {
  DEFAULT_DEAL_TERMS,
  diligencePack,
  type DealTerms,
  type DiligencePack,
} from "../lib/diligence";
import { crore, multiple, num, pct } from "../lib/format";

const WITHHELD = "Withheld";
const orWithheld = (v: number | null, format: (v: number) => string) =>
  v === null ? WITHHELD : format(v);
const signedPct = (v: number) =>
  `${v < 0 ? "−" : "+"}${Math.abs(v * 100).toFixed(1)}%`;
const share = (v: number) => `${v.toFixed(1)}%`;

export function DealAnalysis({
  company,
  assumptions,
  terms,
  onTerms,
}: {
  company: Company;
  assumptions: Assumptions;
  terms: DealTerms;
  onTerms: (t: DealTerms) => void;
}) {
  const result = useMemo(() => {
    try {
      return {
        pack: diligencePack(company, assumptions, terms),
        error: null,
      };
    } catch (e) {
      return { pack: null, error: (e as Error).message };
    }
  }, [company, assumptions, terms]);
  const { pack } = result;
  if (!pack)
    return (
      <section className="work-section">
        <h2>Deal analysis unavailable</h2>
        <p className="section-explainer">{result.error}</p>
      </section>
    );
  return (
    <>
      <PriceDiscipline company={company} pack={pack} />
      <ExitTiming pack={pack} />
      <Cases pack={pack} />
      <Headroom pack={pack} />
      <TakePrivate pack={pack} terms={terms} onTerms={onTerms} />
      <ScreeningScore pack={pack} />
    </>
  );
}

function PriceDiscipline({
  company,
  pack,
}: {
  company: Company;
  pack: DiligencePack;
}) {
  const { hurdlePrice, market, assumptions: a, terms, model } = pack;
  return (
    <section className="work-section" aria-label="What to pay">
      <div className="work-section-heading">
        <h2>What to pay</h2>
        <span>Market value {crore(company.marketCap)}</span>
      </div>
      <p className="section-explainer">
        The same plan at three prices. Debt is sized on EBITDA, so a higher
        price is paid entirely in sponsor equity.
      </p>
      <div className="table-scroll">
        <table className="financial-table">
          <caption className="sr-only">
            Entry price, premium to market and sponsor return
          </caption>
          <thead>
            <tr>
              <th scope="col">Price</th>
              <th scope="col">IRR</th>
              <th scope="col">Entry EV / EBITDA</th>
              <th scope="col">Equity value</th>
              <th scope="col">vs market</th>
              <th scope="col">MOIC</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Your scenario</th>
              <td>{orWithheld(model.irr, pct)}</td>
              <td>{multiple(a.entryMultiple)}</td>
              <td>{crore(model.purchaseEquity)}</td>
              <td>{orWithheld(market.impliedPremium, signedPct)}</td>
              <td>{orWithheld(model.moic, multiple)}</td>
            </tr>
            <tr>
              <th scope="row">Market plus {pct(terms.premium, 0)}</th>
              <td>{orWithheld(market.irr, pct)}</td>
              <td>{orWithheld(market.entryMultiple, multiple)}</td>
              <td>
                {market.entryMultiple === null
                  ? WITHHELD
                  : crore(company.marketCap * (1 + terms.premium))}
              </td>
              <td>{signedPct(terms.premium)}</td>
              <td>{orWithheld(market.moic, multiple)}</td>
            </tr>
            <tr className="total-row">
              <th scope="row">Highest price for {pct(a.hurdleRate, 0)}</th>
              {hurdlePrice ? (
                <>
                  <td>{pct(hurdlePrice.targetIrr)}</td>
                  <td>{multiple(hurdlePrice.entryMultiple)}</td>
                  <td>{crore(hurdlePrice.equityValue)}</td>
                  <td>
                    {company.marketCap > 0
                      ? signedPct(
                          hurdlePrice.equityValue / company.marketCap - 1,
                        )
                      : WITHHELD}
                  </td>
                  <td>
                    {multiple((1 + hurdlePrice.targetIrr) ** a.holdYears)}
                  </td>
                </>
              ) : (
                <td colSpan={5}>No funded price earns this hurdle</td>
              )}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="fine-print">
        Change the premium under Take-private structure below. Returns are
        withheld when the plan has a funding gap.
      </p>
    </section>
  );
}

function ExitTiming({ pack }: { pack: DiligencePack }) {
  const { exitYears, model, assumptions: a } = pack;
  const best = exitYears.reduce<(typeof exitYears)[number] | null>(
    (top, y) =>
      y.irr !== null && (top === null || y.irr > top.irr!) ? y : top,
    null,
  );
  return (
    <section className="work-section" aria-label="Returns by exit year">
      <div className="work-section-heading">
        <h2>Returns by exit year</h2>
        <span>{multiple(a.exitMultiple)} exit</span>
      </div>
      <p className="section-explainer">
        {best
          ? `IRR peaks at ${pct(best.irr)} with a sale at the end of FY${best.year}. Only the sale date moves; the plan and debt schedule stay fixed.`
          : "No exit can be shown: the plan needs funding that is not modeled."}
      </p>
      <div className="table-scroll">
        <table className="financial-table">
          <caption className="sr-only">
            Sponsor returns and debt metrics for a sale at the end of each year
          </caption>
          <thead>
            <tr>
              <th scope="col">Sale at end of</th>
              <th scope="col">IRR</th>
              <th scope="col">MOIC</th>
              <th scope="col">Exit equity</th>
              <th scope="col">Net debt / EBITDA</th>
              <th scope="col">Debt service cover</th>
            </tr>
          </thead>
          <tbody>
            {exitYears.map((y, i) => (
              <tr key={y.year}>
                <th scope="row">
                  FY{y.year} · year {y.holdYears}
                </th>
                <td
                  className={
                    y.irr !== null && y.irr >= a.hurdleRate
                      ? "meets-hurdle"
                      : undefined
                  }
                >
                  {orWithheld(y.irr, pct)}
                </td>
                <td>{orWithheld(y.moic, multiple)}</td>
                <td>{y.moic === null ? WITHHELD : crore(y.exitEquity)}</td>
                <td>{y.moic === null ? WITHHELD : multiple(y.netLeverage)}</td>
                <td>
                  {model.projections[i].dscr === null
                    ? "No debt service"
                    : multiple(model.projections[i].dscr)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine-print">
        Shaded returns meet your {pct(a.hurdleRate, 0)} hurdle. Every exit from
        the first year with a funding gap onward is withheld.
      </p>
    </section>
  );
}

const CASE_NOTES: Record<string, string> = {
  Downside: "Growth −4 pts, margin −2 pts, exit −1.0×",
  Base: "Your scenario, unchanged",
  Upside: "Growth +3 pts, margin +1 pt, exit +1.0×",
};
function Cases({ pack }: { pack: DiligencePack }) {
  return (
    <section
      className="work-section"
      aria-label="Downside, base and upside cases"
    >
      <h2>Downside, base and upside</h2>
      <p className="section-explainer">
        Fixed changes around your scenario. They are not forecasts and carry no
        probabilities.
      </p>
      <div className="table-scroll">
        <table className="financial-table">
          <caption className="sr-only">
            Sponsor returns in the downside, base and upside cases
          </caption>
          <thead>
            <tr>
              <th scope="col">Case</th>
              <th scope="col">IRR</th>
              <th scope="col">MOIC</th>
              <th scope="col">Funding gap</th>
            </tr>
          </thead>
          <tbody>
            {pack.cases.map((c) => (
              <tr key={c.name}>
                <th scope="row">
                  {c.name}
                  <small>{CASE_NOTES[c.name]}</small>
                </th>
                <td>{orWithheld(c.irr, pct)}</td>
                <td>{orWithheld(c.moic, multiple)}</td>
                <td>
                  {c.fundingGap === null ? "Unavailable" : crore(c.fundingGap)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Headroom({ pack }: { pack: DiligencePack }) {
  const { headroom, assumptions: a } = pack;
  // The capital test needs a funded plan, so it can stop where funding does.
  const fundingBinds =
    headroom.capital !== null &&
    headroom.funding !== null &&
    headroom.funding < 0.99 &&
    Math.abs(headroom.capital - headroom.funding) < 1e-6;
  const tests = [
    [
      "Funding",
      headroom.funding,
      headroom.funding === null
        ? "The plan runs short of cash as it stands"
        : "before the plan runs short of cash",
    ],
    [
      "Interest cover",
      headroom.coverage,
      headroom.coverage === null
        ? `Cover is below ${multiple(a.coverageFloor)} as it stands`
        : `before cover drops below ${multiple(a.coverageFloor)} in any year`,
    ],
    [
      "Capital",
      headroom.capital,
      headroom.capital === null
        ? headroom.funding === null
          ? "Needs a funded plan first"
          : "The sponsor gets back less than 1.0× as it stands"
        : fundingBinds
          ? "Money back until funding runs out"
          : "before the sponsor gets back less than 1.0×",
    ],
  ] as const;
  return (
    <section className="work-section" aria-label="Earnings headroom">
      <h2>How far earnings can fall</h2>
      <p className="section-explainer">
        The largest EBITDA shortfall in every year of the plan before each test
        fails. Capex and working capital stay at plan.
      </p>
      <dl className="deal-facts">
        {tests.map(([label, value, note]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value === null
                ? "Already fails"
                : value >= 0.99
                  ? "Over 99%"
                  : pct(value)}
            </dd>
            <span>{note}</span>
          </div>
        ))}
      </dl>
    </section>
  );
}

const TERM_FIELDS = [
  {
    key: "premium",
    label: "Premium to market",
    min: 0,
    max: 1,
  },
  {
    key: "promoterStakeSold",
    label: "Promoter stake sold",
    min: 0,
    max: 1,
  },
  {
    key: "acceptance",
    label: "Open offer accepted",
    min: 0,
    max: 1,
  },
] as const;
function TakePrivate({
  pack,
  terms,
  onTerms,
}: {
  pack: DiligencePack;
  terms: DealTerms;
  onTerms: (t: DealTerms) => void;
}) {
  const s = pack.structure;
  const changed = TERM_FIELDS.some(
    (f) => terms[f.key] !== DEFAULT_DEAL_TERMS[f.key],
  );
  return (
    <section className="work-section" aria-label="Take-private structure">
      <div className="work-section-heading">
        <h2>Take-private structure</h2>
        {changed && (
          <button
            className="text-button"
            onClick={() => onTerms(DEFAULT_DEAL_TERMS)}
          >
            Reset deal terms
          </button>
        )}
      </div>
      <p className="section-explainer">
        Buy the promoter block, make the open offer, then see how close the
        buyer gets to delisting.
      </p>
      <div className="deal-terms">
        {TERM_FIELDS.map((f) => (
          <label className="dial" key={f.key}>
            <span>
              {f.label}
              <strong>{pct(terms[f.key], 0)}</strong>
            </span>
            <input
              type="range"
              aria-label={f.label}
              aria-valuetext={pct(terms[f.key], 0)}
              min={f.min}
              max={f.max}
              step={0.05}
              value={terms[f.key]}
              onChange={(e) =>
                onTerms({ ...terms, [f.key]: Number(e.target.value) })
              }
            />
          </label>
        ))}
      </div>
      {!s ? (
        <p className="error-text" role="status">
          Structure unavailable: the company has no usable market value or
          EBITDA.
        </p>
      ) : (
        <>
          <StakeBar structure={s} />
          <dl className="deal-facts">
            <div>
              <dt>Open offer</dt>
              <dd>
                {s.openOffer.required
                  ? share(s.openOffer.sizePct)
                  : "Not triggered"}
              </dd>
              <span>
                {s.openOffer.required
                  ? `of all shares; up to ${crore(s.openOffer.maximumCost)}`
                  : "No promoter shares bought"}
              </span>
            </div>
            <div>
              <dt>Offer price</dt>
              <dd>
                {s.offerPricePerShare === null
                  ? crore(s.equityValue)
                  : `₹${num(s.offerPricePerShare)}`}
              </dd>
              <span>
                {s.offerPricePerShare === null
                  ? "for all shares"
                  : `per share; ${crore(s.equityValue)} for all shares`}
              </span>
            </div>
            <div>
              <dt>Still needed to delist</dt>
              <dd>
                {s.delisting.reached
                  ? "None"
                  : `${s.delisting.additionalPct.toFixed(1)} pts`}
              </dd>
              <span>
                {s.delisting.reached
                  ? `Buyer reaches ${s.delisting.thresholdPct}%`
                  : s.delisting.shareOfRemainingPublic === null
                    ? "More than the remaining public float"
                    : `${pct(s.delisting.shareOfRemainingPublic, 0)} of the remaining public float`}
              </span>
            </div>
          </dl>
          <div className="table-scroll">
            <table className="financial-table">
              <caption className="sr-only">
                Buyer stake and share purchase cost by open offer outcome
              </caption>
              <thead>
                <tr>
                  <th scope="col">Open offer outcome</th>
                  <th scope="col">Buyer stake</th>
                  <th scope="col">Cost of shares</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ["Nobody accepts", "minimum"],
                    [`${pct(terms.acceptance, 0)} accept`, "expected"],
                    ["Everybody accepts", "maximum"],
                  ] as const
                )
                  .filter(
                    ([, key]) =>
                      s.openOffer.required &&
                      (key !== "expected" ||
                        (terms.acceptance > 0 && terms.acceptance < 1)),
                  )
                  .map(([label, key]) => (
                    <tr key={key}>
                      <th scope="row">{label}</th>
                      <td>{share(s.stakePct[key])}</td>
                      <td>{crore(s.cost[key])}</td>
                    </tr>
                  ))}
                <tr className="total-row">
                  <th scope="row">Whole company</th>
                  <td>100.0%</td>
                  <td>{crore(s.cost.fullCompany)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <h3 className="deal-subhead">Points to check</h3>
          <ul className="deal-flags">
            {s.flags.map((f) => (
              <li key={f.code}>{f.message}</li>
            ))}
          </ul>
        </>
      )}
      <p className="fine-print">
        A simplified reading of the SEBI takeover and delisting thresholds, not
        legal advice. The buyout model assumes 100% ownership; returns with
        outside shareholders need a separate analysis. Deal terms are not saved
        in scenario links or the Excel export.
      </p>
    </section>
  );
}

function StakeBar({
  structure: s,
}: {
  structure: NonNullable<DiligencePack["structure"]>;
}) {
  const parts = [
    ["block", "Promoter shares bought", s.promoterBlockPct],
    ["offer", "Open offer shares", s.openOffer.tenderedPct],
    ["retained", "Kept by promoters", s.retainedPromoterPct],
    ["public", "Public", 100 - s.nonPublicPct],
  ] as const;
  const marks = [50, TAKEOVER_RULES.maxNonPublicPct, s.delisting.thresholdPct];
  return (
    <div className="stake-chart">
      <p>
        <strong>{share(s.stakePct.expected)}</strong> buyer stake
        {s.control ? ", a majority" : ", short of a majority"}
      </p>
      <div className="stake-track" aria-hidden="true">
        {parts.map(([key, , value]) => (
          <i
            key={key}
            className={`stake-${key}`}
            style={{ width: `${value}%` }}
          />
        ))}
        {marks.map((m) => (
          <b key={m} style={{ left: `${m}%` }}>
            <span>{m}%</span>
          </b>
        ))}
      </div>
      <ul className="stake-legend">
        {parts
          .filter(([, , value]) => value > 0)
          .map(([key, label, value]) => (
            <li key={key}>
              <i className={`stake-${key}`} aria-hidden="true" />
              {label} {share(value)}
            </li>
          ))}
      </ul>
      <p className="stake-note">
        Marks: 50% majority, {TAKEOVER_RULES.maxNonPublicPct}% ceiling for buyer
        and promoters while listed, {s.delisting.thresholdPct}% to delist.
      </p>
    </div>
  );
}

const factorValue = (key: string, value: number) =>
  key === "netDebtToEbitda"
    ? value < 0
      ? "Net cash"
      : multiple(value)
    : pct(value);
function ScreeningScore({ pack }: { pack: DiligencePack }) {
  const { fit } = pack;
  const bounds = new Map(LBO_FIT_FACTORS.map((f) => [f.key, f]));
  return (
    <section className="work-section" aria-label="Buyout fit score">
      <div className="work-section-heading">
        <h2>Buyout fit score</h2>
        <span>{pct(fit.coverage, 0)} of the score has data</span>
      </div>
      <div className="capacity-number">
        <strong>{fit.score === null ? "Unavailable" : num(fit.score)}</strong>
        {fit.score !== null && (
          <span>out of 100, from reported history only</span>
        )}
      </div>
      <div className="table-scroll">
        <table className="financial-table">
          <caption className="sr-only">
            Buyout fit score by factor, with reported value and thresholds
          </caption>
          <thead>
            <tr>
              <th scope="col">Factor</th>
              <th scope="col">Reported</th>
              <th scope="col">Scores 0 at</th>
              <th scope="col">Full score at</th>
              <th scope="col">Points</th>
            </tr>
          </thead>
          <tbody>
            {fit.components.map((c) => {
              const f = bounds.get(c.key)!;
              const threshold = (v: number) =>
                c.key === "netDebtToEbitda" ? multiple(v) : pct(v);
              return (
                <tr key={c.key}>
                  <th scope="row">
                    {c.key === "marginVolatility"
                      ? "Margin variation"
                      : c.key === "capexIntensity"
                        ? "Capex / revenue"
                        : c.key === "netDebtToEbitda"
                          ? "Net debt / EBITDA"
                          : c.label}
                  </th>
                  <td>
                    {c.value === null ? "No data" : factorValue(c.key, c.value)}
                  </td>
                  <td>{threshold(f.worst)}</td>
                  <td>{threshold(f.best)}</td>
                  <td>
                    {c.score === null
                      ? "Left out"
                      : `${num(c.score * c.weight, 1)} / ${c.weight}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="fine-print">
        The thresholds are judgment calls and have not been tested against real
        deals. The score ranks businesses, not prices, so read it beside IRR.
      </p>
    </section>
  );
}
