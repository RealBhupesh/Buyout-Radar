# Buyout Radar

[Open the live workspace](https://buyout-radar.vercel.app) · [Release verification](docs/release-1.0.md) · [Design audit](docs/design-audit.md)

A buyout sourcing workspace for Indian listed mid-caps. **[Start here](https://buyout-radar.vercel.app/tour)**: four proofs in one screen.

- **Real companies, every figure sourced.** Radar screens 9 listed companies with FY2022–FY2026 standalone financials: 603 reported figures, each cited to the annual-report PDF page it is printed on. A company publishes only if every value is found on its page, the balance sheet balances, cash rolls forward and any exceptional item ties to the profit printed before it. EBITDA is derived and excludes exceptional items. A zero promoter pledge needs its printed statement. One more company is held back for a stale ownership snapshot, listed with its reason; the check confirms presence on the page, not which column, as the [methodology](https://buyout-radar.vercel.app/methodology#coverage) explains.
- **A sourcing funnel, not a ranking.** 9 screened → 1 shortlisted under the default tests. Each company leaves at the first test it fails: data, size, quality, existing debt, price for a 20% IRR, or no control seller. Every row shows the equity price that earns the hurdle against market value.
- **AI extraction you can audit.** A two-model pipeline extracts one-off items from annual-report notes and rejects any amount it cannot match to a quoted sentence on the cited page. `npm run eval:real` scores it on eight held-out real reports against a hand-labelled key. The key is not labelled yet, so no real-world accuracy is claimed.
- **An investment judgment.** The [Shanthi Gears underwriting](https://buyout-radar.vercel.app/pilot/pilot-shanthi-gears/underwriting) model concludes _pass at this price_: a 20% IRR needs about ₹161 a share, 63% below the March 2026 close. It comes with a live model and a formula-driven Excel export.

![Sourcing funnel on the real universe](docs/screenshots/real-universe/funnel.jpg)

Exchange XBRL APIs refuse automated requests, so the universe is built from issuer PDFs: AI agents entered the figures, and the checker in `pipeline/universe` verifies every one on its page. The original 50 fictional companies remain at [`/demo`](https://buyout-radar.vercel.app/demo), labelled on every screen. Financing and deal terms are illustrative, and independent model review remains pending. See the [methodology](docs/methodology.md), [underwriting notes](docs/shanthi-underwriting.md) and [scope status](docs/scope-status.md).

## Run

Node 22 or newer (Node 24 recommended), npm 11+.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. No credentials are needed: with `DATA_MODE` unset the app serves the committed real universe; `DATA_MODE=demo` serves the fictional one.

```sh
npm run universe                    # rebuild apps/web/data/universe.json from pipeline/universe/manifests
npm run universe -- check <manifest> # verify one company's figures against its PDFs
npm run eval:real                   # score extraction on the held-out answer key (needs GROQ_API_KEY)
```

```sh
npm run typecheck
npm test
npm run eval
npm run verify:pilot -- --download
npm run verify:shanthi -- --download
npm run build
npm run test:e2e
```

Playwright needs `npx playwright install chromium` once. Tests start a dedicated local production server on port 3217. Set `PLAYWRIGHT_PORT` to use a different port or `BASE_URL` to test an existing deployment.

## Workspace

- `apps/web`: Next.js research UI, public read-only model/export APIs, source inspection.
- `packages/engine`: Pure finance functions, no web, database or AI dependencies. Includes the LBO, exit-year returns, hurdle price, downside headroom, take-private structuring, a screening score and year-against-year comparison.
- `packages/excel`: Eight-sheet Excel model with editable assumptions and provenance.
- `packages/mcp`: Read-only MCP server over the real universe, funnel, LBO engine and precedent deals.
- `pipeline/ingest`: Explicit filing manifests, XBRL parser, validation, atomic writer.
- `pipeline/ai`: Groq dual extraction, quote checks, judging, cache and review routing.
- `pipeline/eval`: Synthetic verifier fixtures and a reusable precision/recall scorer.
- `db/migrations`: Ordered PostgreSQL schema, RLS and service-only ingestion RPC.

## Preview

![Buyout Radar research workspace](docs/screenshots/radar-desktop.png)

## Features

Radar ranking, search, sector filters, saved research and editable Buy Box. Company histories, quality of earnings, working capital, debt capacity, stress case, live five-year LBO, return attribution, two sensitivity grids, hurdle solver, returns by exit year, highest price for the hurdle, downside and upside cases, earnings headroom, open-offer and delisting structure, buyout fit score, a year-against-year Changes tab (EBITDA bridge, net debt movement and threshold flags), promoter lens, rule-based bear case, private notes, scenario links, Excel export and a one-page PDF per company.

## Research workflow tools

Compare two to four companies from Radar or Saved Research, save named screens, and export every filtered row to CSV. Company workspaces now include a named scenario library with base-versus-saved comparisons, an editable diligence checklist, research stages, next actions and printable private memos.

Saved Research filters by stage and upcoming or overdue actions. Its **Backup & restore** tool exports all browser-local research, previews import conflicts and lets you keep existing records or replace them explicitly. Unsaving a company preserves its notes and workflow. No login or new credentials are needed.

See [workflow guide](docs/research-workflow.md) for storage, import and printing details.

## Connect Supabase

Apply `db/migrations/*.sql` in order to a dedicated project. Configure server environment variables `DATA_MODE=supabase`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`. Public reads use a publishable key. Administrative ingestion requires `SUPABASE_SERVICE_ROLE_KEY` only in the local pipeline environment. Never expose that key to the web client.

Generate clearly marked sample seed SQL with `npx tsx pipeline/seed.ts`. Each file calls an atomic RPC. Seed only the dedicated project. Existing company IDs make repeated seeding idempotent.

## Use Groq

Set `GROQ_API_KEY` in your local environment. Defaults are `openai/gpt-oss-20b` and `openai/gpt-oss-120b` at `https://api.groq.com/openai/v1`. Check Groq model availability before large runs. `EXTRACTOR_A_*` and `EXTRACTOR_B_*` override the endpoints and models.

```sh
npm run pipeline -- extract /absolute/path/to/report.pdf
npm run pipeline -- validate /absolute/path/to/manifest.json
npm run pipeline -- ingest /absolute/path/to/manifest.json
npm run pipeline -- ingest /absolute/path/to/manifest.json --write --publish
```

Extraction is never triggered by an anonymous website visitor. The app does not have or require a public AI endpoint. See the [analysis API](docs/analysis-api.md), [Pipeline runbook](docs/pipeline.md), [deployment](docs/deployment.md), and [scope status](docs/scope-status.md).

## Analyst workflow and official filing pilot

A decision brief surfaces coverage, funding gaps, stress results and evidence status. Screening and scenario hurdles are explained independently. Sources use financial labels and grouped evidence, with direct navigation to private notes and diligence. Saved Research summarizes the analyst's saved workload. The map supports exact selection and expanded axes with readable mobile plots.

The official filing pilot records 50 reported revenue/PAT observations for five companies across 13 original company PDFs. [Igarashi and Sirca](docs/pilot-additions.md) are the latest additions. Source inspection exposes original units, PDF/printed pages, checked dates and SHA-256 fingerprints. Save a pilot company, track diligence, write notes, export sourced facts or print a private memo. Pilot research participates in the existing backup and restore system. Read the [release and verification notes](docs/analyst-pilot-release.md).

## Run the research agent and MCP

The bounded evidence workflow checks exact fiscal-year cells before reporting a number. It can cite a pinned source, abstain when evidence is missing, or route a disagreement for review. It runs without an LLM, database, provider key, or outbound network request.

```sh
npm run --silent research:brief
npm run --silent research:brief -- --json
npm run --silent research:brief -- --disagreement
npm run --silent research:brief -- --filing --json
```

The default examples are fictional. The disagreement example intentionally returns nonzero with one amount withheld. Filing mode verifies the explicitly pinned Shanthi Gears annual report in the local cache; without the original bytes it abstains. To obtain the public document, run the separate `npm run verify:pilot -- --download` verifier. Reported history does not validate modeled deal returns.

The CLI checks local issuer-PDF bytes. MCP reads bundled filing observations and replays synthetic review fixtures without re-verifying issuer PDFs.

See the [evidence workflow](docs/research-agent.md) and [read-only MCP tools](docs/mcp.md) for terminal and host setup.

A second MCP server lets Claude or any MCP client query the real universe directly: list the 9 companies, run the sourcing funnel with your own thresholds, model a take-private LBO with changed assumptions, and pull every figure's cited page or the precedent deals. Opening the repo in Claude Code loads it from `.mcp.json`; other hosts launch `node packages/mcp/bin.mjs` ([setup](docs/mcp.md#universe-funnel-and-lbo-server)).

Create and review a [pinned evidence receipt](docs/research-evidence-comparison.md) to detect source or fiscal-year drift before model use. The reviewer reports what was matched and why the historical inputs are blocked; it does not infer a complete underwriting model from two metrics.

## Sourcing signals

Open /signals for a [point-in-time sourcing simulation](docs/sourcing-signals.md). Its fictional watchlist ranks recent evidence, explains each trigger and separates unresolved conflicts from the triage queue. It does not find live deals or contact companies.

## Product boundaries

No real 500-company database, manually verified LBO, 20-company human answer key, customer outreach or market-data license is claimed. V2 comparable deals, alerts and SEC filings remain roadmap. Browser-printable private research memos are available. Financial assumptions are research scenarios. Notes are local to one browser; no multi-user authentication is implied.

## License

Code: MIT. Sentient font files retain their ITF Free Font License. See `apps/web/public/fonts/README.md`.
