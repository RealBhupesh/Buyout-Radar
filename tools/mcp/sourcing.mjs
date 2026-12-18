import { createHash } from "node:crypto";
import { z } from "zod/v4";
import fixture from "../../packages/engine/fixtures/sourcing-demo.json" with { type: "json" };
import { rankSourcingSignals } from "../../packages/engine/src/sourcing.ts";

const maxCandidates = 10;
const maxFixtureSignals = 64;
const text = (max) => z.string().min(1).max(max);
const date = z.union([z.iso.date(), z.iso.datetime()]);
const score = z.number().int().min(0).max(100);
const count = z.number().int().min(0).max(maxFixtureSignals);
const id = text(128);
const kind = z.enum([
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
]);
const evidenceRef = z.strictObject({
  kind: z.enum(["primary", "secondary"]),
  sourceId: id,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  title: text(240),
  locator: text(240),
  url: z.null(),
});
const evidence = evidenceRef.extend({
  publishedOn: date,
  availableOn: date,
});
const confidence = z.enum(["primary-source", "secondary-source-only"]);
const trigger = z.strictObject({
  dedupeKey: text(512),
  companyId: id,
  eventId: id,
  kind,
  eventOn: date,
  firstAvailableOn: date,
  ageDays: z.number().int().min(0).max(366),
  evidence: z.array(evidence).min(1).max(6),
  evidenceCount: count,
  confidence,
  score,
  components: z.strictObject({
    trigger: score,
    recency: score,
    evidence: score,
  }),
});
const candidate = z.strictObject({
  companyId: id,
  score,
  confidence,
  whyNow: z.array(text(500)).max(20),
  trigger,
  triggers: z.array(trigger).min(1).max(5),
  triggerCount: count,
});
const review = z.strictObject({
  dedupeKey: text(512),
  companyId: id,
  eventId: id,
  eventDates: z.array(date).max(maxFixtureSignals),
  eventKinds: z.array(kind).max(5),
  reason: z.enum(["conflicting-event-identity", "conflicting-evidence-alias"]),
  observations: z
    .array(
      z.strictObject({
        eventId: id,
        eventOn: date,
        kind,
        publishedOn: date,
        availableOn: date,
        evidence: evidenceRef,
      }),
    )
    .max(12),
});
const reportSchema = z.strictObject({
  status: z.literal("ok"),
  issue: z.null(),
  asOf: date,
  mode: z.literal("synthetic"),
  lookbackDays: z.number().int().min(1).max(366),
  candidates: z.array(candidate).max(maxCandidates),
  review: z.array(review).max(maxFixtureSignals),
  counts: z.strictObject({
    input: count,
    invalid: count,
    outOfScope: count,
    future: count,
    stale: count,
    duplicate: count,
    reportsCollapsed: count,
    reviews: count,
    eligibleEvents: count,
    eligibleCompanies: count,
  }),
  boundary: text(600),
});

function fixtureHashMatches(source) {
  const excerpts = fixture.sourceExcerpts;
  if (!excerpts || !Object.hasOwn(excerpts, source.sourceId)) return false;
  const excerpt = excerpts[source.sourceId];
  return (
    typeof excerpt === "string" &&
    excerpt.length <= 4096 &&
    createHash("sha256").update(excerpt, "utf8").digest("hex") === source.sha256
  );
}

const refusal = (message) => ({
  isError: true,
  content: [{ type: "text", text: message }],
});

export function registerSourcingTool(server) {
  server.registerTool(
    "list_sourcing_signals",
    {
      description:
        "Rank bundled fictional deal-sourcing signals at one fixed snapshot date. Show the evidence and why a signal is timely; no live lookup, outreach, or investment recommendation.",
      inputSchema: z.strictObject({
        limit: z.number().int().min(1).max(maxCandidates).optional(),
      }),
      outputSchema: reportSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ limit = 5 }) => {
      if (
        !Array.isArray(fixture.signals) ||
        fixture.signals.length > maxFixtureSignals
      ) {
        return refusal(
          "Bundled sourcing fixture exceeded the evidence boundary.",
        );
      }
      const result = rankSourcingSignals(fixture.asOf, fixture.signals, {
        mode: "synthetic",
        lookbackDays: fixture.lookbackDays,
        limit,
      });
      if (result.status !== "ok") {
        return refusal("Bundled sourcing fixture could not be evaluated.");
      }
      const safe = reportSchema.safeParse(result);
      if (!safe.success) {
        return refusal(
          "Bundled sourcing output did not meet the read-only contract.",
        );
      }
      const referenced = [
        ...safe.data.candidates.flatMap((item) =>
          [item.trigger, ...item.triggers].flatMap(
            (trigger) => trigger.evidence,
          ),
        ),
        ...safe.data.review.flatMap((item) =>
          item.observations.map((observation) => observation.evidence),
        ),
      ];
      if (!referenced.every(fixtureHashMatches)) {
        return refusal(
          "Bundled sourcing evidence did not match its pinned fingerprint.",
        );
      }
      return {
        structuredContent: safe.data,
        content: [{ type: "text", text: JSON.stringify(safe.data) }],
      };
    },
  );
}
