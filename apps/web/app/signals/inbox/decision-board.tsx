"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { compareSourcingSnapshots } from "../../../../../pipeline/sourcing/compare-snapshots";
import {
  exportSourcingShortlist,
  type SourcingShortlistDecision,
} from "../../../../../pipeline/sourcing/shortlist-export";
import { InboxBriefPanel } from "./brief-panel";
import styles from "./inbox.module.css";

type Comparison = ReturnType<typeof compareSourcingSnapshots>;
export type ActiveInboxComparison = Comparison & {
  status: "ok";
  mode: "synthetic";
  scopeId: string;
  prior: NonNullable<Comparison["prior"]>;
  current: NonNullable<Comparison["current"]>;
};
type Choice = "watch" | "review" | "pass";
type SavedDecision = SourcingShortlistDecision;
export type InboxDecisionItem = {
  dedupeKey: string;
  anchor: string;
  label: string;
  currentCandidate: boolean;
  exportable: boolean;
};
const STORAGE_BOUNDARY = "buyout-sourcing-inbox:v1:";
const CHOICES: readonly Choice[] = ["watch", "review", "pass"];
const unavailable =
  "Browser storage is unavailable. Decisions last until reload.";
const cannotVerify =
  "Saved decisions for this snapshot could not be verified. New decisions last until reload.";

function isChoice(value: unknown): value is Choice {
  return typeof value === "string" && CHOICES.includes(value as Choice);
}

function readChoices(
  raw: string | null,
  scopeId: string,
  snapshotId: string,
  allowed: ReadonlyMap<string, boolean>,
): SavedDecision[] | undefined {
  if (raw === null) return [];
  if (raw.length > 64_000) return undefined;
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data) || data.length > allowed.size) return undefined;
    const result: SavedDecision[] = [];
    const seen = new Set<string>();
    for (const record of data) {
      if (
        !record ||
        typeof record !== "object" ||
        Array.isArray(record) ||
        Object.keys(record).length !== 4 ||
        !Object.hasOwn(record, "dedupeKey") ||
        !Object.hasOwn(record, "scopeId") ||
        !Object.hasOwn(record, "snapshotId") ||
        !Object.hasOwn(record, "decision") ||
        typeof record.dedupeKey !== "string" ||
        !allowed.has(record.dedupeKey) ||
        seen.has(record.dedupeKey) ||
        record.scopeId !== scopeId ||
        record.snapshotId !== snapshotId ||
        !isChoice(record.decision) ||
        (record.decision === "watch" && !allowed.get(record.dedupeKey))
      )
        return undefined;
      seen.add(record.dedupeKey);
      result.push({
        dedupeKey: record.dedupeKey,
        scopeId,
        snapshotId,
        decision: record.decision,
      });
    }
    return result;
  } catch {
    return undefined;
  }
}

