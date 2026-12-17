# Focused public-company research parser: next slice

The next source-admission slice produces reviewable drafts from approved issuer
press/IR HTML and official filing tables. It does not replace the offline
packet intake or claim that parsed prose proves a real opportunity.

1. Start offline with versioned input fixtures and exact expected extraction.
   Keep the source URL, title, original content fingerprint, fetched and
   published times as distinct fields, exact locator, observed table values
   and explicit warnings. Make unfamiliar layouts and conflicting source cells
   reviewable, not guessed. No executable content is run.
2. Pass only reviewed, bounded drafts to the existing owner-supplied packet
   and snapshot inbox. Keep reported facts, operator labels, and sourced event
   classification separate. Reject a missing or ambiguous publication time
   when the destination policy requires a precise instant; don't invent one.
3. Add an opt-in named-source fetch path only for configured, approved public
   sources. Use exact public host/source policy, robots checks, finite body
   and time budgets and fixed concurrency. Reject redirects by default; no
   arbitrary URLs, credentials, scripts, headless automation, paywalls or
   anti-bot evasion. Tests use local fixtures, not live scraping.
4. Keep any actual hosted feed, producer approval, credentials, permissions
   and runtime integrations under owner control. This roadmap does not
   activate collection, publication, outreach, or financial action.

A future real regression will reconcile different representations of the same
filing, preserving the exact fiscal scope, source locators, rounding differences
and dates. Do not deduplicate distinct reporting periods or turn a press-summary
difference into an edited reported value.
