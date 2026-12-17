import type {
  CorporateFact,
  CorporateHtmlReport,
  CorporatePassage,
} from "../../../../../pipeline/sourcing/corporate-html";
import styles from "./lab.module.css";

type TableLocator = CorporateFact["locator"];
type PassageLocator = CorporatePassage["locator"];

export type EvidenceLabCapture = {
  id: string;
  label: string;
  note: string;
  originalLocator?: string | null;
  kind: "reconstructed-official-values" | "synthetic-press";
  report: CorporateHtmlReport;
};

const labels: Record<CorporateHtmlReport["status"], string> = {
  parsed: "Parsed offline",
  review: "Needs human review",
  invalid: "Input rejected",
};
const ownerReasons: Record<string, string> = {
  "ambiguous-publication-date":
    "The source lists conflicting publication dates.",
  "missing-publication-date":
    "No publication date was supplied in the saved HTML.",
  "invalid-publication-date":
    "The supplied publication date could not be interpreted.",
  "unsupported-or-ambiguous-period":
    "The heading did not identify one supported reporting period.",
  "unsupported-table-layout": "The parser did not rely on this table’s layout.",
  "conflicting-fact":
    "Matching metric, basis and period have contradictory values.",
  "missing-or-ambiguous-press-container":
    "No single article or main content area was identified.",
  "unapproved-source-url":
    "The supplied source URL is outside the approved host list.",
  "no-supported-table-facts": "No supported financial facts were extracted.",
  "no-supported-press-passages":
    "No supported article passages were extracted.",
};
const amount = Intl.NumberFormat("en-IN", { maximumFractionDigits: 8 });

function words(value: string) {
  return value.replace(/[-_]+/g, " ");
}

function When({ value }: { value?: string | null }) {
  if (!value) return <span>Not supplied</span>;
  return (
    <time dateTime={value}>
      {value}
      {/^\d{4}-\d{2}-\d{2}$/.test(value) ? " (date only)" : ""}
    </time>
  );
}

function ReadLocator({ locator }: { locator: TableLocator | PassageLocator }) {
  if (locator.kind === "passage") {
    return (
      <>
        {locator.container} / Paragraph index {locator.paragraphIndex}
        {locator.heading && <> / {locator.heading}</>}
      </>
    );
  }
  return (
    <>
      Table {locator.tableIndex}, row {locator.rowIndex}, column{" "}
      {locator.columnIndex} (one-based saved document grid)
      {locator.tableId && <> / Table ID {locator.tableId}</>}
      {locator.section && <> / {locator.section}</>}
      {locator.header && <> / Header {locator.header}</>}
    </>
  );
}

function Excerpt({ value, digest }: { value: string; digest: string }) {
  return (
    <>
      <p className={styles.muted}>Excerpt from the supplied HTML example:</p>
      <blockquote className={styles.passage}>{value}</blockquote>
      <p className={styles.excerptHash}>
        Canonical excerpt text SHA-256: <code>{digest}</code>
      </p>
    </>
  );
}

export function CaptureCard({ capture }: { capture: EvidenceLabCapture }) {
  const { report } = capture;
  const titleId = `${capture.id}-title`;
  return (
    <article
      id={capture.id}
      tabIndex={-1}
      className={styles.sample}
      aria-labelledby={titleId}
    >
      <span
        className={`${styles.badge}${report.status === "parsed" ? "" : ` ${styles.badgeHeld}`}`}
      >
        {labels[report.status]}
      </span>
      <h2 id={titleId}>{capture.label}</h2>
      <p>
        {capture.kind === "synthetic-press"
          ? "Fictional press example"
          : "Reconstructed HTML from published values"}
      </p>
      <p>{capture.note}</p>
      {report.source && (
        <dl className={styles.meta} aria-label="Source provenance">
          <div>
            <dt>Source URL as supplied</dt>
            <dd>
              {capture.kind === "reconstructed-official-values" ? (
                <a href={report.source.url} target="_blank" rel="noreferrer">
                  <code>{report.source.url}</code>
                </a>
              ) : (
                <code>{report.source.url}</code>
              )}
            </dd>
          </div>
          <div>
            <dt>Source title</dt>
            <dd>{report.source.title ?? "Not supplied"}</dd>
          </div>
          <div>
            <dt>Source-published time</dt>
            <dd>
              <When
                value={report.source.publishedAt ?? report.source.publishedOn}
              />
            </dd>
          </div>
          {capture.originalLocator && (
            <div>
              <dt>Location in the original publication</dt>
              <dd>{capture.originalLocator}</dd>
            </div>
          )}
          {report.source.fetchedOn && (
            <div>
              <dt>Supplied capture time</dt>
              <dd>
                <When value={report.source.fetchedOn} />
              </dd>
            </div>
          )}
          <div>
            <dt>Supplied HTML SHA-256</dt>
            <dd>
              <code>{report.source.sha256}</code>
            </dd>
          </div>
        </dl>
      )}
      {report.status !== "parsed" && (
        <p>No value is cleared for promotion from this capture.</p>
      )}
      {report.facts.length > 0 && (
        <>
          <h3>Table evidence</h3>
          <ol className={styles.rows} role="list">
            {report.facts.map((fact, index) => (
              <li key={`${fact.excerptSha256}:${index}`}>
                <details className={styles.record}>
                  <summary>
                    {words(fact.metric)} · {fact.period.end} · {fact.amount.raw}
                  </summary>
                  <dl className={styles.rowFields}>
                    <div>
                      <dt>Exact table location</dt>
                      <dd>
                        <ReadLocator locator={fact.locator} />
                      </dd>
                    </div>
                    <div>
                      <dt>Basis and period</dt>
                      <dd>
                        {fact.basis ?? "Basis not identified"} ·{" "}
                        {fact.period.durationMonths} months ending{" "}
                        <When value={fact.period.end} />
                      </dd>
                    </div>
                    <div>
                      <dt>Source unit and normalized value</dt>
                      <dd>
                        {fact.amount.unit}
                        {typeof fact.amount.normalizedCrore === "number" &&
                          Number.isFinite(fact.amount.normalizedCrore) &&
                          ` · ₹${amount.format(fact.amount.normalizedCrore)} crore`}
                      </dd>
                    </div>
                  </dl>
                  <Excerpt value={fact.excerpt} digest={fact.excerptSha256} />
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
      {report.passages.length > 0 && (
        <>
          <h3>Source passages</h3>
          <ol className={styles.rows} role="list">
            {report.passages.map((passage, index) => (
              <li key={`${passage.excerptSha256}:${index}`}>
                <details className={styles.record}>
                  <summary>
                    {passage.locator.heading ?? "Source passage"} · passage{" "}
                    {index + 1}
                  </summary>
                  <p>
                    <strong>Exact passage location: </strong>
                    <ReadLocator locator={passage.locator} />
                  </p>
                  <Excerpt
                    value={passage.excerpt}
                    digest={passage.excerptSha256}
                  />
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
      {report.warnings.length > 0 && (
        <>
          <h3>Checks requiring attention</h3>
          <ul className={styles.warningList}>
            {report.warnings.map(({ code, locator }, index) => (
              <li key={`${code}:${index}`}>
                {ownerReasons[code] ?? words(code)}
                {locator && <> · {locator}</>}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className={styles.muted}>{report.boundary}</p>
    </article>
  );
}
