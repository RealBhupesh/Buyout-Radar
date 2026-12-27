# Delivery scope and research status

## Software delivered

- Next.js Radar, company research workbench, saved research and methodology.
- Pure TypeScript finance engine and independent accounting regressions.
- Formula-driven Excel model, history, evidence, bridge and sensitivity snapshots.
- Groq 20B/120B extraction adapter, verification, judge routing and content cache.
- Filing manifest fetcher, explicit-context XBRL parser and transactional Supabase writer.
- Dedicated Supabase schema with public publication gates, private review queue and owner-scoped memo policies.
- Synthetic 50-company universe in two sectors. Sample notes and incomplete-data cases are explicitly marked.

## Real universe, funnel and evaluation (November 2026)

- Radar now defaults to listed Indian companies built from issuer annual-report PDFs (`pipeline/universe`). Exchange XBRL APIs refuse automated requests, so figures were entered from PDFs by AI agents and each one is published only if it is found on the PDF page it cites. Balance-sheet totals and the cash roll-forward must reconcile, a zero promoter pledge needs the quoted statement, and EBITDA excludes printed exceptional items. Held companies and their reasons are listed on the methodology page. The fictional universe moved to `/demo`.
- A sourcing funnel on Radar shows where each company leaves: data, size, quality, existing debt, price for a 20% IRR, or no control seller. Each row shows the equity price that earns the hurdle against market value.
- `npm run eval:real` scores note extraction against a hand-labelled answer key on eight held-out real annual reports. **The key is not labelled yet, so no real-world accuracy is claimed.**
- `/tour` presents the four proofs a reviewer should see first.

## Analysis layer

Shown on each company's **Deal analysis** tab and served by the API; the hurdle price also drives Radar's funnel and the Shanthi verdict. Exit-year returns, hurdle entry price, EBITDA headroom, named cases, per-year net leverage and debt service cover, a repricing of each scenario at market plus a control premium, open-offer and delisting arithmetic, historical quality metrics and a screening score. Served by `GET /api/companies/{id}/analysis`; see the [analysis API](analysis-api.md). **One-page PDF** on the company page puts one scenario on a single A4 page with its assumptions and latest-year citations. The takeover thresholds and score weights are unreviewed simplifications.

## Changes between fiscal years

Each company's **Changes** tab compares any two fiscal years on record: line items, an EBITDA bridge, a net debt movement and flags from fixed thresholds. It compares years within one published dataset. It does not compare two versions of a dataset, so restated or corrected figures are not detected and that item stays on the roadmap below. The flag thresholds are unreviewed simplifications; see the [methodology](methodology.md#changes-between-two-years).

## Browser-local workflow extension

Ten additions: company comparison, named screening presets, full filtered CSV export, saved scenario library, scenario comparison, editable diligence checklists, research stages, dated next actions, printable research memos and versioned research backup/restore. Existing storage keys remain compatible. These tools do not add account sync, server writes, reminders or external data feeds. Browser printing can save a private memo as PDF. The generated one-page PDF is separate: the server builds it from the model and never includes private notes.

## Research still required before Gate 1

The software cannot truthfully perform a human's learning track, oral explanation, licensing review or independent financial labeling. These are not marked complete:

- Select a real pilot and obtain five annual reports and quarterly results with reuse permission.
- Independently build and review its LBO and all normalization references.
- Complete the 20-company human answer key and measure actual model extraction precision and recall.
- Verify official mappings and data rights for a 50-company live pilot, then widen toward 500.
- Validate leverage, interest, hurdle and tax assumptions with qualified practitioners.
- Replace demonstration memos with five real investment memos and three independently reviewed pass decisions.
- Run outreach and Gate 1/Gate 2 interviews. No messages have been sent.

## Roadmap

V2 is excluded from this v1 release: comparable-deal feeds, quarter alert infrastructure, version-to-version financial diffs (comparing two versions of the dataset, not two fiscal years) and US SEC company coverage. Scenario assumption links are implemented because they directly support reviewing a model. They never share private notes.

## Live services

Database: dedicated Buyout Radar project in Mumbai, RealBhupesh's Org. Default publication contains only synthetic companies. Groq requires the user's API key, configured privately; no paid extraction run has been performed. Deployment details and verified release checks are recorded separately in the release report.
