import type { Metadata } from "next";
import type { summarizeSourceCoverage } from "../../../../../pipeline/sourcing/source-coverage";
import { buildFictionalSourceCoverage, sourceLabels } from "./fixture";
import styles from "./coverage.module.css";

export const metadata: Metadata = {
  title: "Approved-source coverage",
  description:
    "Inspect freshness and visibility for a fixed fictional source list without live collection.",
};

type Report = ReturnType<typeof summarizeSourceCoverage>;
type Row = Report["rows"][number];

const statusLabels: Record<Row["status"], string> = {
  fresh: "Within freshness target",
  stale: "Older than freshness target",
  late: "Available after freshness target",
  held: "Held for review",
  "not-eligible": "Not eligible",
  missing: "No observation by cutoff",
  "not-visible-in-slice": "Not visible in this sample",
};

const reasons: Readonly<Partial<Record<NonNullable<Row["reason"]>, string>>> = {
  "within-freshness-horizon":
    "A supplied, eligible observation meets the age and first-availability target.",
  "publication-outside-freshness-horizon":
    "The publication is older than the target at the cutoff. Seeing the same evidence again does not refresh its publication time.",
  "available-after-freshness-horizon":
    "This observation first became available after the target interval measured from publication. That does not show when the issuer was expected to publish.",
  "publication-time-unknown":
    "The supplied evidence does not establish an exact publication time.",
  "invalid-source-observation":
    "A supplied observation could not be validated.",
  "source-identity-mismatch":
    "The observation does not match the source identity in the fixture policy.",
  "observation-policy-mismatch":
    "The observation is not pinned to the expected version of the fixture policy.",
  "conflicting-observations":
    "The supplied observations conflict, so none was selected for freshness.",
  "observation-held":
    "The latest supplied observation is held. An earlier eligible observation cannot clear this review.",
  "observation-not-eligible":
    "The supplied observation does not qualify for freshness checking.",
  "no-observation-by-cutoff":
    "No matching observation is available by the cutoff in this supplied view.",
  "incomplete-input-visibility":
    "The supplied view is incomplete, so absence cannot be interpreted as missing.",
  "unknown-source":
    "The requested identifier is not in the fictional policy registry.",
  "approval-not-granted":
    "The fixed fictional policy does not permit this source.",
  "approval-not-current":
    "The fictional source approval is outside its effective dates at the cutoff.",
  "robots-not-allowed": "The fixed fictional rules do not permit this source.",
  "robots-not-current":
    "The fictional rules are outside their effective dates at the cutoff.",
};

const nextSteps: Record<Row["status"], string> = {
  fresh:
    "Use the dated reference for research review. A fresh observation does not verify a transaction.",
  stale:
    "Look for newer, independently supported evidence before treating the source as current.",
  late: "Confirm whether the availability delay matters for the date of the research decision.",
  held: "Review the supplied record and reason before including it in research.",
  "not-eligible":
    "Check the defined source policy or eligibility reason before using this observation.",
  missing:
    "Check whether an eligible observation belongs in the supplied file for this cutoff.",
  "not-visible-in-slice":
    "Ask for the intended source window before deciding whether a record is missing.",
};

const visibilityLabels: Record<NonNullable<Report["visibility"]>, string> = {
  complete: "Complete supplied list",
  partial: "Partial supplied list",
  bounded: "Bounded supplied list",
  unknown: "Visibility not established",
};

function Instant({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {value.replace("T", " ").replace(/(?:\.000)?Z$/, " UTC")}
    </time>
  );
}

function SourceCard({ row, sampleId }: { row: Row; sampleId: string }) {
  const label = sourceLabels[row.sourceId] ?? row.sourceId;
  const titleId = `${sampleId}-${row.sourceId}-title`;
  const evidence = row.latest;
  return (
    <article className={styles.card} aria-labelledby={titleId}>
      <h3 id={titleId}>{label}</h3>
      <p
        className={
          row.status === "fresh"
            ? styles.status
            : `${styles.status} ${styles.attention}`
        }
      >
        {statusLabels[row.status]}
      </p>
      <p>
        {(row.reason && reasons[row.reason]) ||
          "The supplied evidence did not clear the fixed coverage checks."}
      </p>
      <dl className={styles.facts}>
        <div>
          <dt>Expected freshness limit</dt>
          <dd>{row.freshnessHours} hours after publication</dd>
        </div>
        <div>
          <dt>Publication time</dt>
          <dd>
            {evidence?.publishedOn ? (
              <Instant value={evidence.publishedOn} />
            ) : evidence ? (
              "No exact publication time"
            ) : (
              "No matching evidence shown"
            )}
          </dd>
        </div>
        {evidence && (
          <>
            <div>
              <dt>
                {evidence.eligibility === "eligible"
                  ? "First available to analyst"
                  : "First recorded in supplied sample"}
              </dt>
              <dd>
                <Instant value={evidence.availableOn} />
              </dd>
            </div>
            <div>
              <dt>Last observed in supplied sample</dt>
              <dd>
                <Instant value={evidence.lastObservedOn} />
              </dd>
            </div>
          </>
        )}
      </dl>
      {row.ignoredAfterCutoff > 0 && (
        <p className={styles.muted}>
          {row.ignoredAfterCutoff === 1
            ? "1 later observation excluded"
            : `${row.ignoredAfterCutoff} later observations excluded`}{" "}
          from this cutoff.
        </p>
      )}
      <p className={styles.next}>
        <strong>Analyst next step:</strong> {nextSteps[row.status]}
      </p>
      <details className={styles.details}>
        <summary aria-label={`Provenance for ${label}`}>Provenance</summary>
        <dl className={styles.facts}>
          <div>
            <dt>Fixture source ID</dt>
            <dd>
              <code>{row.sourceId}</code>
            </dd>
          </div>
          <div>
            <dt>Fictional policy SHA-256</dt>
            <dd>
              {row.policySha256 ? (
                <code>{row.policySha256}</code>
              ) : (
                "No approved policy pin for this result"
              )}
            </dd>
          </div>
          <div>
            <dt>Illustrative evidence SHA-256</dt>
            <dd>
              {evidence?.evidenceSha256 ? (
                <code>{evidence.evidenceSha256}</code>
              ) : (
                "No retained evidence fingerprint"
              )}
            </dd>
          </div>
        </dl>
      </details>
    </article>
  );
}

