"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  DEFAULT_BUY_BOX,
  inBuyBox,
  screen,
  type BuyBox,
  type ScreeningRow,
} from "../lib/research";
import { isStringArray, useStored } from "../lib/storage";
import { pct } from "../lib/format";
import { Glyph } from "./icons";
import { BuyBoxEditor } from "./buy-box";
import { OpportunityMap } from "./opportunity-map";
import { CompanyTable } from "./company-table";
import {
  KEYS,
  isBuyBox,
  isWorkflows,
  emptyWorkflow,
  actionMatches,
  type Workflow,
  STAGES,
} from "../lib/workflow";
import { SavedScreens } from "./saved-screens";
import { ResearchBackupTools } from "./research-backup";
import { downloadText, researchCsv } from "../lib/research-export";
import { researchWorkload, screenPilotResearch } from "../lib/analyst";
import { PILOT_COMPANIES } from "../lib/pilot";
import { PilotShortlist } from "./pilot-shortlist";

const readinessOptions = [
  ["complete", "Funded base cases"],
  ["unfunded", "Funding shortfall"],
  ["incomplete", "Incomplete evidence"],
] as const;

function focusSearch(input: HTMLInputElement | null) {
  if (!input || input.disabled) return;
  input.focus({ preventScroll: true });
  input.select();
  input.scrollIntoView({ block: "start", behavior: "instant" });
}

function describeUniverse(research: ScreeningRow[]) {
  const counts = { complete: 0, unfunded: 0, incomplete: 0 };
  const sectors = new Set<string>();
  const ids = new Set(PILOT_COMPANIES.map((c) => c.id));
  const rates: number[] = [];
  let demoCount = 0;
  for (const { company, status, irr } of research) {
    counts[status]++;
    ids.add(company.id);
    sectors.add(company.sector);
    if (company.dataKind === "demo") demoCount++;
    if (irr !== null) rates.push(irr);
  }
  rates.sort((a, b) => a - b);
  const middle = Math.floor(rates.length / 2);
  const median = !rates.length
    ? null
    : rates.length % 2
      ? rates[middle]
      : (rates[middle - 1] + rates[middle]) / 2;
  return { counts, ids, sectors: [...sectors], demoCount, median };
}