function download(text: string, format: "json" | "csv") {
  const url = URL.createObjectURL(
    new Blob([text], {
      type: format === "json" ? "application/json" : "text/csv;charset=utf-8",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `buyout-synthetic-shortlist.${format}`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

const DecisionContext = createContext<{
  ready: boolean;
  choices: ReadonlyMap<string, Choice>;
  setChoice: (id: string, choice: Choice | "") => void;
}>({
  ready: false,
  choices: new Map(),
  setChoice: () => {},
});

export function InboxDecisionField({ item }: { item: InboxDecisionItem }) {
  const { ready, choices, setChoice } = useContext(DecisionContext);
  return (
    <label className={styles.decision}>
      Decision
      <select
        aria-label={`Decision for ${item.label}`}
        value={choices.get(item.dedupeKey) ?? ""}
        disabled={!ready}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === "" || isChoice(next)) setChoice(item.dedupeKey, next);
        }}
      >
        <option value="">Undecided</option>
        {item.exportable && <option value="watch">Watch</option>}
        <option value="review">Review</option>
        <option value="pass">Pass</option>
      </select>
    </label>
  );
}

function DecisionList({
  title,
  id,
  empty,
  items,
}: {
  title: string;
  id: string;
  empty: string;
  items: InboxDecisionItem[];
}) {
  return (
    <section className={styles.decisionList} aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {!items.length ? (
        <p>{empty}</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.dedupeKey}>
              <a href={`#${item.anchor}`}>{item.label}</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function InboxDecisionBoard({
  comparison,
  items,
  children,
}: {
  comparison: ActiveInboxComparison;
  items: InboxDecisionItem[];
  children: ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [decisions, setDecisions] = useState<SavedDecision[]>([]);
  const [storageProblem, setStorageProblem] = useState("");
  const [notice, setNotice] = useState("");
  const scopeId = comparison.scopeId;
  const snapshotId = comparison.current.snapshotId;
  const storageKey =
    STORAGE_BOUNDARY +
    JSON.stringify([
      comparison.scopeId,
      comparison.prior.snapshotId,
      snapshotId,
    ]);
  const allowed = useMemo(
    () => new Map(items.map((i) => [i.dedupeKey, i.exportable])),
    [items],
  );
  const choices = useMemo(
    () => new Map(decisions.map((row) => [row.dedupeKey, row.decision])),
    [decisions],
  );

  useEffect(() => {
    try {
      const existing = readChoices(
        localStorage.getItem(storageKey),
        scopeId,
        snapshotId,
        allowed,
      );
      setDecisions(existing ?? []);
      setStorageProblem(existing ? "" : cannotVerify);
    } catch {
      setDecisions([]);
      setStorageProblem(unavailable);
    }
    setReady(true);
  }, [storageKey, scopeId, snapshotId, allowed]);

  function setChoice(id: string, choice: Choice | "") {
    if (!ready || !allowed.has(id) || (choice === "watch" && !allowed.get(id)))
      return;
    let previous = decisions;
    let problem = storageProblem;
    if (!problem) {
      try {
        const stored = readChoices(
          localStorage.getItem(storageKey),
          scopeId,
          snapshotId,
          allowed,
        );
        if (stored) previous = stored;
        else problem = cannotVerify;
      } catch {
        problem = unavailable;
      }
    }
    const next = previous.filter((row) => row.dedupeKey !== id);
    if (choice)
      next.push({ dedupeKey: id, scopeId, snapshotId, decision: choice });
    if (!problem) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        problem = unavailable;
      }
    }
    setDecisions(next);
    setStorageProblem(problem);
    setNotice(
      `${choice ? "Decision updated" : "Decision cleared"} for ${items.find((item) => item.dedupeKey === id)?.label ?? "this event"}.`,
    );
  }

  function exportSelected(format: "json" | "csv") {
    if (!ready) return;
    try {
      const result = exportSourcingShortlist(comparison, decisions, { format });
      if (result.status !== "ok" || result.rows === 0) {
        setNotice("No eligible watched events could be exported.");
        return;
      }
      download(result.text, format);
      setNotice(`Prepared ${result.rows} watched event(s) for download.`);
    } catch {
      setNotice("Could not prepare the shortlist download.");
    }
  }

  const watched = items.filter(
    (item) => choices.get(item.dedupeKey) === "watch",
  );
  const forReview = items.filter(
    (item) => choices.get(item.dedupeKey) === "review",
  );
  const hasExport = ready && watched.some((item) => item.exportable);
  const passed = items.filter((item) => choices.get(item.dedupeKey) === "pass");

  return (
    <DecisionContext.Provider value={{ ready, choices, setChoice }}>
      <section className={styles.board} aria-labelledby="inbox-decisions">
        <h2 id="inbox-decisions">My decisions</h2>
        <p>
          Watch a current ranked event to shortlist it. Watch an earlier ranked
          event that was not observed again to track it separately. Mark
          unresolved events for review. Decisions do not change the model
          ranking or settle evidence conflicts.
        </p>
        <p className={styles.muted}>
          Decisions are stored in this browser for this comparison only. They
          are not sent to a server or included in Saved research backups.
        </p>
        <noscript>
          <p>Enable JavaScript to save decisions or download a shortlist.</p>
        </noscript>
        <div className={styles.decisionGrid}>
          <DecisionList
            title="My shortlist"
            id="inbox-shortlist"
            empty="No current opportunities on your shortlist yet."
            items={watched.filter((item) => item.currentCandidate)}
          />
          <DecisionList
            title="My watchlist"
            id="inbox-watchlist"
            empty="No follow-up events on your watchlist yet."
            items={watched.filter((item) => !item.currentCandidate)}
          />
          <DecisionList
            title="My review list"
            id="inbox-review-selection"
            empty="You haven’t marked any event for review."
            items={forReview}
          />
        </div>
        {passed.length > 0 && (
          <DecisionList
            title="Passed events"
            id="inbox-passed"
            empty="No events passed."
            items={passed}
          />
        )}
        <div className={styles.downloads}>
          <button
            className="button tonal"
            type="button"
            disabled={!hasExport}
            onClick={() => exportSelected("json")}
          >
            Download shortlist (JSON)
          </button>
          <button
            className="button tonal"
            type="button"
            disabled={!hasExport}
            onClick={() => exportSelected("csv")}
          >
            Download shortlist (CSV)
          </button>
        </div>
        <p className={styles.muted}>
          Export includes eligible watched events and explicitly watched events
          not observed again, clearly marked as historical. Conflicts and
          limited-view rows stay out.
        </p>
        <p role="status" className={styles.notice}>
          {[storageProblem, notice].filter(Boolean).join(" ")}
        </p>
        <InboxBriefPanel
          comparison={comparison}
          decisions={decisions}
          eligibleItems={watched.filter(
            (item) => item.currentCandidate && item.exportable,
          )}
          ready={ready}
        />
      </section>
      {children}
    </DecisionContext.Provider>
  );
}
