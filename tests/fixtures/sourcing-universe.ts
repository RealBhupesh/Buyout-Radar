import { createHash } from "node:crypto";

export const AS_OF = "2026-12-17";
export const NEXT_AS_OF = "2026-12-18";
export const FIRST_TRIAGE_DAY = "2026-12-12";
export const LOOKBACK_DAYS = 30;

type Kind =
  "strategic-review" | "divestiture" | "ownership-change" | "refinancing";

/** All names, dates and provenance are fixtures; hashes are synthetic labels. */
export function signal(
  companyId: string,
  eventId: string,
  kind: Kind,
  eventOn: string,
  publishedOn: string,
  availableOn: string,
  sourceId: string,
  evidenceKind: "primary" | "secondary" = "primary",
) {
  return {
    companyId,
    eventId,
    kind,
    eventOn,
    publishedOn,
    availableOn,
    evidence: {
      kind: evidenceKind,
      sourceId,
      title: "Synthetic exercise: " + sourceId,
      sha256: createHash("sha256")
        .update("fixture-v1:" + sourceId)
        .digest("hex"),
      locator: "fixture page 2, event notice",
      url: null as string | null,
    },
  };
}

const edge = signal(
  "fixture-z-edge",
  "asset-separation",
  "divestiture",
  "2026-12-12",
  "2026-12-12",
  "2026-12-12",
  "edge-original",
);
const old = signal(
  "fixture-a-archived",
  "old-plan",
  "strategic-review",
  "2026-09-12",
  "2026-09-13",
  "2026-09-13",
  "archive-original",
);
const conflict = signal(
  "fixture-b-doubled",
  "shared-key",
  "strategic-review",
  "2026-12-12",
  "2026-12-12",
  "2026-12-12",
  "conflict-notice-a",
);
const north = signal(
  "fixture-z-north",
  "control-filing",
  "ownership-change",
  "2026-12-15",
  "2026-12-16",
  "2026-12-16",
  "north-control-original",
);

export const universe = [
  // Research-worthy as of the freeze, with one legitimately separate witness.
  edge,
  { ...edge },
  { ...edge, publishedOn: "2026-12-17", availableOn: "2026-12-17" },
  signal(
    edge.companyId,
    edge.eventId,
    edge.kind,
    edge.eventOn,
    "2026-12-15",
    "2026-12-15",
    "edge-secondary",
    "secondary",
  ),
  signal(
    "fixture-z-eddy",
    "board-mandate",
    "strategic-review",
    "2026-12-13",
    "2026-12-14",
    "2026-12-14",
    "eddy-original",
  ),
  north,
  signal(
    "fixture-z-wheel",
    "debt-process",
    "refinancing",
    "2026-12-16",
    "2026-12-17",
    "2026-12-17",
    "wheel-debt-original",
  ),

  // Archived content with fresh inventory timestamps is not a fresh event.
  old,
  { ...old, publishedOn: "2026-12-12", availableOn: "2026-12-12" },
  { ...old, publishedOn: "2026-12-17", availableOn: "2026-12-17" },

  // Two primary witnesses disagree on the identity keyed to one event.
  conflict,
  signal(
    conflict.companyId,
    conflict.eventId,
    "ownership-change",
    "2026-12-11",
    "2026-12-12",
    "2026-12-12",
    "conflict-notice-b",
  ),
  { ...conflict, publishedOn: "2026-12-17", availableOn: "2026-12-17" },

  // Published earlier, but the reviewer could not see the allowed witness yet.
  signal(
    "fixture-z-gasket",
    "late-release",
    "divestiture",
    "2026-12-15",
    "2026-12-16",
    "2026-12-18",
    "gasket-released-later",
  ),
  // A conflicting future receipt must not change the historical snapshot.
  signal(
    north.companyId,
    north.eventId,
    "divestiture",
    north.eventOn,
    "2026-12-18",
    "2026-12-18",
    "north-future-conflict",
  ),
  signal(
    "fixture-future-all",
    "future-disclosure",
    "strategic-review",
    "2026-12-20",
    "2026-12-20",
    "2026-12-20",
    "future-disclosure",
  ),

  // Unsupported evidence, invalid chronology and reported-only controls.
  ...[
    ["fixture-c-unverified-early", "2026-12-12"],
    ["fixture-c-unverified-later", "2026-12-14"],
  ].map(([companyId, day]) => {
    const row = signal(
      companyId,
      "unsupported",
      "strategic-review",
      day,
      day,
      day,
      companyId,
    );
    return { ...row, evidence: { ...row.evidence, sha256: "not-a-sha256" } };
  }),
  (() => {
    const row = signal(
      "fixture-d-wrong-mode",
      "unapproved-witness",
      "divestiture",
      "2026-12-17",
      "2026-12-17",
      "2026-12-17",
      "not-a-synthetic-url",
    );
    return {
      ...row,
      evidence: {
        ...row.evidence,
        url: "https://example.invalid/fictional-fixture.pdf",
      },
    };
  })(),
  signal(
    "fixture-e-impossible-order",
    "inconsistent-dates",
    "ownership-change",
    "2026-12-17",
    "2026-12-16",
    "2026-12-17",
    "wrong-date-order",
  ),
  signal(
    "fixture-f-bad-date",
    "calendar-trap",
    "strategic-review",
    "2026-02-29",
    "2026-12-17",
    "2026-12-17",
    "invalid-date",
  ),
  signal(
    "fixture-g-rumour",
    "unconfirmed-plan",
    "divestiture",
    "2026-12-17",
    "2026-12-17",
    "2026-12-17",
    "secondary-only",
    "secondary",
  ),
];

/** Frozen editorial relevance labels, independent of the engine's rank. */
export const expected = [
  {
    companyId: "fixture-z-edge",
    eventId: "asset-separation",
    readyOn: "2026-12-12",
  },
  {
    companyId: "fixture-z-eddy",
    eventId: "board-mandate",
    readyOn: "2026-12-14",
  },
  {
    companyId: "fixture-z-north",
    eventId: "control-filing",
    readyOn: "2026-12-16",
  },
  {
    companyId: "fixture-z-wheel",
    eventId: "debt-process",
    readyOn: "2026-12-17",
  },
] as const;

/** Known later relevant opportunity, deliberately excluded from as-of recall. */
export const futureRelevant = {
  companyId: "fixture-z-gasket",
  eventId: "late-release",
  readyOn: "2026-12-18",
} as const;
