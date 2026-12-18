# Offline sourcing signals

The sourcing view helps a PE analyst choose which evidence to inspect first:
a strategic review, possible divestiture, ownership change, refinancing or a
management transition. It is a review queue, not a recommendation, live market
feed, transaction decision, or automated contact workflow.

## Try a point-in-time snapshot

Open /signals in the local web workspace. The sample uses a fixed cutoff of
17 December 2026 at 09:00 UTC; every company, event and source exhibit is
fictional. No access to Supabase, source URLs, provider accounts or APIs is
needed. The label at the top of the page is persistent.

- Kestrel's simulated board notice is a primary-source strategic review.
  Re-observing the same notice cannot turn it into a fresh second opportunity.
- Harbor has a secondary-only divestiture report with no issuer confirmation.
  Cedar's management transition is not evidence of a sale.
- Quarry's reports disagree on the same capital event, so they need human
  review instead of a ranking. The future Redwood record and the stale Avocet
  notice are unavailable to ranking at the configured cutoff.

A source card shows the fictional document title, location, first availability,
publication date, and SHA-256 of its exact stored excerpt. The score orders this
review queue by the declared rules; it is not a prediction of deal returns,
deal availability, or investment merit.

For operator-held source excerpts and timestamped event rows, use the separate\n[offline packet CLI](sourcing-packet.md). It never replaces the fixed public demo.\n
\nSee [offline performance evidence](sourcing-performance.md) for fixed-fixture\nbenchmarks and their limits.\n

For repeated snapshots and explicit review choices, see the [offline inbox](sourcing-inbox.md).
