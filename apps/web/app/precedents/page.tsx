import Link from "next/link";
import data from "../../data/precedents.json";
import { precedentSummary, type Precedent } from "../../lib/precedents";
import { crore, multiple } from "../../lib/format";
export const metadata = { title: "Precedent control deals" };

const deals = (data as Precedent[])
  .slice()
  .sort((a, b) => b.announced.localeCompare(a.announced));

export default function Precedents() {
  const s = precedentSummary(deals);
  return (
    <article className="page methodology">
      <header className="page-heading">
        <div>
          <div className="breadcrumb">Market evidence</div>
          <h1>Precedent control deals</h1>
        </div>
        <Link className="button tonal" href="/">
          Back to Radar
        </Link>
      </header>
      <p className="method-intro">
        {s.deals} control transactions in Indian listed industrial and
        auto-component companies, each recorded as its primary source states it.
        Values a source does not state are left blank, never estimated.{" "}
        {s.medianEvEbitda !== null
          ? `${s.disclosed} disclose EV / EBITDA; their median, ${multiple(s.medianEvEbitda)}, is shown as a reference on Radar.`
          : "None of these sources states an EV / EBITDA: open-offer documents give the price per share, not a valuation multiple, so no benchmark multiple is shown."}
      </p>
      <div className="table-scroll">
        <table className="company-table precedent-table">
          <caption className="sr-only">
            Precedent control transactions. Amounts in INR crore.
          </caption>
          <thead>
            <tr>
              <th scope="col">Target</th>
              <th scope="col">Acquirer</th>
              <th scope="col">Announced</th>
              <th scope="col">Stake bought</th>
              <th scope="col">Price / share</th>
              <th scope="col">Equity value</th>
              <th scope="col">EV / EBITDA</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {deals.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.target}</strong>
                  <span className="fine-print"> · {d.sector}</span>
                </td>
                <td>{d.acquirer}</td>
                <td>{d.announced}</td>
                <td>
                  {d.stakeAcquiredPct === null
                    ? "—"
                    : `${d.stakeAcquiredPct.toFixed(1)}%`}
                </td>
                <td>
                  {d.pricePerShare === null
                    ? "—"
                    : `₹${d.pricePerShare.toLocaleString("en-IN")}`}
                </td>
                <td>{d.equityValue === null ? "—" : crore(d.equityValue)}</td>
                <td>{d.evEbitda === null ? "—" : multiple(d.evEbitda)}</td>
                <td>
                  <a href={d.sourceUrl} title={d.note} rel="noreferrer">
                    {d.sourceTitle}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
