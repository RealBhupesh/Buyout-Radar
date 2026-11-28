import Link from "next/link";
import { dataMode, UNIVERSE_COMPANIES } from "../../lib/repository";
import { COVERAGE } from "../../lib/coverage";
import { tourFacts } from "../../lib/tour";
import {
  SHANTHI_MODEL_PATH,
  DEFAULT_PREMIUM,
  shanthiScenario,
  shanthiVerdict,
} from "../../lib/shanthi-underwriting";
import evaluation from "../../../../pipeline/eval/real-latest.json";
import type { RealEval } from "../../../../pipeline/eval/real/evaluate";
import { Glyph } from "../../components/icons";
export const dynamic = "force-dynamic";
export const metadata = { title: "Start here" };

export default async function Tour() {
  // The tour always describes the published real universe, whatever this deployment serves.
  const mode = dataMode();
  const facts = tourFacts(UNIVERSE_COMPANIES, COVERAGE, evaluation as RealEval);
  const proofs = [
    {
      title: "Real companies, every figure sourced",
      fact: `${facts.data.companies} listed Indian companies · ${facts.data.figures.toLocaleString("en-IN")} reported figures, each cited to its annual-report page`,
      detail: `Built from issuer PDFs. Every reported value must appear on the page it cites, totals must reconcile and exceptional items must tie to profit before them; EBITDA is derived. ${facts.data.held} held back with reasons.`,
      href: "/",
      cta: "Open Radar",
    },
    {
      title: "A sourcing funnel, not a ranking",
      fact: `${facts.funnel.screened} screened → ${facts.funnel.shortlisted} shortlisted`,
      detail:
        "Each company leaves at the first test it fails: data, size, quality, existing debt, price for a 20% IRR, or no control seller.",
      href: "/#funnel-title",
      cta: "See the funnel",
    },
    {
      title: "AI extraction you can audit",
      fact: facts.accuracy,
      detail:
        "Two models extract one-off items from annual-report notes; every amount must match its quoted sentence on the cited page. Accuracy is scored against a hand-labelled key on held-out reports.",
      href: "/methodology#evaluation",
      cta: "Read the method",
    },
    {
      title: "An investment judgment",
      fact: shanthiVerdict(shanthiScenario("base", DEFAULT_PREMIUM)),
      detail:
        "Shanthi Gears, underwritten from five years of filings with a live, editable model and a formula-driven Excel export.",
      href: SHANTHI_MODEL_PATH,
      cta: "Open the underwriting",
    },
  ];
  return (
    <article className="page tour">
      <header className="page-heading">
        <div>
          <div className="breadcrumb">Start here</div>
          <h1>Buyout Radar in four proofs</h1>
        </div>
      </header>
      {mode !== "universe" && (
        <p className="demo-banner" role="note">
          This deployment serves the {mode} dataset on Radar. The numbers below
          describe the published real universe.
        </p>
      )}
      <p className="method-intro">
        A buyout sourcing workspace for Indian listed mid-caps. Each number
        below is read from the data the app publishes.
      </p>
      <ol className="tour-proofs">
        {proofs.map((p, i) => (
          <li key={p.title} className="method-card">
            <span className="tour-step">{i + 1}</span>
            <h2>{p.title}</h2>
            <p className="tour-fact">
              <strong>{p.fact}</strong>
            </p>
            <p>{p.detail}</p>
            <Link href={p.href}>
              {p.cta} <Glyph name="arrow" size={13} />
            </Link>
          </li>
        ))}
      </ol>
    </article>
  );
}
