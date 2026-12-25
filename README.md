# Buyout Radar

[Open the live workspace](https://buyout-radar.vercel.app) · [Release verification](docs/release-1.0.md) · [Design audit](docs/design-audit.md)

An Indian mid-cap buyout research workspace with a dependency-free TypeScript finance engine, Groq evidence pipeline, Supabase provenance store and formula-driven Excel export.

**Radar's 50-company screening universe is fictional.** The [official filing pilot](https://buyout-radar.vercel.app/pilot) adds Shanthi Gears, RACL Geartech and Mayur Uniquoters with five years of source-checked revenue and profit. The [Shanthi Gears underwriting model](https://buyout-radar.vercel.app/pilot/pilot-shanthi-gears/underwriting) adds a retrospective, filing-backed FY2026 acquisition scenario and an editable workbook. Financing and deal terms are illustrative, and independent model review remains pending. See the [underwriting notes](docs/shanthi-underwriting.md) and [methodology](docs/methodology.md).

## Run

Node 22 or newer (Node 24 recommended), npm 11+.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. No credentials required in demo mode.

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

### Faster repeat runs

On Linux with Bash, `flock`, Node 24 and npm 11, run `bash scripts/refresh-dependencies.sh` to prepare both the workspace and the read-only MCP tools. It runs the locked installs on first use. Later runs check the runtime, manifests, lockfiles, installed package metadata and required tool paths, then refresh only the affected tree. The MCP install keeps scripts disabled. Stop local servers before a refresh that will replace dependencies.

Use `bash scripts/refresh-dependencies.sh --force` to rebuild both trees if other installed files are damaged. CI continues to use clean installs.

For quick feedback while editing, select the relevant tests and reuse TypeScript's incremental build information.

```sh
./node_modules/.bin/tsc --noEmit --incremental --tsBuildInfoFile node_modules/.cache/buyout.tsbuildinfo
npm test -- tests/engine.test.ts tests/research.test.ts tests/api.test.ts
```

To measure model performance, run `node --import tsx scripts/bench-underwriting.mjs`. An optional path to a trusted baseline repository lets the script check matching results and alternate timings between both engines. It runs the same funded demo cases through each engine and reports median microseconds per call.

## Workspace

- `apps/web`: Next.js research UI, public read-only model/export APIs, source inspection.
- `packages/engine`: Pure finance functions, no web, database or AI dependencies. Includes the LBO, exit-year returns, hurdle price, downside headroom, take-private structuring and a screening score.
- `packages/excel`: Eight-sheet Excel model with editable assumptions and provenance.
- `pipeline/ingest`: Explicit filing manifests, XBRL parser, validation, atomic writer.
- `pipeline/ai`: Groq dual extraction, quote checks, judging, cache and review routing.
- `pipeline/eval`: Synthetic verifier fixtures and a reusable precision/recall scorer.
- `db/migrations`: Ordered PostgreSQL schema, RLS and service-only ingestion RPC.

## Preview

![Buyout Radar research workspace](docs/screenshots/radar-desktop.png)

## Features

Radar ranking, search, sector filters, saved research and editable Buy Box. Company histories, quality of earnings, working capital, debt capacity, stress case, live five-year LBO, return attribution, two sensitivity grids, hurdle solver, promoter lens, rule-based bear case, private notes, scenario links and Excel export.

Press **Ctrl K** or **⌘ K** to search by company or ticker. **Enter** opens the only match and **Escape** clears the search. Choose a model status to isolate funded cases, funding shortfalls or incomplete evidence. Select a research signal to see how a company compares with your Buy Box thresholds. The underwriting controls show the IRR change from the base case. Hurdle requirements show the maximum entry price supported by the scenario when a funded solution exists.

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

The official filing pilot records 30 reported revenue/PAT observations across seven original company PDFs. Source inspection exposes original units, PDF/printed pages, checked dates and SHA-256 fingerprints. Save a pilot company, track diligence, write notes, export sourced facts or print a private memo. Pilot research participates in the existing backup and restore system. Read the [release and verification notes](docs/analyst-pilot-release.md).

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

Create and review a [pinned evidence receipt](docs/research-evidence-comparison.md) to detect source or fiscal-year drift before model use. The reviewer reports what was matched and why the historical inputs are blocked; it does not infer a complete underwriting model from two metrics.

## Sourcing signals

Open /signals for a [point-in-time sourcing simulation](docs/sourcing-signals.md). Its fictional watchlist ranks recent evidence, explains each trigger and separates unresolved conflicts from the triage queue. It does not find live deals or contact companies.

## Product boundaries

No real 500-company database, manually verified LBO, 20-company human answer key, customer outreach or market-data license is claimed. V2 comparable deals, alerts, SEC filings and dedicated PDF one-pagers remain roadmap. Browser-printable private research memos are available. Financial assumptions are research scenarios. Notes are local to one browser; no multi-user authentication is implied.

## License

Code: MIT. Sentient font files retain their ITF Free Font License. See `apps/web/public/fonts/README.md`.
