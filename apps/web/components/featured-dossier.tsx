import Link from "next/link";
import { crore } from "../lib/format";
import { PILOT_COMPANIES, pilotFacts } from "../lib/pilot";
import { Glyph } from "./icons";

export function FeaturedDossier() {
  const company = PILOT_COMPANIES.find(
    (candidate) => candidate.id === "pilot-shanthi-gears",
  )!;
  const latest = pilotFacts(company).at(-1)!;
  return (
    <section
      className="featured-dossier"
      aria-labelledby="featured-dossier-heading"
    >
      <div>
        <p className="featured-dossier-kicker">
          Featured filing dossier · NSE: {company.ticker}
        </p>
        <h2 id="featured-dossier-heading">{company.name}</h2>
        <p>{company.question}</p>
        <div className="featured-dossier-actions">
          <Link className="button primary" href={"/pilot/" + company.id}>
            Open Shanthi Gears dossier <Glyph name="arrow" size={15} />
          </Link>
          <Link className="text-button" href="/pilot">
            Browse filing pilot <Glyph name="arrow" size={15} />
          </Link>
        </div>
      </div>
      <dl className="featured-dossier-evidence">
        <div>
          <dt>FY{latest.year} reported revenue</dt>
          <dd>{crore(latest.revenue)}</dd>
        </div>
        <div>
          <dt>FY{latest.year} reported profit after tax</dt>
          <dd>{crore(latest.pat)}</dd>
        </div>
        <div className="featured-dossier-boundary">
          <dt>Evidence</dt>
          <dd>
            Official standalone filings. Deal terms are illustrative;
            independent model review is pending.
          </dd>
        </div>
      </dl>
    </section>
  );
}
