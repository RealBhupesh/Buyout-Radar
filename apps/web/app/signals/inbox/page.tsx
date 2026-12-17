import type { Metadata } from "next";
import type { SourcingReport, SourcingTrigger } from "@buyout/engine";
import catalog from "../../../../../packages/engine/fixtures/sourcing-demo.json";
import fixture from "../../../../../packages/engine/fixtures/sourcing-inbox-demo.json";
import { compareSourcingSnapshots } from "../../../../../pipeline/sourcing/compare-snapshots";
import { prepareSourcingInbox } from "../../../../../pipeline/sourcing/inbox";
import {
  InboxDecisionBoard,
  InboxDecisionField,
  type ActiveInboxComparison,
  type InboxDecisionItem,
} from "./decision-board";
import styles from "./inbox.module.css";

export const metadata: Metadata = {
  title: "Analyst sourcing inbox",
  description:
    "Compare two fictional point-in-time sourcing snapshots and inspect the evidence before making a decision.",
};

type Comparison = ReturnType<typeof compareSourcingSnapshots>;
type CompareRow = Comparison["rows"][number];
type Witness = SourcingTrigger["evidence"][number];
type Side = Comparison["prior"];
type Review = SourcingReport["review"][number];
type Excerpts = ReadonlyMap<string, string>;

const knownCompanies: Record<string, { name: string; sector: string }> =
  catalog.companies;
const utc = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const statusLabels: Record<CompareRow["status"], string> = {
  new: "New",
  changed: "Changed",
  unchanged: "Unchanged",
  "not-reobserved": "Not observed again",
  "not-visible-in-slice": "Not visible in this snapshot",
  review: "Needs review",
};
const reasonLabels: Partial<Record<CompareRow["reason"], string>> = {
  "aged-out": "The earlier event is outside the later lookback window.",
  "not-found-in-current-window":
    "The later packet did not contain a matching event.",
  "prior-coverage-limited": "The earlier packet view is limited.",
  "current-coverage-limited": "The later packet view is limited.",
  "current-review": "The later snapshot held this event for source review.",
  "cross-snapshot-evidence-alias":
    "The same exhibit was assigned to different event IDs.",
  "cross-snapshot-evidence-conflict":
    "The same exhibit was assigned contradictory event details.",
};
const changeLabels: Record<CompareRow["materialChanges"][number], string> = {
  "event-date": "Event date changed",
  "event-kind": "Event type changed",
  confidence: "Source confidence changed",
  "evidence-anchor": "Exhibit or locator changed",
  "evidence-metadata": "Exhibit information changed",
  "evidence-count": "Number of exhibits changed",
  "review-status": "Source review status changed",
};
const statusDescription: Record<CompareRow["status"], string> = {
  new: "This event appears for the first time in the two comparable snapshots.",
  changed:
    "Some of the evidence or event details differ between the two snapshots.",
  unchanged: "The observed evidence is unchanged, even if its priority moved.",
  "not-reobserved":
    "No matching event was observed in the later snapshot. That does not mean the event ended, was withdrawn or never happened.",
  "not-visible-in-slice":
    "One snapshot is limited. Absence from its results is not evidence that the event was not observed.",
  review:
    "The evidence needs a human check. This event is held outside the current shortlist.",
};

function words(value: string) {
  return value.replace(/[-_]+/g, " ");
}

function nameFor(id: string) {
  return (
    knownCompanies[id]?.name ??
    words(id.replace(/^sim-/, "")).replace(/\b\p{L}/gu, (c) => c.toUpperCase())
  );
}

function Time({ value }: { value: string }) {
  return <time dateTime={value}>{utc.format(new Date(value))} UTC</time>;
}

function Day({ value }: { value: string }) {
  const iso = value.slice(0, 10);
  return <time dateTime={iso}>{iso}</time>;
}

function Snapshot({ label, side }: { label: string; side: NonNullable<Side> }) {
  const coverage =
    side.coverage === "complete"
      ? "All eligible events in this packet"
      : `${side.coverage[0].toUpperCase() + side.coverage.slice(1)} packet view`;
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {side.asOf ? <Time value={side.asOf} /> : "Unavailable"}
        <p>
          {side.lookbackDays}-day lookback · {coverage}
        </p>
      </dd>
    </div>
  );
}

function sourceKey(source: { sourceId: string; sha256: string }) {
  return `${source.sourceId}:${source.sha256}`;
}