function Sample({
  report,
  heading,
  id,
  description,
}: {
  report: Report;
  heading: string;
  id: string;
  description: string;
}) {
  const sources = (count: number) =>
    `${count} ${count === 1 ? "source" : "sources"}`;
  return (
    <section className={styles.sample} aria-labelledby={id}>
      <h2 id={id} tabIndex={-1}>
        {heading}
      </h2>
      <p>{description}</p>
      {report.status === "invalid" ? (
        <p>
          Could not validate the supplied sample. No source results are shown.
        </p>
      ) : (
        <>
          <div className={styles.overview}>
            <dl className={styles.facts}>
              <div>
                <dt>Visibility</dt>
                <dd>
                  {report.visibility
                    ? visibilityLabels[report.visibility]
                    : "Not established"}
                </dd>
              </div>
              <div>
                <dt>As-of cutoff</dt>
                <dd>
                  {report.asOf ? (
                    <Instant value={report.asOf} />
                  ) : (
                    "Not established"
                  )}
                </dd>
              </div>
              <div>
                <dt>Requested in this sample</dt>
                <dd>{sources(report.counts.requested)}</dd>
              </div>
              <div>
                <dt>Approved by fictional policy at cutoff</dt>
                <dd>{sources(report.counts.expected)}</dd>
              </div>
              <div>
                <dt>Within freshness target</dt>
                <dd>{sources(report.counts.fresh)}</dd>
              </div>
            </dl>
            {report.status === "review-required" && (
              <p>
                Review the exceptions below. Approval in this example is not
                permission to request a real site.
              </p>
            )}
          </div>
          {report.rows.length > 0 ? (
            <ul className={styles.cards} role="list">
              {report.rows.map((row) => (
                <li key={row.sourceId}>
                  <SourceCard row={row} sampleId={id} />
                </li>
              ))}
            </ul>
          ) : (
            <p>No expected source results in this sample.</p>
          )}
          <p className={styles.muted}>{report.boundary}</p>
        </>
      )}
    </section>
  );
}

export default function SourceCoveragePage() {
  const { complete, partial } = buildFictionalSourceCoverage();
  return (
    <div className={`page editorial-page ${styles.page}`}>
      <header className={`${styles.header} editorial-page-heading`}>
        <a href="/signals" className={styles.link}>
          Back to sourcing signals
        </a>
        <p className={`${styles.eyebrow} editorial-kicker`}>
          Research workspace / Source coverage
        </p>
        <h1>Approved-source coverage</h1>
        <p className={`${styles.muted} editorial-lede`}>
          Fictional offline checks. Compare a declared source list with its
          supplied observations at a fixed cutoff.
        </p>
      </header>
      <p className={styles.boundary}>
        This example checks only the named fictional sources below. No live
        collection, publisher checks, or claim of market coverage. Missing
        evidence does not show that an event did not happen or was withdrawn.
      </p>
      <p className={styles.muted}>
        The freshness limit is a research threshold, not a publisher schedule.
        “Last observed” refers to the supplied sample, not a request to a
        website.
      </p>
      <nav className={styles.jumps} aria-label="Coverage samples">
        <a className={styles.link} href="#coverage-complete">
          Complete supplied sample
        </a>
        <a className={styles.link} href="#coverage-partial">
          Partial supplied sample
        </a>
      </nav>
      <Sample
        report={complete}
        heading="Complete supplied sample"
        id="coverage-complete"
        description="All rows in this fixed sample are visible. This does not say the issuers published nothing else."
      />
      <Sample
        report={partial}
        heading="Partial supplied sample"
        id="coverage-partial"
        description="A separate, limited view of Elm Valve. An absent observation here is not counted as missing."
      />
    </div>
  );
}
