import Link from "next/link";
import evalReport from "../../../../pipeline/eval/latest.json";
import { COVERAGE as coverage } from "../../lib/coverage";
import { dataMode } from "../../lib/repository";
import { Glyph } from "../../components/icons";
import { SHANTHI_MODEL_PATH } from "../../lib/shanthi-underwriting";
import { PILOT_COMPANIES } from "../../lib/pilot";
export const metadata = { title: "Methodology & evidence" };
export default function Methodology() {
  return (
    <article className="page methodology">
      <header className="page-heading">
        <div>
          <div className="breadcrumb">
            The methodology<span>Version 1.0 / 28 October 2026</span>
          </div>
          <h1>Methodology</h1>
        </div>
        <Link className="button tonal" href="/">
          Back to Radar
        </Link>
      </header>
      <p className="method-intro">
        A buyout lens on business quality. The math runs in code. Financial
        facts need a source. Your assumptions stay in the open.
      </p>
      <div className="method-grid">
        <section className="method-card">
          <h2>What is in this universe?</h2>
          {dataMode() !== "universe" && (
            <p className="demo-banner" role="note">
              This deployment serves the {dataMode()} dataset on Radar. The real
              universe described here is not what Radar shows.
            </p>
          )}
          <p>
            The real universe holds{" "}
            <strong>{coverage.published} listed Indian companies</strong> with
            five years of standalone financials taken from their annual reports.{" "}
            {coverage.method} A company with any open issue is held back and
            listed <a href="#coverage">below</a>.
          </p>
          <p>
            What the check proves, and what it does not: every reported value
            appears on the page it cites, but the check confirms presence, not
            which column or line it came from, and small whole numbers are weak
            evidence. A nil item cites the statement page that shows no such
            line. EBITDA is derived from profit before tax, finance costs,
            depreciation, other income and printed exceptional items; an
            exceptional item counts only if the profit before it is also
            printed. Each year is entered once, so restated comparatives were
            not compared against the originals.
          </p>
          <p>
            The original <Link href="/demo">50-company fictional universe</Link>{" "}
            remains available to demonstrate the workflow; it is labelled
            fictional on every screen.
          </p>
          <p>
            The <Link href="/pilot">official filing pilot</Link> adds{" "}
            {PILOT_COMPANIES.length} real companies with source-checked
            FY2022–2026 standalone revenue and profit histories. The{" "}
            <Link href={SHANTHI_MODEL_PATH}>
              Shanthi Gears underwriting model
            </Link>{" "}
            uses a dated NSE price and audited financials for a retrospective
            scenario. Published pilot returns require independent review.
          </p>
        </section>
        <section className="method-card">
          <h2>What has actually been measured?</h2>
          <p>
            <strong>
              {evalReport.passed} / {evalReport.sampleCount} synthetic verifier
              fixtures pass.
            </strong>{" "}
            These test exact quotes, page references, amounts and units. They
            are code checks, not an extraction benchmark.
          </p>
          <p>
            <strong>Real model extraction accuracy: unmeasured.</strong> The
            20-company human-labeled answer key has not been collected. No Groq
            calls are needed for the sample workspace. Precision and recall must
            be published after real labeled evaluation.
          </p>
        </section>
      </div>
      <section className="method-section">
        <h2>The calculation contract.</h2>
        <p>
          All money is in INR crore. Rates are decimals internally. The finance
          engine is plain TypeScript, independent of the interface, database and
          model provider.
        </p>
        <dl className="formula-list">
          <div>
            <dt>Normalized EBITDA</dt>
            <dd>
              Reported EBITDA + accepted current-year one-off costs - accepted
              non-recurring income. Review and rejected items never affect
              earnings.
            </dd>
          </div>
          <div>
            <dt>Historical free cash flow</dt>
            <dd>
              EBITDA - tax paid - capex - increase in working capital. It is
              before interest. Conversion is the mean of eligible annual FCF /
              EBITDA ratios.
            </dd>
          </div>
          <div>
            <dt>Cash conversion history</dt>
            <dd>
              Five statements yield four year-on-year changes. The first year is
              unavailable without a prior balance sheet. It is never silently
              treated as zero working-capital change.
            </dd>
          </div>
          <div>
            <dt>Working capital days</dt>
            <dd>
              (Receivables + inventory - payables) / revenue × 365. Inventory
              and payables use a revenue proxy; COGS-based days need additional
              data.
            </dd>
          </div>
          <div>
            <dt>Debt capacity</dt>
            <dd>
              Minimum of EBITDA × leverage cap and EBITDA / (interest rate ×
              coverage floor). The tighter constraint wins.
            </dd>
          </div>
          <div>
            <dt>Entry funding</dt>
            <dd>
              Purchase equity = EV - existing debt + existing cash. Uses include
              purchase equity, refinancing and fees. Target cash is a source, so
              it is not counted twice.
            </dd>
          </div>
          <div>
            <dt>Debt and liquidity</dt>
            <dd>
              Interest on opening debt. Cash tax on positive EBITDA less D&A and
              interest. Mandatory amortization, then excess cash sweep. Retained
              cash can fund later shortfalls; any unfunded balance invalidates
              returns.
            </dd>
          </div>
          <div>
            <dt>Exit and returns</dt>
            <dd>
              Exit equity = max(0, exit EBITDA × exit multiple - debt + retained
              cash). MOIC divides by sponsor equity. Periodic IRR assumes no
              interim sponsor dividends.
            </dd>
          </div>
          <div>
            <dt>Value creation bridge</dt>
            <dd>
              Growth at entry multiple + multiple change on exit EBITDA + net
              debt reduction - entry fees = sponsor equity gain. A
              limited-liability floor is disclosed if exit equity is wiped out.
            </dd>
          </div>
          <div>
            <dt>Hurdle solving</dt>
            <dd>
              Bisection solves one variable while holding all others constant.
              Bounds: -50% to +50% revenue growth or 0× to 30× exit. An
              unavailable answer is not replaced by a guess.
            </dd>
          </div>
        </dl>
      </section>
      <section className="method-section" id="coverage">
        <h2>Coverage and held companies.</h2>
        <p>
          {coverage.attempted} companies attempted, {coverage.published}{" "}
          published{coverage.builtAt ? `, built ${coverage.builtAt}` : ""}. Held
          companies stay off Radar until every issue below is resolved.
        </p>
        {coverage.held.length + coverage.failed.length > 0 && (
          <ul className="coverage-list">
            {coverage.held.map((h) => (
              <li key={h.id}>
                <strong>{h.name}</strong>: {h.issues.join("; ")}
              </li>
            ))}
            {coverage.failed.map((f) => (
              <li key={f.id}>
                <strong>{f.id}</strong>: not built ({f.reason})
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="method-section">
        <h2>Defaults are hypotheses.</h2>
        <p>
          These values come from the supplied build plan. They have not been
          validated as executable Indian acquisition terms or personalized tax
          treatment. Every value can be changed in the model.
        </p>
        <table className="method-table">
          <thead>
            <tr>
              <th>Assumption</th>
              <th>Default</th>
              <th>Interpretation</th>
            </tr>
          </thead>
          <tbody>
            {[
              [
                "Entry / exit",
                "Company sample multiple",
                "Flat multiple at exit. Real sector medians require a verified market dataset.",
              ],
              [
                "Leverage / interest cover",
                "3.5× / 2.5×",
                "Both constraints apply.",
              ],
              [
                "Interest / tax",
                "11% / 25.17%",
                "Editable scenario parameters, not current financing or tax advice.",
              ],
              [
                "Cash sweep / amortization",
                "75% / 5%",
                "Mandatory amortization is a share of initial debt.",
              ],
              [
                "Hold / fees / hurdle",
                "5 years / 2% EV / 20% IRR",
                "No interim dividends; ten-year projection supported in Excel.",
              ],
            ].map((row) => (
              <tr key={row[0]}>
                {row.map((cell, i) => (
                  <td key={i}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="method-section" id="evaluation">
        <h2>Quote it, or it does not count.</h2>
        <p>
          The annual-report pipeline selects relevant pages in code, then sends
          the same pages to two Groq models. Current defaults are GPT-OSS 20B
          and GPT-OSS 120B. Every extracted item needs a category, direction,
          exact sentence, amount, unit and original page number. The verifier
          checks the schema, literal quote, numeric token and stated unit.
          Agreement is accepted; disagreement is judged by the larger model;
          unresolved items remain in a private review queue.
        </p>
        <div className="method-grid">
          <section className="method-card">
            <h3>Verification has limits.</h3>
            <p>
              Finding a number in a sentence proves textual support, not
              accounting meaning. A sentence may contain multiple amounts. Human
              review must determine whether an expense is recurring, whether an
              adjustment belongs to the right period, and whether the stated
              sign is economically correct. Related-party and contingent
              disclosures do not become EBITDA adjustments.
            </p>
          </section>
          <section className="method-card">
            <h3>Structured facts stay structured.</h3>
            <p>
              XBRL imports require an explicit context, financial period, INR
              unit and field mapping. Dimensional facts, duplicate facts, nil
              values and unsupported periods fail closed. Source rights must be
              reviewed before fetching. No exchange access restriction is
              bypassed.
            </p>
          </section>
        </div>
      </section>
      <section className="method-section">
        <h2>What keeps a return off the screen?</h2>
        <p>
          Missing provenance, incomplete histories, failed data checks and
          unmodeled funding gaps. Two fictional companies deliberately carry
          evidence issues to exercise the incomplete-data state. Some scenarios
          also fail cash funding. These are different problems and both need a
          clear explanation. The company page exposes the reason before any
          investment conclusion.
        </p>
      </section>
      <section className="method-section">
        <h2>Research belongs to you.</h2>
        <p>
          Watchlists, Buy Box criteria and notes are stored in your browser.
          They do not sync across devices. Scenario links contain only
          assumptions. Exports include a source register, live operating and
          debt formulas, and cached outputs; sensitivity tables are snapshots at
          export time. Uploaded PDFs are processed only by the local pipeline
          command and configured Groq endpoints, not through a public upload
          form.
        </p>
        <div className="method-links">
          <a
            href="https://github.com/RealBhupesh/Buyout-Radar"
            target="_blank"
            rel="noreferrer"
          >
            Code & tests <Glyph name="arrow" size={13} />
          </a>
          <a
            href="https://console.groq.com/docs/models"
            target="_blank"
            rel="noreferrer"
          >
            Groq model documentation <Glyph name="arrow" size={13} />
          </a>
          <a
            href="https://www.nseindia.com/companies-listing/corporate-filings-financial-results"
            target="_blank"
            rel="noreferrer"
          >
            NSE financial filings <Glyph name="arrow" size={13} />
          </a>
          <a
            href="https://www.bseindia.com/corporates/ann.html"
            target="_blank"
            rel="noreferrer"
          >
            BSE corporate announcements <Glyph name="arrow" size={13} />
          </a>
        </div>
      </section>
      <div className="research-footnote">
        <strong>A lens, not a recommendation.</strong>
        <p>
          The tool does not assess control availability, liquidity, delisting
          rules, binding financing or suitability. An investment case needs
          verified financials and professional diligence.
        </p>
        <Link href="/">
          Return to research <Glyph name="arrow" size={14} />
        </Link>
      </div>
    </article>
  );
}
