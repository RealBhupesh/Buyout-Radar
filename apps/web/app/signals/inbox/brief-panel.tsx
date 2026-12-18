"use client";

import { useRef, useState } from "react";
import { SourceLineage } from "../../../components/source-lineage";
import {
  assessEvidenceLineage,
  type ArtifactLineage,
  type EvidenceLineageAssessment,
} from "../../../../../pipeline/sourcing/evidence-lineage";
import {
  buildOfflineDealBrief,
  sha256DealBriefInput,
} from "../../../../../pipeline/sourcing/deal-brief";
import {
  exportSourcingShortlist,
  type SourcingShortlistDecision,
} from "../../../../../pipeline/sourcing/shortlist-export";
import type {
  ActiveInboxComparison,
  InboxDecisionItem,
} from "./decision-board";
import styles from "./brief.module.css";

type Result = Awaited<ReturnType<typeof buildOfflineDealBrief>>;
type Draft = Extract<Result, { status: "ready" }>["brief"];
type EvidenceReference = Draft["references"][number];
type Request = {
  comparison: ActiveInboxComparison;
  decisions: SourcingShortlistDecision[];
  dedupeKey: string;
};
type Work = {
  request: Request;
  result: Result | "working" | "failed";
  fixtureDigest?: string;
};

const mimeType = "text/markdown;charset=utf-8";
const filename = "buyout-synthetic-deal-brief.md";
const headingId = "inbox-deal-brief";
const guidanceId = "inbox-deal-brief-guidance";

function words(value: string) {
  return value.replaceAll("-", " ").replaceAll("_", " ");
}

