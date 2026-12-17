import type { Metadata } from "next";
import { rankSourcingSignals, type SourcingTrigger } from "@buyout/engine";
import catalog from "../../../../packages/engine/fixtures/sourcing-demo.json";

export const metadata: Metadata = {
  title: "Sourcing signals",
  description:
    "Point-in-time fictional acquisition sourcing, with traceable events and a separate evidence review queue.",
};

const names: Record<string, { name: string; sector: string }> =
  catalog.companies;
const excerpts: Record<string, string> = catalog.sourceExcerpts;
const kindLabels: Record<string, string> = {
  "strategic-review": "Strategic review",
  divestiture: "Potential divestiture",
  "ownership-change": "Ownership change",
  refinancing: "Refinancing",
  "management-transition": "Management transition",
};
const nextCheck: Record<string, string> = {
  "strategic-review":
    "Confirm which businesses are in scope and whether a sale process was actually announced.",
  divestiture:
    "Look for primary confirmation and a defined sale perimeter before treating this as actionable.",
  "ownership-change":
    "Check voting rights and ownership before and after the reported change.",
  refinancing:
    "Confirm the debt maturity and any change in control or covenant pressure.",
  "management-transition":
    "Verify the succession timetable. A leadership change alone does not establish a sale process.",
};
const utc = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
function DateTime({ value }: { value: string }) {
  return <time dateTime={value}>{utc.format(new Date(value))} UTC</time>;
}

function Exhibit({ source }: { source: SourcingTrigger["evidence"][number] }) {
  return (
    <div className="sourcing-exhibit">
      <h4>{source.title}</h4>
      <p>
        {source.locator} ·{" "}
        {source.kind === "primary"
          ? "Primary fictional exhibit"
          : "Secondary fictional exhibit"}
      </p>
      {excerpts[source.sourceId] && (
        <blockquote>{excerpts[source.sourceId]}</blockquote>
      )}
      <dl>
        <div>
          <dt>Published</dt>
          <dd>
            <DateTime value={source.publishedOn} />
          </dd>
        </div>
        <div>
          <dt>Available to triage</dt>
          <dd>
            <DateTime value={source.availableOn} />
          </dd>
        </div>
        <div>
          <dt>Excerpt SHA-256</dt>
          <dd>
            <code>{source.sha256}</code>
          </dd>
        </div>
      </dl>
    </div>
  );
}

