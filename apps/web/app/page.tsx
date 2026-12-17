import Link from "next/link";
import { FeaturedDossier } from "../components/featured-dossier";
import { Radar } from "../components/radar";
import { getScreeningUniverse } from "../lib/repository";

export const dynamic = "force-dynamic";

export default async function Page() {
  const universe = await getScreeningUniverse();
  if (universe.available)
    return (
      <Radar companies={universe.companies} featured={<FeaturedDossier />} />
    );

  return (
    <div className="page radar-page">
      <header className="page-heading">
        <div>
          <h1>Opportunity radar</h1>
          <p>
            Indian mid-cap buyout research, from reported facts to modeled
            scenarios.
          </p>
        </div>
      </header>
      <FeaturedDossier />
      <section
        className="screening-unavailable"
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
          <Link className="text-button" href="/watchlist">
            Open saved research
          </Link>
        </div>
      </section>
    </div>
  );
}
