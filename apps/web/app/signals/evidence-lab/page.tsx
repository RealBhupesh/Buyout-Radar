import type { Metadata } from "next";
import fixtures from "../../../../../packages/engine/fixtures/corporate-captures.json";
import {
  parseCorporateHtml,
  type CorporateFact,
} from "../../../../../pipeline/sourcing/corporate-html";
import { compareCapturedFinancialFacts } from "../../../../../pipeline/sourcing/compare-corporate-captures";
import { CaptureCard, type EvidenceLabCapture } from "./capture-report";
import styles from "./lab.module.css";

export const metadata: Metadata = {
  title: "Offline evidence lab",
  description:
    "Inspect saved-page evidence and compare reconstructed corporate figures without making live source requests.",
};

type Comparison = ReturnType<typeof compareCapturedFinancialFacts>;

const approvedOfficialHosts = [
  "nsearchives.nseindia.com",
  "www.shanthigears.com",
] as const;

const displayAmount = Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 8,
});

const groupLabels = {
  agree: "Same figure in the compared tables",
  disagree: "Captures disagree",
  "single-source": "Only one comparable document",
  missing: "No comparable value",
} as const;

function words(value: string) {
  return value.replace(/[-_]+/g, " ");
}

function Reconciliation({
  comparison,
  captures,
}: {
  comparison: Comparison;
  captures: readonly EvidenceLabCapture[];
}) {
  return (
    <section className={styles.hold} aria-labelledby="capture-comparison">
      <h2 id="capture-comparison">Compare financial evidence</h2>
      <p>
        Fixed scope: {comparison.scope.basis}, {comparison.scope.durationMonths}{" "}
        months ending{" "}
        <time dateTime={comparison.scope.periodEnd}>
          {comparison.scope.periodEnd}
        </time>
        .
      </p>
      {comparison.status === "consistent" ? (
        <p>
          <strong>These captured values agree.</strong> This comparison is not
          verification of the original publisher files.
        </p>
      ) : comparison.status === "review" ? (
        <p>
          <strong>Needs human review. No reconciliation value selected.</strong>{" "}
          Check the underlying capture and its basis, unit and reporting period.
        </p>
      ) : (
        <p>
          <strong>No comparable facts.</strong> Nothing was selected for the
          stated scope.
        </p>
      )}
      {comparison.issues.includes("narrative-comparison-needs-review") && (
        <p>
          The <a href="#issuer-press">issuer’s press summary</a> is shown as a
          passage, not a like-for-like table metric. Keep the passage separate
          from the formal results until the metric and basis are confirmed.
        </p>
      )}
      {comparison.groups.length > 0 && (
        <ul className={styles.warningList} aria-label="Results by metric">
          {comparison.groups.map((group) => (
            <li key={group.metric}>
              <strong>{words(group.metric)}</strong>:{" "}
              {groupLabels[group.status]}
              {comparison.status === "consistent" &&
                group.status === "agree" &&
                group.amountCrore !== null && (
                  <> · ₹{displayAmount.format(group.amountCrore)} crore</>
                )}
              {group.observations.length > 0 && (
                <ul className={styles.warningList}>
                  {group.observations.map((observation, i) => (
                    <li key={`${observation.captureId}:${i}`}>
                      <a href={`#${observation.captureId}`}>
                        {captures.find(
                          (capture) => capture.id === observation.captureId,
                        )?.label ?? observation.captureId}
                      </a>
                      {" · "}
                      {typeof observation.normalizedCrore === "number" &&
                        Number.isFinite(observation.normalizedCrore) && (
                          <>
                            ₹{displayAmount.format(observation.normalizedCrore)}{" "}
                            crore (normalized);{" "}
                          </>
                        )}
                      source {observation.raw} {observation.unit}
                      {" · "}table {observation.locator.tableIndex}, row{" "}
                      {observation.locator.rowIndex}, column{" "}
                      {observation.locator.columnIndex}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className={styles.muted}>{comparison.boundary}</p>
    </section>
  );
}

export default function EvidenceLabPage() {
  const captures = fixtures.captures.flatMap(
    (fixture): EvidenceLabCapture[] => {
      const input = fixture.input;
      if (input.kind !== "financial-table" && input.kind !== "press-release")
        return [];
      if (
        fixture.captureKind !== "reconstructed-official-values" &&
        fixture.captureKind !== "synthetic-press"
      )
        return [];
      const fetchedOn =
        "fetchedOn" in input && typeof input.fetchedOn === "string"
          ? input.fetchedOn
          : undefined;
      return [
        {
          id: fixture.id,
          label: fixture.label,
          note: fixture.sourceNote,
          originalLocator: fixture.originalLocator,
          kind: fixture.captureKind,
          report: parseCorporateHtml(
            {
              sourceUrl: input.sourceUrl,
              html: input.html,
              kind: input.kind,
              fetchedOn,
            },
            {
              allowedHosts:
                fixture.captureKind === "synthetic-press"
                  ? ["fixture.invalid"]
                  : approvedOfficialHosts,
            },
          ),
        },
      ];
    },
  );
  const fileScope = fixtures.scope;
  const allowedMetrics = new Set<string>([
    "revenue-from-operations",
    "total-income",
    "profit-before-tax",
    "profit-after-tax",
  ]);
  const metrics = fileScope.metrics.filter(
    (metric): metric is CorporateFact["metric"] => allowedMetrics.has(metric),
  );
  const comparison =
    fixtures.schemaVersion === 1 &&
    metrics.length === fileScope.metrics.length &&
    metrics.length > 0 &&
    (fileScope.basis === "Standalone" || fileScope.basis === "Consolidated") &&
    (fileScope.durationMonths === 3 ||
      fileScope.durationMonths === 6 ||
      fileScope.durationMonths === 9 ||
      fileScope.durationMonths === 12)
      ? compareCapturedFinancialFacts(
          {
            basis: fileScope.basis,
            periodEnd: fileScope.periodEnd,
            durationMonths: fileScope.durationMonths,
            metrics,
          },
          captures
            .filter(
              (capture) => capture.kind === "reconstructed-official-values",
            )
            .map((capture) => ({
              captureId: capture.id,
              report: capture.report,
            })),
        )
      : null;
  return (
    <div className={`page editorial-page ${styles.page}`}>
      <header className={`${styles.header} editorial-page-heading`}>
        <a className={styles.back} href="/signals">
          Back to sourcing signals
        </a>
        <p className={`${styles.eyebrow} editorial-kicker`}>
          Research workspace / Source review
        </p>
        <h1>Offline evidence lab</h1>
        <p className="editorial-lede">
          Inspect how the parser handled the {fixtures.companyName} examples.
          Review the cell or passage before interpreting a value.
        </p>
      </header>
      <div className="data-notice">
        <span className="notice-mark">Fixed offline examples</span>
        <p>
          The HTML is reconstructed or fictional, not original publisher bytes.
          Comparing published numbers does not authenticate, audit or verify a
          live filing. No source page is fetched from here. These examples have
          no recorded retrieval or processing times.
        </p>
      </div>
      {comparison ? (
        <Reconciliation comparison={comparison} captures={captures} />
      ) : (
        <section className={styles.hold} aria-label="Comparison unavailable">
          <h2>Compare financial evidence</h2>
          <p>No supported comparison scope. No values were selected.</p>
        </section>
      )}
      <div className={styles.samples}>
        {captures.map((capture) => (
          <CaptureCard capture={capture} key={capture.id} />
        ))}
        {captures.length === 0 && <p>No supported saved captures.</p>}
      </div>
    </div>
  );
}