export default function SourcingPage() {
  const snapshot = rankSourcingSignals(catalog.asOf, catalog.signals, {
    mode: "synthetic",
    lookbackDays: catalog.lookbackDays,
    limit: 10,
  });
  const ready = snapshot.status === "ok";

  return (
    <div className="page sourcing-page editorial-page editorial-sourcing">
      <header className="page-heading editorial-page-heading">
        <div>
          <p className="editorial-kicker">Research desk / Sourcing</p>
          <h1>Sourcing signals</h1>
          <p className="editorial-lede">
            Review reported events, see why they surfaced, and inspect the
            evidence before deciding what to follow.
          </p>
        </div>
        <span className="sourcing-snapshot">Offline snapshot</span>
      </header>

      <div className="data-notice">
        <span className="notice-mark">Fictional simulation</span>
        <p>
          Companies and source exhibits are invented. This is a review queue,
          not a live deal feed or investment recommendation.
        </p>
      </div>

      {ready && (
        <nav className="sourcing-jumps" aria-label="Sourcing sections">
          <a href="#sourcing-shortlist">Jump to triage</a>
          <a href="#sourcing-review">Jump to review</a>
        </nav>
      )}

      <nav
        className="editorial-sourcing-tools"
        aria-label="Sourcing research tools"
      >
        <span className="editorial-kicker">Continue research</span>
        <a href="/signals/inbox">Compare snapshots in the inbox</a>
        <a href="/signals/evidence-lab">Open the offline evidence lab</a>
        <a href="/signals/source-coverage">Check offline source coverage</a>
      </nav>

      <dl className="sourcing-metrics" aria-label="Snapshot summary">
        <div>
          <dt>Available as of</dt>
          <dd>
            <DateTime value={catalog.asOf} />
          </dd>
        </div>
        <div>
          <dt>Event lookback</dt>
          <dd>{catalog.lookbackDays} days</dd>
        </div>
        <div>
          <dt>Companies to triage</dt>
          <dd>{ready ? snapshot.candidates.length : "Unavailable"}</dd>
        </div>
        <div>
          <dt>Conflicts to review</dt>
          <dd>{ready ? snapshot.counts.reviews : "Unavailable"}</dd>
        </div>
      </dl>
      {!ready ? (
        <section
          className="screening-unavailable"
          aria-label="Source data unavailable"
        >
          <h2>Could not make a snapshot</h2>
          <p>
            No companies are ranked because the fixture query did not pass
            validation.
          </p>
        </section>
      ) : (
        <>
          <div className="editorial-sourcing-ledger">
            <section aria-labelledby="sourcing-shortlist">
              <div className="work-section-heading">
                <div>
                  <h2 id="sourcing-shortlist" tabIndex={-1}>
                    Triage queue
                  </h2>
                  <p className="section-explainer">
                    One ranked row per company. Repeated source observations do
                    not make a trigger fresher.
                  </p>
                </div>
              </div>
              {snapshot.candidates.length === 0 && (
                <p>No candidates qualify at this cutoff.</p>
              )}
              <ol className="sourcing-candidates">
                {snapshot.candidates.map((candidate, index) => {
                  const issuer = names[candidate.companyId];
                  const main = candidate.trigger;
                  return (
                    <li key={candidate.companyId}>
                      <article
                        aria-labelledby={"sourcing-" + candidate.companyId}
                      >
                        <div className="sourcing-card-title">
                          <span
                            className="sourcing-rank"
                            aria-label={"Rank " + (index + 1)}
                          >
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <div>
                            <p className="sourcing-issuer-sector">
                              {issuer?.sector ?? "Fictional company"}
                            </p>
                            <h3 id={"sourcing-" + candidate.companyId}>
                              {issuer?.name ?? candidate.companyId}
                            </h3>
                            <p>{kindLabels[main.kind] ?? main.kind}</p>
                          </div>
                          <p className="sourcing-score">
                            <strong>{candidate.score}</strong>
                            <span>Triage score</span>
                          </p>
                        </div>
                        <div className="sourcing-tag-row">
                          <span className="sourcing-tag">
                            {candidate.confidence === "primary-source"
                              ? "Primary exhibit"
                              : "Secondary exhibit only"}
                          </span>
                          <span>
                            First available{" "}
                            <DateTime value={main.firstAvailableOn} />
                          </span>
                        </div>
                        <h4>Why now</h4>
                        <ul className="sourcing-why">
                          {candidate.whyNow.map((reason, n) => (
                            <li key={String(n) + reason}>{reason}</li>
                          ))}
                        </ul>
                        {nextCheck[main.kind] && (
                          <p className="sourcing-next-check">
                            <strong>Next check:</strong> {nextCheck[main.kind]}
                          </p>
                        )}
                        <details className="sourcing-evidence">
                          <summary
                            aria-label={`Inspect source evidence for ${issuer?.name ?? candidate.companyId}`}
                          >
                            Inspect source evidence
                          </summary>
                          {candidate.triggers.map((trigger) => (
                            <div
                              key={trigger.dedupeKey}
                              className="sourcing-event"
                            >
                              <p>
                                <strong>
                                  {kindLabels[trigger.kind] ?? trigger.kind}
                                </strong>{" "}
                                · Event date{" "}
                                <DateTime value={trigger.eventOn} />
                              </p>
                              <p className="fine-print">
                                Score: {trigger.components.trigger} trigger +{" "}
                                {trigger.components.recency} recency +{" "}
                                {trigger.components.evidence} evidence
                              </p>
                              {trigger.evidence.map((source) => (
                                <Exhibit
                                  key={source.sourceId + source.sha256}
                                  source={source}
                                />
                              ))}
                            </div>
                          ))}
                        </details>
                      </article>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section
              className="sourcing-review"
              aria-labelledby="sourcing-review"
            >
              <h2 id="sourcing-review" tabIndex={-1}>
                Needs human review
              </h2>
              <p>
                Conflicting versions of the same event stay outside the ranking.
              </p>
              {!snapshot.review.length && (
                <p>No conflicting events at this cutoff.</p>
              )}
              {snapshot.review.map((item) => (
                <article key={item.dedupeKey}>
                  <h3>{names[item.companyId]?.name ?? item.companyId}</h3>
                  <p>
                    {item.eventKinds
                      .map((kind) => kindLabels[kind] ?? kind)
                      .join(" / ")}
                  </p>
                  <p>
                    Compare the underlying exhibits before shortlisting this
                    event.
                  </p>
                  <details className="sourcing-evidence">
                    <summary
                      aria-label={`Compare conflicting exhibits for ${names[item.companyId]?.name ?? item.companyId}`}
                    >
                      Compare conflicting exhibits
                    </summary>
                    {item.observations.map(
                      ({ eventOn, kind, evidence, ...times }, index) => (
                        <div
                          className="sourcing-event"
                          key={evidence.sourceId + index}
                        >
                          <p>
                            {kindLabels[kind] ?? kind} · Event date{" "}
                            <DateTime value={eventOn} />
                          </p>
                          <Exhibit source={{ ...evidence, ...times }} />
                        </div>
                      ),
                    )}
                  </details>
                </article>
              ))}
            </section>
          </div>
          <p className="fine-print sourcing-boundary">{snapshot.boundary}</p>
        </>
      )}
    </div>
  );
}