export function Radar({
  research,
  savedOnly = false,
  featured,
  screeningUnavailable = false,
  editorial = false,
}: {
  research: ScreeningRow[];
  savedOnly?: boolean;
  featured?: ReactNode;
  screeningUnavailable?: boolean;
  editorial?: boolean;
}) {
  const box = useStored("buyout:buybox:v1", DEFAULT_BUY_BOX, isBuyBox),
    saved = useStored<string[]>("buyout:saved:v1", [], isStringArray);
  const workflows = useStored<Workflow[]>(KEYS.workflows, [], isWorkflows);
  const [stage, setStage] = useState("All stages"),
    [dueFilter, setDueFilter] = useState("all"),
    [selected, setSelected] = useState<string[]>([]),
    [feedback, setFeedback] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const screenTitle = useRef<HTMLHeadingElement>(null);
  const router = useRouter();
  const { counts, ids, sectors, demoCount, median } = useMemo(
    () => describeUniverse(research),
    [research],
  );
  const watchIds = savedOnly ? saved.value : undefined;
  const rows = useMemo(() => {
    const screened = screen(research, box.value, watchIds);
    if (!watchIds || (stage === "All stages" && dueFilter === "all"))
      return screened;
    const byId = new Map(workflows.value.map((w) => [w.companyId, w]));
    return screened.filter((r) => {
      const w = byId.get(r.company.id) ?? emptyWorkflow(r.company.id);
      return (
        (stage === "All stages" || w.stage === stage) &&
        actionMatches(w, dueFilter)
      );
    });
  }, [research, box.value, watchIds, workflows.value, stage, dueFilter]);
  const pilotRows = savedOnly
    ? screenPilotResearch(
        PILOT_COMPANIES,
        saved.value,
        screeningUnavailable
          ? { ...box.value, readiness: undefined }
          : box.value,
        workflows.value,
        stage,
        dueFilter,
      )
    : [];
  const workload = useMemo(
    () =>
      savedOnly &&
      researchWorkload(
        saved.value.filter((id) => ids.has(id)),
        workflows.value,
      ),
    [savedOnly, saved.value, workflows.value, ids],
  );
  const singleMatch =
    box.value.search.trim() && rows.length + pilotRows.length === 1
      ? rows[0]
        ? `/company/${encodeURIComponent(rows[0].company.id)}`
        : `/pilot/${encodeURIComponent(pilotRows[0].id)}`
      : null;
  const qualified = research.filter((r) => inBuyBox(r, box.value)).length;
  const demo = demoCount > 0;
  const mixed = demo && demoCount !== research.length;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === "k" &&
        !e.altKey &&
        !document.querySelector('[role="dialog"]')
      ) {
        e.preventDefault();
        focusSearch(searchRef.current);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const set = (next: Partial<BuyBox>) => {
    setFeedback("");
    box.setValue({ ...box.value, ...next });
  };
  const filterByReadiness = (readiness: BuyBox["readiness"]) =>
    set({
      readiness,
      onlyQualified:
        readiness && readiness !== "complete" ? false : box.value.onlyQualified,
    });
  const toggleComparison = (id: string) => {
    setSelected((current) =>
      current.includes(id)
        ? current.filter((x) => x !== id)
        : current.length < 4
          ? [...current, id]
          : current,
    );
  };
  return (
    <div
      className={`page radar-page${editorial ? " editorial-page editorial-radar" : ""}`}
    >
      <header
        className={`page-heading${editorial ? " editorial-page-heading" : ""}`}
      >
        <div>
          {editorial && (
            <p className="editorial-kicker">Research desk / Screening</p>
          )}
          <h1>{savedOnly ? "Saved research" : "Opportunity radar"}</h1>
          <p className={editorial ? "editorial-lede" : undefined}>
            {savedOnly
              ? "Your shortlist, diligence stages and next decisions."
              : editorial
                ? "Screen Indian mid-caps for cash quality, acquisition pricing and five-year buyout scenarios."
                : "Cash quality, acquisition pricing and five-year sponsor returns."}
          </p>
          {editorial && (
            <nav className="editorial-page-jumps" aria-label="Radar sections">
              <a href="#screen-title">
                View ranked companies <Glyph name="arrow" size={15} />
              </a>
              <button
                type="button"
                disabled={!box.ready}
                onClick={() => focusSearch(searchRef.current)}
              >
                <Glyph name="search" size={15} /> Find a company
              </button>
              <Link href="/signals" prefetch={false}>
                Open sourcing signals
              </Link>
            </nav>
          )}
        </div>
        {editorial ? (
          featured
        ) : (
          <BuyBoxEditor value={box.value} onChange={box.setValue} />
        )}
      </header>
      {!editorial && featured}
      {screeningUnavailable && (
        <div className="data-notice" role="status">
          <span className="notice-mark">Showing saved pilot profiles only</span>
          <p>
            The screening database is unavailable. Your other saved IDs, notes
            and workflows are still in this browser and included in backups.
            {box.value.readiness &&
              " Model status filtering is paused until screening returns."}
          </p>
        </div>
      )}
      <div className="data-notice">
        <span className="notice-mark">
          {savedOnly
            ? "Private research"
            : mixed
              ? "Mixed evidence"
              : demo
                ? "Sample universe"
                : "Published filings"}
        </span>
        <p>
          {savedOnly
            ? "Each available record retains its evidence and review status."
            : mixed
              ? `${demoCount} fictional companies alongside filing records. Check each record’s source and review status.`
              : demo
                ? `${demoCount} fictional companies. Illustrative financials; modeled returns.`
                : `${research.length} filing records. Open a financial figure to inspect its evidence where available.`}
        </p>
        <a href="/methodology">
          How to read this <Glyph name="arrow" size={13} />
        </a>
      </div>
      {(box.error || saved.error) && (
        <p role="status" className="error-text">
          {box.error || saved.error}
        </p>
      )}
      {workload ? (
        <section className="summary-grid" aria-label="Research workload">
          <div>
            <span>
              {screeningUnavailable
                ? "Saved filing profiles"
                : "Saved research"}
            </span>
            <strong>
              {workload.saved}
              <small>companies</small>
            </strong>
            <p>
              {workload.stages.Inbox} Inbox · {workload.stages.Passed} Passed ·{" "}
              {workload.stages.Archived} Archived
            </p>
          </div>
          <div>
            <span>Active review</span>
            <strong>
              {workload.reviewing}
              <small>companies</small>
            </strong>
            <p>
              {workload.stages.Reviewing} Reviewing ·{" "}
              {workload.stages.Diligence} Diligence
            </p>
          </div>
          <div>
            <span>Overdue next actions</span>
            <strong>
              {workload.overdue}
              <small>actions</small>
            </strong>
            <p>Due before today in your local calendar</p>
          </div>
          <div>
            <span>Today & upcoming</span>
            <strong>
              {workload.upcoming}
              <small>actions</small>
            </strong>
            <p>Dated next actions for saved companies</p>
          </div>
        </section>
      ) : (
        <section className="summary-grid" aria-label="Universe summary">
          <div>
            <span>Research universe</span>
            <strong>
              {research.length}
              <small>companies</small>
            </strong>
            <p>
              {sectors.length} {sectors.length === 1 ? "sector" : "sectors"} in
              this universe
            </p>
          </div>
          <div>
            <span>In your Buy Box</span>
            <strong>
              {qualified}
              <small>companies</small>
            </strong>
            <p>
              {pct(box.value.minIrr, 0)} IRR hurdle · ≤{box.value.maxPledge}%
              pledge
            </p>
          </div>
          <div>
            <span>Median model IRR</span>
            <strong>
              {pct(median)}
              <small>at base case</small>
            </strong>
            <p>No multiple expansion assumed</p>
          </div>
          <div>
            <span>Funded base cases</span>
            <strong>
              {counts.complete}
              <small>complete models</small>
            </strong>
            <p>
              {counts.incomplete} data issues · {counts.unfunded} funding gaps
            </p>
          </div>
        </section>
      )}
      {!savedOnly && (
        <div className="radar-overview">
          <OpportunityMap
            rows={rows}
            hurdle={box.value.minIrr}
            enabled={box.ready}
          />
          <section
            className="readiness-panel"
            aria-labelledby="readiness-title"
          >
            <div className="panel-title">
              <h2 id="readiness-title">Model readiness</h2>
              <span>{research.length} companies</span>
            </div>
            <p className="readiness-context">
              Full universe · Base assumptions
            </p>
            <div className="readiness-list">
              {readinessOptions.map(([status, label]) => (
                <button
                  key={status}
                  type="button"
                  disabled={!box.ready || !counts[status]}
                  aria-pressed={box.value.readiness === status}
                  onClick={() => {
                    filterByReadiness(
                      box.value.readiness === status ? undefined : status,
                    );
                    screenTitle.current?.focus();
                  }}
                >
                  <span>{label}</span>
                  <strong>{counts[status]}</strong>
                  <Glyph name="arrow" size={14} />
                  <span className="readiness-bar" aria-hidden="true">
                    <span
                      style={{
                        width: `${(100 * counts[status]) / Math.max(1, research.length)}%`,
                      }}
                    />
                  </span>
                </button>
              ))}
            </div>
            <BuyBoxEditor value={box.value} onChange={box.setValue} />
          </section>
        </div>
      )}
      <section className="screen-section" aria-labelledby="screen-title">
        <div className="section-toolbar">
          <div>
            <h2 ref={screenTitle} id="screen-title" tabIndex={-1}>
              {savedOnly ? "Saved companies" : "Ranked companies"}
            </h2>
            <p aria-live="polite" aria-atomic="true">
              {workload
                ? screeningUnavailable
                  ? `${workload.saved} saved pilot profiles available`
                  : `${rows.length + pilotRows.length} of ${workload.saved} saved in this browser`
                : `${rows.length} ${rows.length === 1 ? "company" : "companies"} in this view`}
            </p>
          </div>
          <label className="qualified-toggle">
            <input
              type="checkbox"
              checked={box.value.onlyQualified}
              disabled={!box.ready}
              onChange={(e) =>
                set({
                  onlyQualified: e.target.checked,
                  readiness: e.target.checked ? undefined : box.value.readiness,
                })
              }
            />
            In my Buy Box only
          </label>
        </div>
        <div className="filters">
          <label className="search-field">
            <Glyph name="search" size={18} />
            <input
              ref={searchRef}
              aria-label="Search companies"
              placeholder="Search a company or ticker"
              maxLength={500}
              aria-keyshortcuts="Control+K Meta+K"
              aria-describedby="search-help"
              disabled={!box.ready}
              value={box.value.search}
              onChange={(e) => set({ search: e.target.value })}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && singleMatch) router.push(singleMatch);
                if (e.key === "Escape") set({ search: "" });
              }}
            />
            <kbd aria-hidden="true">
              {singleMatch ? "Enter ↵" : "Ctrl / ⌘ K"}
            </kbd>
            <span className="sr-only" id="search-help">
              Press Enter to open a single match. Escape clears the search.
            </span>
          </label>
          <label>
            <span className="sr-only">Sector</span>
            <select
              aria-label="Sector"
              disabled={!box.ready}
              value={box.value.sector}
              onChange={(e) => set({ sector: e.target.value })}
            >
              <option>All sectors</option>
              {[
                ...new Set([
                  ...sectors,
                  ...(savedOnly ? PILOT_COMPANIES.map((c) => c.sector) : []),
                  ...(box.value.sector !== "All sectors"
                    ? [box.value.sector]
                    : []),
                ]),
              ].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {!screeningUnavailable && (
            <label>
              <span className="sr-only">Model readiness</span>
              <select
                aria-label="Model readiness"
                disabled={!box.ready}
                value={box.value.readiness ?? ""}
                onChange={(e) =>
                  filterByReadiness(
                    (e.target.value || undefined) as BuyBox["readiness"],
                  )
                }
              >
                <option value="">All statuses</option>
                {readinessOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <span className="sr-only">Sort companies</span>
            <select
              aria-label="Sort companies"
              disabled={!box.ready}
              value={box.value.sort}
              onChange={(e) => set({ sort: e.target.value as BuyBox["sort"] })}
            >
              <option value="irr">Sort: model IRR</option>
              <option value="conversion">Sort: cash conversion</option>
              <option value="marketCap">Sort: market cap</option>
            </select>
          </label>
          {(box.value.search ||
            box.value.sector !== "All sectors" ||
            box.value.onlyQualified ||
            box.value.readiness ||
            stage !== "All stages" ||
            dueFilter !== "all") && (
            <button
              className="text-button"
              onClick={() => {
                set({
                  search: "",
                  sector: "All sectors",
                  onlyQualified: false,
                  readiness: undefined,
                });
                setStage("All stages");
                setDueFilter("all");
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <div className="research-tools" aria-label="Research tools">
          <SavedScreens
            box={box.value}
            onLoad={(next) => {
              setFeedback("");
              box.setValue(next);
            }}
          />
          <button
            className="button tonal"
            disabled={!rows.length && !pilotRows.length}
            onClick={() => {
              downloadText(
                "buyout-radar-screen.csv",
                researchCsv(rows, pilotRows),
                "text/csv;charset=utf-8",
              );
              setFeedback(
                `${rows.length + pilotRows.length} companies exported, including rows beyond pagination.`,
              );
            }}
          >
            <Glyph name="download" size={15} /> Export CSV
          </button>
          {savedOnly && <ResearchBackupTools />}
          {!screeningUnavailable && (
            <div className="comparison-selection">
              <span>{selected.length} / 4 selected</span>
              {selected.map((id) => {
                const company = research.find(
                  (r) => r.company.id === id,
                )?.company;
                return (
                  company && (
                    <button
                      key={id}
                      className="comparison-remove"
                      onClick={() => toggleComparison(id)}
                      aria-label={`Remove ${company.name} from comparison`}
                    >
                      {company.ticker} <Glyph name="close" size={12} />
                    </button>
                  )
                );
              })}
              {selected.length >= 2 ? (
                <Link
                  className="button primary"
                  href={`/compare?ids=${selected.map(encodeURIComponent).join(",")}`}
                >
                  Compare companies
                </Link>
              ) : (
                <span className="fine-print">
                  Select 2–4 companies to compare
                </span>
              )}
              {selected.length > 0 && (
                <button className="text-button" onClick={() => setSelected([])}>
                  Clear selection
                </button>
              )}
            </div>
          )}
        </div>
        {savedOnly && (
          <div className="workflow-filters">
            <label>
              Research stage
              <select
                aria-label="Filter research stage"
                disabled={!workflows.ready}
                value={stage}
                onChange={(e) => setStage(e.target.value)}
              >
                <option>All stages</option>
                {STAGES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              Next actions
              <select
                aria-label="Filter next actions"
                disabled={!workflows.ready}
                value={dueFilter}
                onChange={(e) => setDueFilter(e.target.value)}
              >
                <option value="all">All next actions</option>
                <option value="upcoming">Due today or upcoming</option>
                <option value="overdue">Overdue</option>
              </select>
            </label>
            <p className="fine-print">
              Dates use your local calendar. No background reminders.
            </p>
          </div>
        )}
        <p className="action-feedback" role="status">
          {feedback || workflows.error}
        </p>
        {screeningUnavailable && pilotRows.length === 0 && (
          <p>No saved pilot profiles match these filters.</p>
        )}
        {!screeningUnavailable &&
          (rows.length > 0 || pilotRows.length === 0) && (
            <CompanyTable
              rows={rows}
              selected={selected}
              onCompare={toggleComparison}
              showWorkflow={savedOnly}
              buyBox={box.value}
              saved={saved.value}
              onSave={(id) =>
                saved.setValue((prev) =>
                  prev.includes(id)
                    ? prev.filter((x) => x !== id)
                    : [...prev, id],
                )
              }
            />
          )}
        {savedOnly && <PilotShortlist rows={pilotRows} />}
      </section>
      <div className="research-footnote">
        <strong>A screen is a starting point.</strong>
        <p>
          Control, liquidity, delisting feasibility and financing terms require
          separate diligence. The model makes the assumptions visible; you make
          the investment judgment.
        </p>
        <a href="/methodology">
          Read the methodology <Glyph name="arrow" size={15} />
        </a>
      </div>
    </div>
  );
}
