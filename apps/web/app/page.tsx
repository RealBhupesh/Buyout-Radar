import { IntentLink } from "../components/intent-link";
import { FeaturedDossier } from "../components/featured-dossier";
import { Radar } from "../components/radar";
import { getScreeningUniverse } from "../lib/repository";
import { researchRow } from "../lib/research";

export const dynamic = "force-dynamic";

export default async function Page() {
  const universe = await getScreeningUniverse();
  if (universe.available)
    return (
      <Radar
        research={universe.companies.map(researchRow)}
        featured={<FeaturedDossier />}
        editorial
      />
    );

  return (
    <div className="page radar-page editorial-page editorial-radar">
      <header className="page-heading editorial-page-heading">
        <div>
          <p className="editorial-kicker">Research desk / Screening</p>
          <h1>Opportunity radar</h1>
          <p className="editorial-lede">
            Indian mid-cap buyout research, from reported facts to modeled
            scenarios.
          </p>
        </div>
      </header>
      <section
        className="screening-unavailable editorial-outage"
        aria-labelledby="screening-unavailable-heading"
      >
        <div>
          <h2 id="screening-unavailable-heading">Screening data unavailable</h2>
          <p>
            No screening results are shown while the research database is
            unavailable. The filing pilot and your saved pilot research remain
            available.
          </p>
        </div>
        <div className="featured-dossier-actions">
          <form action="/" method="get">
            <button className="button tonal" type="submit">
              Retry screening
            </button>
          </form>
          <IntentLink className="text-button" href="/watchlist">
            Open saved research
          </IntentLink>
        </div>
      </section>
      <FeaturedDossier />
    </div>
  );
}