function Exhibit({
  source,
  excerpts,
}: {
  source: Witness;
  excerpts: Excerpts;
}) {
  const text = excerpts.get(sourceKey(source));
  return (
    <div className={styles.exhibit}>
      <strong>{source.title}</strong>
      <p>
        {source.locator} · {source.kind === "primary" ? "Primary" : "Secondary"}{" "}
        fictional exhibit
      </p>
      {text && <blockquote className={styles.muted}>{text}</blockquote>}
      <dl className={styles.evidenceList}>
        <div>
          <dt>Published</dt>
          <dd>
            <Time value={source.publishedOn} />
          </dd>
        </div>
        <div>
          <dt>Available to analyst</dt>
          <dd>
            <Time value={source.availableOn} />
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

function EvidenceSide({
  label,
  observed,
  review,
  excerpts,
  holding,
}: {
  label: string;
  observed: CompareRow["before"];
  review: Review | null;
  excerpts: Excerpts;
  holding: boolean;
}) {
  return (
    <section className={styles.evidenceSide} aria-label={label}>
      <h4>{label}</h4>
      {!observed && !review && <p>No matching event in this snapshot view.</p>}
      {observed && (
        <>
          <p>
            {words(observed.trigger.kind)} · Event date{" "}
            <Day value={observed.trigger.eventOn} />
          </p>
          <p>
            {words(observed.trigger.confidence)}
            {!holding &&
              ` · Rank ${observed.rank} · Triage score ${observed.trigger.score}`}
          </p>
          {observed.trigger.evidence.map((source) => (
            <Exhibit
              key={sourceKey(source)}
              source={source}
              excerpts={excerpts}
            />
          ))}
        </>
      )}
      {review?.observations.map((witness, index) => (
        <div key={`${sourceKey(witness.evidence)}:${index}`}>
          <p>
            {words(witness.kind)} · Event date <Day value={witness.eventOn} />
          </p>
          <Exhibit
            source={{
              ...witness.evidence,
              publishedOn: witness.publishedOn,
              availableOn: witness.availableOn,
            }}
            excerpts={excerpts}
          />
        </div>
      ))}
    </section>
  );
}

function Card({
  row,
  item,
  earlier,
  later,
}: {
  row: CompareRow;
  item: InboxDecisionItem;
  earlier: Excerpts;
  later: Excerpts;
}) {
  const holding = row.status === "review";
  return (
    <article
      id={item.anchor}
      tabIndex={-1}
      className={styles.card}
      aria-labelledby={`${item.anchor}-title`}
    >
      <div className={styles.cardHead}>
        <div>
          <span
            className={`${styles.status}${holding ? ` ${styles.statusReview}` : ""}`}
          >
            {statusLabels[row.status]}
          </span>
          <h3 id={`${item.anchor}-title`}>{item.label}</h3>
          <p className={styles.muted}>{words(row.eventId)}</p>
        </div>
        <InboxDecisionField item={item} />
      </div>
      <p>{statusDescription[row.status]}</p>
      {reasonLabels[row.reason] && (
        <p className={styles.muted}>{reasonLabels[row.reason]}</p>
      )}
      {row.materialChanges.length > 0 && (
        <ul className={styles.bullets} aria-label="Evidence changes">
          {row.materialChanges.map((change) => (
            <li key={change}>{changeLabels[change]}</li>
          ))}
        </ul>
      )}
      {!holding && row.priorityDrift && (
        <p className={styles.muted}>
          Triage priority changed: score {row.priorityDrift.scoreBefore} to{" "}
          {row.priorityDrift.scoreAfter}; rank {row.priorityDrift.rankBefore} to{" "}
          {row.priorityDrift.rankAfter}. A priority change alone is not new
          evidence.
        </p>
      )}
      <details className={styles.evidence}>
        <summary aria-label={`Compare source evidence for ${item.label}`}>
          Compare source evidence
        </summary>
        {row.evidenceDelta?.limited && (
          <p className={styles.muted}>
            The comparison is limited to retained exhibits.
          </p>
        )}
        <div className={styles.evidenceGrid}>
          <EvidenceSide
            label="Earlier evidence"
            observed={row.before}
            review={row.beforeReview}
            excerpts={earlier}
            holding={holding}
          />
          <EvidenceSide
            label="Later evidence"
            observed={row.after}
            review={row.afterReview}
            excerpts={later}
            holding={holding}
          />
        </div>
      </details>
    </article>
  );
}

function isActiveComparison(
  comparison: Comparison | null,
): comparison is ActiveInboxComparison {
  return (
    comparison?.status === "ok" &&
    comparison.mode === "synthetic" &&
    comparison.scopeId !== null &&
    comparison.prior !== null &&
    comparison.current !== null
  );
}

function View({
  comparison,
  earlier,
  later,
}: {
  comparison: Comparison | null;
  earlier: Excerpts;
  later: Excerpts;
}) {
  if (!isActiveComparison(comparison)) {
    return (
      <section
        className="screening-unavailable"
        aria-label="Comparison unavailable"
      >
        <h2>Cannot compare these snapshots</h2>
        <p>
          No events have been classified or ranked here. Open the individual
          sourcing snapshot to inspect its evidence instead.
        </p>
        {comparison?.issue && (
          <p className={styles.muted}>Reason: {words(comparison.issue)}.</p>
        )}
      </section>
    );
  }
  const nameCounts = new Map<string, number>();
  for (const row of comparison.rows) {
    const company = nameFor(row.companyId);
    nameCounts.set(company, (nameCounts.get(company) ?? 0) + 1);
  }
  const items: InboxDecisionItem[] = comparison.rows.map((row, index) => {
    const company = nameFor(row.companyId);
    const currentCandidate =
      row.after !== null &&
      ["new", "changed", "unchanged"].includes(row.status);
    return {
      dedupeKey: row.id,
      anchor: `inbox-event-${index}`,
      label:
        (nameCounts.get(company) ?? 0) > 1
          ? `${company} (${words(row.eventId)})`
          : company,
      currentCandidate,
      exportable:
        currentCandidate ||
        (row.status === "not-reobserved" && row.before !== null),
    };
  });
  return (
    <>
      <a href="#inbox-events" className={styles.back}>
        Jump to event changes
      </a>
      <dl className={styles.snapshots} aria-label="Compared snapshots">
        <Snapshot label="Earlier cutoff" side={comparison.prior} />
        <Snapshot label="Later cutoff" side={comparison.current} />
      </dl>
      {items.length > 0 ? (
        <InboxDecisionBoard comparison={comparison} items={items}>
          <section aria-labelledby="inbox-events">
            <h2 id="inbox-events" tabIndex={-1}>
              Event changes and evidence
            </h2>
            <ol className={styles.events} role="list">
              {comparison.rows.map((row, index) => (
                <li key={row.id}>
                  <Card
                    item={items[index]}
                    row={row}
                    earlier={earlier}
                    later={later}
                  />
                </li>
              ))}
            </ol>
          </section>
        </InboxDecisionBoard>
      ) : (
        <section aria-labelledby="inbox-events">
          <h2 id="inbox-events" tabIndex={-1}>
            Event changes and evidence
          </h2>
          <p>No events to compare in these snapshots.</p>
        </section>
      )}
      <p className={styles.muted}>{comparison.boundary}</p>
    </>
  );
}

export default function AnalystInboxPage() {
  const { comparison } = prepareSourcingInbox(fixture);
  // Only matching, hash-verified witnesses from the fixed fictional fixture are shown.
  // Neither packet nor source excerpt is persisted in local choices or the export.
  const earlier: Excerpts = new Map(
    fixture.prior.packet.sources.map((source) => [
      sourceKey(source),
      source.excerpt,
    ]),
  );
  const later: Excerpts = new Map(
    fixture.current.packet.sources.map((source) => [
      sourceKey(source),
      source.excerpt,
    ]),
  );
  return (
    <div className={`page editorial-page ${styles.page}`}>
      <header className={`${styles.header} editorial-page-heading`}>
        <a href="/signals" className={styles.back}>
          Back to sourcing signals
        </a>
        <p className={`${styles.eyebrow} editorial-kicker`}>
          Research workspace / Opportunity sourcing
        </p>
        <h1>Analyst sourcing inbox</h1>
        <p className="editorial-lede">
          Compare two snapshots, inspect the evidence and decide what to follow.
        </p>
      </header>
      <div className="data-notice">
        <span className="notice-mark">Fictional simulation</span>
        <p>
          These two fixed examples contain invented companies and exhibits. The
          inbox does not monitor live deals, scan the market or recommend an
          investment.
        </p>
      </div>
      <View comparison={comparison} earlier={earlier} later={later} />
    </div>
  );
}
