import { createHash } from "node:crypto";

// One end-to-end smoke pair. It intentionally uses separate synthetic examples
// from the public experience and the engine holdout.
export const earlierCutoff = "2026-12-17T09:00:00Z";
export const laterCutoff = "2026-12-18T09:00:00Z";
const reportedEvent = "2026-12-16T09:00:00Z";
const firstRead = "2026-12-16T12:00:00Z";
const secondRead = "2026-12-18T08:00:00Z";

function exhibit(
  sourceId: string,
  kind: "primary" | "secondary",
  publishedOn: string,
  excerpt: string,
) {
  return {
    sourceId,
    kind,
    title: "Fictional exhibit " + sourceId,
    url: null,
    excerpt,
    sha256: createHash("sha256").update(excerpt).digest("hex"),
    publishedOn,
  };
}

function observation(
  companyId: string,
  kind: "strategic-review" | "divestiture" | "ownership-change" | "refinancing",
  source: ReturnType<typeof exhibit>,
  eventOn = reportedEvent,
) {
  return {
    companyId,
    eventId: companyId + "-event",
    kind,
    eventOn,
    availableOn: source.publishedOn,
    sourceId: source.sourceId,
    locator: "Fixture exhibit A, page 1",
  };
}

export const releaseSources = {
  stable: exhibit("elm-review", "primary", firstRead, "Elm review fixture."),
  missing: exhibit("ash-review", "primary", firstRead, "Ash review fixture."),
  early: exhibit("kite-report", "secondary", firstRead, "Kite trade fixture."),
  late: exhibit("kite-notice", "primary", secondRead, "Kite issuer fixture."),
  new: exhibit("pine-notice", "primary", secondRead, "Pine review fixture."),
  disputeA: exhibit(
    "oak-notice",
    "primary",
    firstRead,
    "Oak ownership fixture.",
  ),
  disputeB: exhibit(
    "oak-trustee",
    "primary",
    secondRead,
    "Oak refinance fixture.",
  ),
};

export function inboxReleasePacket(later: boolean) {
  const sources = Object.values(releaseSources);
  const observations = [
    observation("stable-elm", "strategic-review", releaseSources.stable),
    observation("changed-kite", "divestiture", releaseSources.early),
    observation(
      "late-pine",
      "strategic-review",
      releaseSources.new,
      secondRead,
    ),
    observation("contested-oak", "ownership-change", releaseSources.disputeA),
    ...(later
      ? [
          observation("stable-elm", "strategic-review", releaseSources.stable),
          observation("changed-kite", "divestiture", releaseSources.late),
          observation("contested-oak", "refinancing", releaseSources.disputeB),
        ]
      : [
          observation(
            "missing-ash",
            "strategic-review",
            releaseSources.missing,
          ),
        ]),
  ];
  return {
    schemaVersion: 1,
    mode: "synthetic" as const,
    asOf: later ? laterCutoff : earlierCutoff,
    lookbackDays: 30,
    sources,
    observations,
  };
}