function distinctChange(field: string) {
  const text = words(field).replace(/([a-z])([A-Z])/g, "$1 $2");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Time({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {value.replace("T", " ").replace(/(?:\.000)?Z$/, " UTC")}
    </time>
  );
}

function SourceReferences({
  title,
  references,
}: {
  title: string;
  references: readonly EvidenceReference[];
}) {
  return (
    <>
      <h5>{title}</h5>
      <ul className={styles.references}>
        {references.map((ref) => (
          <li key={JSON.stringify([ref.sourceId, ref.sha256, ref.locator])}>
            <strong>{ref.locator}</strong>
            <p>
              {ref.sourceId} ·{" "}
              {ref.kind === "primary" ? "Primary" : "Secondary"} fictional
              exhibit
            </p>
            <dl className={styles.facts}>
              <div>
                <dt>Published</dt>
                <dd>
                  <Time value={ref.publishedOn} />
                </dd>
              </div>
              <div>
                <dt>Available to analyst</dt>
                <dd>
                  <Time value={ref.availableOn} />
                </dd>
              </div>
              <div>
                <dt>Excerpt SHA-256</dt>
                <dd>
                  <code>{ref.sha256}</code>
                </dd>
              </div>
            </dl>
          </li>
        ))}
      </ul>
    </>
  );
}

function DraftPreview({
  brief,
  label,
  lineage,
}: {
  brief: Draft;
  label: string;
  lineage: EvidenceLineageAssessment | null;
}) {
  return (
    <section
      className={styles.preview}
      aria-labelledby="inbox-deal-brief-preview"
    >
      <h4 id="inbox-deal-brief-preview">Draft preview: {label}</h4>
      <p className={styles.muted}>{brief.boundary}</p>
      {lineage && <SourceLineage lineage={lineage} />}
      <dl className={styles.facts}>
        <div>
          <dt>Comparison</dt>
          <dd>
            {words(brief.comparison.status)} · {words(brief.comparison.reason)}
          </dd>
        </div>
        <div>
          <dt>Reported event</dt>
          <dd>
            {words(brief.observation.kind)} ·{" "}
            <Time value={brief.observation.eventOn} />
          </dd>
        </div>
        <div>
          <dt>First available for this observation</dt>
          <dd>
            <Time value={brief.observation.firstAvailableOn} />
          </dd>
        </div>
        <div>
          <dt>Triage only</dt>
          <dd>
            Rank {brief.triage.rank} · Score {brief.triage.score}
          </dd>
        </div>
      </dl>
      <SourceReferences
        title="Pinned current evidence"
        references={brief.references}
      />
      <h5>What changed between snapshots</h5>
      {brief.differences.length ? (
        <ul className={styles.bullets}>
          {brief.differences.map(({ field, before, after }) => (
            <li key={field}>
              <strong>{distinctChange(field)}</strong>:{" "}
              {before ?? "not present"} → {after ?? "not present"}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {brief.comparison.status === "new"
            ? "First seen in these snapshots; no earlier matching event to compare."
            : "No material difference recorded between these observed records."}
        </p>
      )}
      {brief.priorityDrift && (
        <p>
          Triage changed: rank {brief.priorityDrift.rankBefore} to{" "}
          {brief.priorityDrift.rankAfter}, score{" "}
          {brief.priorityDrift.scoreBefore} to {brief.priorityDrift.scoreAfter}.
          A rank or score change is not new evidence.
        </p>
      )}
      <h5>Questions for analyst review</h5>
      <ul className={styles.bullets}>
        {brief.openQuestions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
      <details className={styles.pins}>
        <summary>Snapshot cutoffs and input fingerprints</summary>
        <dl className={styles.facts}>
          <div>
            <dt>Scope</dt>
            <dd>
              <code>{brief.scopeId}</code>
            </dd>
          </div>
          <div>
            <dt>Earlier cutoff</dt>
            <dd>
              <Time value={brief.prior.asOf} /> · {brief.prior.coverage} packet
              view
            </dd>
          </div>
          <div>
            <dt>Earlier snapshot ID</dt>
            <dd>
              <code>{brief.prior.snapshotId}</code>
            </dd>
          </div>
          <div>
            <dt>Later cutoff</dt>
            <dd>
              <Time value={brief.current.asOf} /> · {brief.current.coverage}{" "}
              packet view
            </dd>
          </div>
          <div>
            <dt>Later snapshot ID</dt>
            <dd>
              <code>{brief.current.snapshotId}</code>
            </dd>
          </div>
          <div>
            <dt>Shortlist JSON SHA-256</dt>
            <dd>
              <code>{brief.shortlistSha256}</code>
            </dd>
          </div>
        </dl>
      </details>
    </section>
  );
}

function explainHold(reason: string) {
  switch (reason) {
    case "historical-only":
      return " This event has only historical evidence in these snapshots.";
    case "insufficient-current-evidence":
      return " Some current evidence references were not retained.";
    default:
      return " Review the selected event and its evidence first.";
  }
}

export function InboxBriefPanel({
  comparison,
  decisions,
  eligibleItems,
  ready,
}: {
  comparison: ActiveInboxComparison;
  decisions: SourcingShortlistDecision[];
  eligibleItems: InboxDecisionItem[];
  ready: boolean;
}) {
  const [dedupeKey, setDedupeKey] = useState("");
  const [work, setWork] = useState<Work | null>(null);
  const [downloadFailure, setDownloadFailure] = useState(false);
  const sequence = useRef(0);
  const selected = ready
    ? eligibleItems.find((item) => item.dedupeKey === dedupeKey)
    : undefined;
  const selectedReferences = selected
    ? comparison.rows.find((row) => row.id === selected.dedupeKey)?.after
        ?.trigger.evidence
    : undefined;
  const result =
    selected &&
    work &&
    work.request.dedupeKey === selected.dedupeKey &&
    work.request.comparison === comparison &&
    work.request.decisions === decisions
      ? work.result
      : null;
  const working = result === "working";
  const draft =
    result && typeof result !== "string" && result.status === "ready"
      ? result
      : null;

  let lineage: EvidenceLineageAssessment | null = null;
  if (draft && work?.fixtureDigest) {
    const expected: ArtifactLineage = {
      schemaVersion: 1,
      subject: "artifact",
      origin: "synthetic-fixture",
      scopeId: comparison.scopeId,
      artifactSha256: work.fixtureDigest,
      availableOn: null,
    };
    lineage = assessEvidenceLineage(
      {
        schemaVersion: 1,
        subject: "artifact",
        origin: "synthetic-fixture",
        scopeId: draft.brief.scopeId,
        artifactSha256: draft.brief.shortlistSha256,
        availableOn: null,
      },
      { purpose: "offline-review", asOf: comparison.current.asOf, expected },
    );
  }

  async function preview() {
    if (!selected || working) return;
    const serial = ++sequence.current;
    const request = { comparison, decisions, dedupeKey: selected.dedupeKey };
    setDownloadFailure(false);
    setWork({ request, result: "working" });
    try {
      const shortlist = exportSourcingShortlist(comparison, decisions, {
        format: "json",
      });
      if (shortlist.status !== "ok" || !shortlist.rows) {
        if (sequence.current === serial) setWork({ request, result: "failed" });
        return;
      }
      const fixtureDigest = await sha256DealBriefInput(shortlist.text);
      const response = await buildOfflineDealBrief({
        shortlistJson: shortlist.text,
        expectedShortlistSha256: fixtureDigest,
        scopeId: comparison.scopeId,
        currentSnapshotId: comparison.current.snapshotId,
        dedupeKey: selected.dedupeKey,
      });
      if (sequence.current === serial)
        setWork({ request, result: response, fixtureDigest });
    } catch {
      if (sequence.current === serial) setWork({ request, result: "failed" });
    }
  }

  function download() {
    if (!draft) return;
    setDownloadFailure(false);
    try {
      const url = URL.createObjectURL(
        new Blob([draft.markdown], { type: mimeType }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      try {
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      }
    } catch {
      setDownloadFailure(true);
    }
  }

  let status = "";
  if (result === "working") status = "Preparing a local draft.";
  else if (
    result === "failed" ||
    (result && typeof result !== "string" && result.status === "invalid")
  )
    status =
      "Could not prepare a brief from this shortlist. No file is available.";
  else if (
    result &&
    typeof result !== "string" &&
    result.status === "review-required"
  )
    status =
      "Brief held for review. No file is available." +
      explainHold(result.reason);
  else if (draft)
    status = downloadFailure
      ? "The browser could not start the download."
      : "Draft preview ready. Nothing was sent.";

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <h3 id={headingId}>Draft deal research brief</h3>
      <p id={guidanceId} className={styles.muted}>
        Fictional research for analyst review only. Select a current watched
        event, inspect its saved references, then preview a draft. A watch
        choice does not verify a deal. Historical and held events stay out.
      </p>
      <p className={styles.muted}>
        Preview and download happen in this browser. Neither is sent to a server
        or added to saved research.
      </p>
      {ready && !eligibleItems.length && (
        <p>Change a current event’s decision to Watch to start.</p>
      )}
      <noscript>
        <p>Enable JavaScript to preview or download a draft brief.</p>
      </noscript>
      <div className={styles.controls}>
        <label>
          Watched event for brief
          <select
            aria-describedby={guidanceId}
            disabled={!ready || !eligibleItems.length}
            value={selected?.dedupeKey ?? ""}
            onChange={(event) => {
              sequence.current++;
              setWork(null);
              setDownloadFailure(false);
              setDedupeKey(event.currentTarget.value);
            }}
          >
            <option value="">Choose a watched event</option>
            {eligibleItems.map((item) => (
              <option key={item.dedupeKey} value={item.dedupeKey}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selectedReferences?.length && !draft ? (
        <section
          className={styles.preview}
          aria-labelledby="inbox-selected-brief-ref"
        >
          <h4 id="inbox-selected-brief-ref">
            Selected evidence: {selected?.label}
          </h4>
          <SourceReferences
            title="Current source references"
            references={selectedReferences}
          />
        </section>
      ) : null}
      <div className={styles.actions}>
        <button
          className="button tonal"
          type="button"
          disabled={!selected || !selectedReferences?.length}
          aria-disabled={working || undefined}
          onClick={preview}
        >
          Preview research brief
        </button>
      </div>
      <p role="status" aria-atomic="true" className={styles.status}>
        {status}
      </p>
      {draft && selected && (
        <DraftPreview
          brief={draft.brief}
          label={selected.label}
          lineage={lineage}
        />
      )}
      <div className={styles.actions}>
        <button
          className="button tonal"
          type="button"
          disabled={!draft}
          onClick={download}
        >
          Download draft brief (Markdown)
        </button>
      </div>
    </section>
  );
}
