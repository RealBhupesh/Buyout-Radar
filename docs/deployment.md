# Deployment and database runbook

Target GitHub repository: RealBhupesh/Buyout-Radar. Production branch: main. Target Vercel team: workbhupesh-7635s-projects. Next.js root directory: apps/web, source files outside root enabled. Root npm lockfile includes workspace dependencies. Build with `npm run build` in the app or `npm run build -w @buyout/web` from the root.

## Environment

- Leave `DATA_MODE` unset to serve the committed real universe (`apps/web/data/universe.json`); this is the intended production setting. `DATA_MODE=demo` serves the fictional fixtures and `DATA_MODE=supabase` reads published rows only. Any other value fails at startup rather than serving a different dataset. If the Vercel project still sets `DATA_MODE=demo`, remove it before showing the site.
- `SUPABASE_URL=https://rkozqqngurkjlofiihav.supabase.co`
- `SUPABASE_ANON_KEY`: publishable API key, provided privately to the host environment.
- `GROQ_API_KEY`: local pipeline only unless a private worker is introduced. The web app never calls Groq for public visitors.
- `SUPABASE_SERVICE_ROLE_KEY`: local ingestion and review commands only. Not needed by the public deployed site.

Do not commit local env files. The deploy does not need the service role key. Public database roles cannot mutate financials, adjustments, evaluations or review queue rows. Notes in the launch UI use browser storage; database memo ownership policies support a future authenticated sync flow.

## Database

Dedicated Mumbai project: `rkozqqngurkjlofiihav`, Buyout Radar, RealBhupesh's Org. Apply every file in `db/migrations` in numeric order, including the source-ownership and verified-provenance updates. Run `db/verify.sql` afterward. Only use the dedicated project. The seed generator writes explicit fictional company bundles; applying them again updates the same IDs. Never convert demo rows to verified by changing a label.

Migration 007 checks existing published verified rows for unresolved quality issues before it installs the publication constraint. The ingestion function rejects adjustment IDs already owned by another company and rolls back the bundle. CI applies all migrations to a disposable PostgreSQL instance and runs `db/verify.sql` and `db/test-ingestion.sql`.

The `review_queue` deliberately has RLS enabled with no public policy. Supabase may issue an informational notice; the intended behavior is complete public denial and service-only processing. Unused-index informational notices are expected on a new database. They are not a reason to remove foreign-key indexes before there is workload evidence.

## Release checks

Run typecheck, unit tests, fixture evaluation, production build and browser tests before pushing. Confirm `/api/health`, home, company, methodology, model POST and Excel download after deployment. Compare the remote branch SHA to the tested local commit. Keep the 100-commit history; do not squash it when merging or resetting this repository.

In Supabase mode, `/api/health` checks that the published research query is readable with the configured publishable key. It returns HTTP 503 when the check fails or exceeds three seconds. The public research APIs also return uncached JSON 503 responses if they cannot read the database. An available database can still have zero published records. The home page keeps its featured dossier and filing directory available during a database outage; it withholds screening results after a single bounded read (2.5 seconds on the home and saved-research pages, versus 8 seconds for the full data API). Saved Research keeps saved pilot profiles and browser-local backups available without pretending other saved records were loaded.

Run `PLAYWRIGHT_DB_OUTAGE=1 npm run test:e2e` after the build to verify the limited homepage, pilot-to-underwriting journey, and backup using an unreachable local database fixture instead of any deployed credentials.

## Database read cache

In Supabase mode each server process reuses a successful company read for up to 10 seconds. A published change, including unpublishing a company, can therefore take that long to appear, and pages may keep working for that long into an outage. Entries expire outright; expired data is never served. Failed reads and missing companies are not stored, and `/api/health` always queries the database.

Set `RESEARCH_CACHE_SECONDS` to change the limit (maximum 300). `0` or an invalid value turns the cache off. Processes do not share a cache, so two requests can briefly see different versions, and a cold start always reads the database. Demo mode does not use it.

Separately, pointing at, focusing or touching a company link loads that page before the click. The browser can reuse that copy for up to 30 seconds (`staleTimes.static` in `apps/web/next.config.ts`), on top of the server limit above. A reload always asks the server.

## Recovery

A DB outage produces a labelled limited state on the home and saved-research pages, never sample results substituted for the configured database. Retry the page after the database recovers. Revert a code regression with a normal Git revert, test, then push. For emergency traffic rollback, use Vercel's prior ready deployment. Data migrations are additive; take a backup before any future destructive schema change.
