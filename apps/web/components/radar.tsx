"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { screenFunnel, type FunnelExit } from "@buyout/engine";
import { IntentLink } from "./intent-link";
import {
  DEFAULT_BUY_BOX,
  inBuyBox,
  medianIrr,
  screen,
  type BuyBox,
  type RadarRow,
  type ResearchRow,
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
import { SourcingFunnel } from "./funnel";
import precedents from "../data/precedents.json";
import { precedentSummary, type Precedent } from "../lib/precedents";
import {
  DEFAULT_FUNNEL,
  FUNNEL_KEY,
  funnelCriteria,
  isFunnelSettings,
} from "../lib/funnel";
const PRECEDENT_MEDIAN = precedentSummary(
  precedents as Precedent[],
).medianEvEbitda;
export function Radar({
  research,
  savedOnly = false,
  featured,
  screeningUnavailable = false,
  editorial = false,
}: {
  research: RadarRow[];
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
  const companies = useMemo(() => research.map((r) => r.company), [research]);
  const rows = screen(
    research,
    box.value,
    savedOnly ? saved.value : undefined,
  ).filter((r) => {
    if (!savedOnly) return true;
    const w =
      workflows.value.find((w) => w.companyId === r.company.id) ??
      emptyWorkflow(r.company.id);
    return (
      (stage === "All stages" || w.stage === stage) &&
      actionMatches(w, dueFilter)
    );
  });
  const pilotRows = savedOnly
    ? screenPilotResearch(
        PILOT_COMPANIES,
        saved.value,
        box.value,
        workflows.value,
        stage,
        dueFilter,
      )
    : [];
  const knownIds = new Set([
    ...companies.map((c) => c.id),
    ...PILOT_COMPANIES.map((c) => c.id),
  ]);
  const workload = researchWorkload(
    saved.value.filter((id) => knownIds.has(id)),
    workflows.value,
  );
  const qualified = research.filter((r) => inBuyBox(r, box.value));
  const valid = research.filter((r) => r.valid);
  const median = medianIrr(research);
  const demoCount = companies.filter((c) => c.dataKind === "demo").length;
  const demo = demoCount > 0;
  const mixed = demo && demoCount !== companies.length;
  const sectorCount = new Set(companies.map((c) => c.sector)).size;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const set = (next: Partial<BuyBox>) =>
    box.setValue({ ...box.value, ...next });
  const funnelSettings = useStored(
    FUNNEL_KEY,
    DEFAULT_FUNNEL,
    isFunnelSettings,
  );
  const [exit, setExit] = useState<FunnelExit | null>(null);
  const funnelInputs = useMemo(() => research.map((r) => r.funnel), [research]);
  const criteria = funnelCriteria(box.value, funnelSettings.value);
  const funnel = screenFunnel(funnelInputs, criteria);
  const exitIds = exit
    ? new Set(funnel.rows.filter((r) => r.exit === exit).map((r) => r.id))
    : null;
  const visible = exitIds
    ? rows.filter((r) => exitIds.has(r.company.id))
    : rows;
  const hurdleDiscounts = new Map(
    funnelInputs.map((f) => [f.id, f.hurdleDiscount]),
  );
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
              <a href="#screen-title">View ranked companies</a>
              <Link href="/signals" prefetch={false}>
                Open sourcing signals
              </Link>
            </nav>
          )}
        </div>
        <BuyBoxEditor value={box.value} onChange={box.setValue} />
      </header>
      {!editorial && featured}
      {screeningUnavailable && (
        <div className="data-notice" role="status">
          <span className="notice-mark">Showing saved pilot profiles only</span>
          <p>
            The screening database is unavailable. Your other saved IDs, notes
            and workflows are still in this browser and included in backups.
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
                : `${companies.length} listed companies built from their annual reports. Every reported value is found on the PDF page it cites; EBITDA is derived. Open any figure to see its source.`}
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
      {savedOnly ? (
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
              {companies.length}
              <small>companies</small>
            </strong>
            <p>
              {sectorCount} {sectorCount === 1 ? "sector" : "sectors"} in this
              universe
            </p>
          </div>
          <div>
            <span>In your Buy Box</span>
            <strong>
              {qualified.length}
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
              {valid.length}
              <small>complete models</small>
            </strong>
            <p>
              {research.filter((r) => r.status === "incomplete").length} data
              issues · {research.filter((r) => r.status === "unfunded").length}{" "}
              funding gaps
            </p>
          </div>
        </section>
      )}
      {editorial && featured}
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
            <dl className="readiness-list">
              <div>
                <dt>Funded base cases</dt>
                <dd>{valid.length}</dd>
              </div>
              <div>
                <dt>Funding shortfall</dt>
                <dd>
                  {research.filter((r) => r.status === "unfunded").length}
                </dd>
              </div>
              <div>
                <dt>Incomplete evidence</dt>
                <dd>
                  {research.filter((r) => r.status === "incomplete").length}
                </dd>
              </div>
            </dl>
            <p className="readiness-context">
              Full universe · Base assumptions
            </p>
            <Link className="text-button" href="/pilot">
              Inspect official filings <Glyph name="arrow" size={13} />
            </Link>
          </section>
        </div>
      )}
      {!savedOnly && !screeningUnavailable && (
        <SourcingFunnel
          result={funnel}
          criteria={criteria}
          settings={funnelSettings.value}
          onSettings={funnelSettings.setValue}
          selected={exit}
          onSelect={setExit}
        />
      )}
      <section className="screen-section" aria-labelledby="screen-title">
        <div className="section-toolbar">
          <div>
            <h2 id="screen-title" tabIndex={editorial ? -1 : undefined}>
              {savedOnly ? "Saved companies" : "Ranked companies"}
            </h2>
            <p>
              {savedOnly
                ? screeningUnavailable
                  ? `${workload.saved} saved pilot profiles available`
                  : `${workload.saved} saved in this browser`
                : `${visible.length} ${visible.length === 1 ? "company" : "companies"} in this view${exit ? " · funnel filter on" : ""}`}
            </p>
          </div>
          <label className="qualified-toggle">
            <input
              type="checkbox"
              checked={box.value.onlyQualified}
              disabled={!box.ready}
              onChange={(e) => set({ onlyQualified: e.target.checked })}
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
              disabled={!box.ready}
              value={box.value.search}
              onChange={(e) => set({ search: e.target.value })}
            />
            <kbd>⌘ K</kbd>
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
                  ...companies.map((c) => c.sector),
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
            stage !== "All stages" ||
            dueFilter !== "all") && (
            <button
              className="text-button"
              onClick={() => {
                set({
                  search: "",
                  sector: "All sectors",
                  onlyQualified: false,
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
          <SavedScreens box={box.value} onLoad={box.setValue} />
          <button
            className="button tonal"
            disabled={!visible.length && !pilotRows.length}
            onClick={() => {
              downloadText(
                "buyout-radar-screen.csv",
                researchCsv(visible, pilotRows),
                "text/csv;charset=utf-8",
              );
              setFeedback(
                `${visible.length + pilotRows.length} companies exported, including rows beyond pagination.`,
              );
            }}
          >
            <Glyph name="download" size={15} /> Export CSV
          </button>
          {savedOnly && <ResearchBackupTools />}
          {!screeningUnavailable && (
            <div className="comparison-selection">
              <span>{selected.length} / 4 selected</span>
              {selected.length >= 2 ? (
                <IntentLink
                  className="button primary"
                  href={`/compare?ids=${selected.map(encodeURIComponent).join(",")}`}
                >
                  Compare companies
                </IntentLink>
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
              rows={visible}
              hurdleDiscounts={hurdleDiscounts}
              precedentMedian={PRECEDENT_MEDIAN}
              selected={selected}
              onCompare={(id) =>
                setSelected((p) =>
                  p.includes(id)
                    ? p.filter((x) => x !== id)
                    : p.length < 4
                      ? [...p, id]
                      : p,
                )
              }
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
