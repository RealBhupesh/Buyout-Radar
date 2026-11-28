import { screenFunnel, type Company } from "@buyout/engine";
import type { RealEval } from "../../../pipeline/eval/real/evaluate";
import type { Coverage } from "./coverage";
import { analyze, DEFAULT_BUY_BOX } from "./research";
import { DEFAULT_FUNNEL, funnelCriteria, funnelRow } from "./funnel";

const pct = (v: number | null) =>
  v === null ? "n/a" : `${Math.round(v * 100)}%`;

/** The numbers a reviewer sees first, each read from data the app already publishes. */
export function tourFacts(
  companies: Company[],
  coverage: Coverage,
  evaluation: RealEval,
) {
  const funnel = screenFunnel(
    companies.map((c) => funnelRow(analyze(c))),
    funnelCriteria(DEFAULT_BUY_BOX, DEFAULT_FUNNEL),
  );
  return {
    data: {
      companies: companies.length,
      held: coverage.held.length,
      /** Reported inputs with a page citation; derived EBITDA and the exchange price excluded. */
      figures: companies.reduce(
        (s, c) =>
          s +
          c.sources.filter(
            (r) =>
              r.kind === "filing" &&
              r.field !== "ebitda" &&
              r.field !== "marketCap",
          ).length,
        0,
      ),
    },
    funnel: {
      screened: funnel.rows.length,
      shortlisted: funnel.counts.shortlist,
    },
    accuracy:
      evaluation.realWorldAccuracy === null
        ? "Not yet measured: the hand-labelled answer key is not complete."
        : `Precision ${pct(evaluation.accepted.precision)}, recall ${pct(evaluation.accepted.recall)} on ${evaluation.reports} held-out annual reports (${evaluation.labels} hand-labelled items).`,
  };
}
