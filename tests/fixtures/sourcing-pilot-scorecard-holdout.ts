import { createHash } from "node:crypto";
import type { SourcingKind } from "../../packages/engine/src/sourcing.ts";

/** All labels, organizations, dates and source content are invented. */
export const PILOT_HOST = "pilot.example.invalid";
export const PILOT_SCOPE = "fictional-pilot-scorecard";
export const PRIOR = "2027-02-01T12:00:00.000Z";
export const CUTOFF = "2027-02-02T12:00:00.000Z";
export const DAY = 86_400_000;
export const REVIEW_BUDGET = 5;
export const RAW_ONLY_SENTINEL =
  "fictional source text only; no price, sale, or endorsement";
export const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

export type Row = {
  issuer: string;
  event: string;
  source: string;
  kind: SourcingKind;
  eventOn: string;
  publishedOn: string;
  availableOn: string;
  primary: boolean;
  locator: string;
  excerpt: string;
  invalidPin?: boolean;
};
export type Expected =
  | "ready"
  | "historical-only"
  | "insufficient-current-evidence"
  | "not-selected"
  | "not-visible-at-cutoff"
  | "demo-mode-no-go";
export type Label = {
  fact: Row;
  disposition: Expected;
  rationale: string;
  decision: "watch" | "review" | "pass" | "stale-watch" | "foreign-watch";
  witnesses?: readonly Row[];
  comparisonExpected?: string;
};
export type Cohort = {
  id: string;
  mode: "synthetic" | "filing";
  prior: readonly Row[];
  current: readonly Row[];
  labels: readonly Label[];
};

export const eventKey = (r: Row) => r.issuer + "/" + r.event;

function note(
  issuer: string,
  event: string,
  suffix: string,
  patch: Partial<Row> = {},
): Row {
  const source = issuer + "-" + suffix;
  return {
    issuer,
    event,
    source,
    kind: "strategic-review",
    eventOn: "2027-01-21T10:00:00.000Z",
    publishedOn: "2027-01-22T10:00:00.000Z",
    availableOn: "2027-01-22T12:15:00.000Z",
    primary: true,
    locator: "Invented notice / exact section " + suffix,
    excerpt: RAW_ONLY_SENTINEL + " [" + source + "]",
    ...patch,
  };
}

const revisedBefore = note("fictional-revision", "one-review", "before");
const revised = note("fictional-revision", "one-review", "revised", {
  availableOn: "2027-02-02T10:00:00.000Z",
});
const sameInstantCorroboration = note(
  "fictional-revision",
  "one-review",
  "secondary",
  {
    publishedOn: "2027-02-02T11:55:00.000Z",
    availableOn: CUTOFF,
    primary: false,
  },
);
const regular = note("fictional-steady", "same-notice", "anchor", {
  kind: "management-transition",
});
const presentAfterCutoff = note("fictional-tick", "available-next", "new", {
  kind: "ownership-change",
  eventOn: "2027-02-01T10:00:00.000Z",
  publishedOn: "2027-02-01T11:59:00.000Z",
  availableOn: "2027-02-01T12:00:00.001Z",
});
const future = note("fictional-embargo", "still-future", "edge", {
  eventOn: "2027-02-02T10:00:00.000Z",
  publishedOn: "2027-02-02T11:00:00.000Z",
  availableOn: "2027-02-02T12:00:00.001Z",
});
const reviewed = note("fictional-recheck", "prior-review", "pinned");
const oldDisagreement = note("fictional-recheck", "prior-review", "competing", {
  kind: "divestiture",
});
const crossed = note("fictional-alias", "first-identifier", "same-anchor", {
  eventOn: "2027-02-01T10:00:00.000Z",
  publishedOn: "2027-02-01T10:01:00.000Z",
  availableOn: "2027-02-01T11:59:00.000Z",
});
const relabeled = { ...crossed, event: "pretend-new-identifier" };
const passed = note("fictional-pass", "recent-non-priority", "latest", {
  eventOn: "2027-02-02T11:50:00.000Z",
  publishedOn: "2027-02-02T11:51:00.000Z",
  availableOn: "2027-02-02T11:52:00.000Z",
});
const secondary = note("fictional-secondary", "find-primary", "notes", {
  primary: false,
  eventOn: "2027-02-02T08:00:00.000Z",
  publishedOn: "2027-02-02T09:00:00.000Z",
  availableOn: "2027-02-02T09:05:00.000Z",
});
const quiet = note("fictional-no-update", "prior-only", "archive");
const aged = note("fictional-aged", "lookback-timeout", "archive", {
  eventOn: new Date(Date.parse(PRIOR) - 90 * DAY).toISOString(),
  publishedOn: "2026-11-05T08:00:00.000Z",
  availableOn: "2026-11-05T09:00:00.000Z",
});
const staleChoice = note("fictional-old-pin", "watch-old-snapshot", "memo");
const foreignChoice = note(
  "fictional-other-scope",
  "decision-from-elsewhere",
  "memo",
);

const clearPrior = [
  revisedBefore,
  regular,
  presentAfterCutoff,
  reviewed,
  oldDisagreement,
  crossed,
  quiet,
  aged,
  staleChoice,
  foreignChoice,
];
const clearCurrent = [
  revised,
  sameInstantCorroboration,
  regular,
  presentAfterCutoff,
  reviewed,
  reviewed,
  relabeled,
  passed,
  secondary,
  future,
  aged,
  staleChoice,
  foreignChoice,
];

export const normal: Cohort = {
  id: "complete-pair",
  mode: "synthetic",
  prior: clearPrior,
  current: clearCurrent,
  labels: [
    {
      fact: revised,
      disposition: "ready",
      decision: "watch",
      witnesses: [revised, sameInstantCorroboration],
      comparisonExpected: "material-change",
      rationale: "Current revised notice, exact saved witness.",
    },
    {
      fact: regular,
      disposition: "ready",
      decision: "watch",
      witnesses: [regular],
      comparisonExpected: "same-visible-evidence",
      rationale: "Intact current evidence, even if the rank is low.",
    },
    {
      fact: presentAfterCutoff,
      disposition: "ready",
      decision: "watch",
      witnesses: [presentAfterCutoff],
      comparisonExpected: "first-seen-in-snapshot",
      rationale:
        "Available 1 ms after the earlier cutoff; genuinely newly visible here.",
    },
    {
      fact: reviewed,
      disposition: "ready",
      decision: "watch",
      witnesses: [reviewed],
      comparisonExpected: "previously-in-review",
      rationale:
        "Appears after prior review, not independently confirmed; duplicate report counts once.",
    },
    {
      fact: relabeled,
      comparisonExpected: "cross-snapshot-evidence-alias",
      disposition: "not-selected",
      decision: "watch",
      rationale: "Same anchor relabeled across snapshots; review only.",
    },
    {
      fact: passed,
      disposition: "not-selected",
      decision: "pass",
      rationale: "Very recent but explicitly passed in this fixture.",
    },
    {
      fact: secondary,
      disposition: "not-selected",
      decision: "review",
      rationale:
        "Pilot operator declined to watch until the primary source is found.",
    },
    {
      fact: future,
      disposition: "not-visible-at-cutoff",
      decision: "watch",
      rationale: "One millisecond after the current cutoff; no hindsight.",
    },
    {
      fact: quiet,
      comparisonExpected: "not-found-in-current-window",
      disposition: "historical-only",
      decision: "watch",
      rationale: "Not reobserved, not withdrawn.",
    },
    {
      fact: aged,
      comparisonExpected: "aged-out",
      disposition: "historical-only",
      decision: "watch",
      rationale: "Aged outside the lookback, not withdrawn.",
    },
    {
      fact: staleChoice,
      disposition: "not-selected",
      decision: "stale-watch",
      rationale: "Decision references prior snapshot only.",
    },
    {
      fact: foreignChoice,
      disposition: "not-selected",
      decision: "foreign-watch",
      rationale: "Decision references a different scope.",
    },
  ],
};

const capStart = note("fictional-cap", "source-cap", "prior");
const capped = Array.from({ length: 7 }, (_, i) =>
  note("fictional-cap", "source-cap", "witness-" + i),
);
const cleanStart = note("fictional-kept", "stable-diligence", "prior");
const cleanNext = note("fictional-kept", "stable-diligence", "new", {
  availableOn: "2027-02-02T10:10:00.000Z",
});
const disappeared = note(
  "fictional-incomplete",
  "cannot-infer-absence",
  "earlier",
);
const invalidPrior = note(
  "fictional-bad-pin",
  "quarantined-witness",
  "earlier",
  { invalidPin: true },
);
const wronglyPinnedCurrent = note(
  "fictional-bad-pin",
  "quarantined-witness",
  "later",
  { invalidPin: true },
);
const newFromPartialPrior = note(
  "fictional-prior-gap",
  "maybe-already-known",
  "later",
);
export const bounded: Cohort = {
  id: "bounded-and-partial",
  mode: "synthetic",
  prior: [capStart, cleanStart, disappeared, invalidPrior],
  current: [...capped, cleanNext, wronglyPinnedCurrent, newFromPartialPrior],
  labels: [
    {
      fact: capped[0],
      disposition: "insufficient-current-evidence",
      decision: "watch",
      rationale:
        "Seven known witnesses, only six retained; no complete citation list.",
    },
    {
      fact: cleanNext,
      disposition: "ready",
      decision: "watch",
      witnesses: [cleanNext],
      rationale:
        "This selected event has complete current references; review scope still partial.",
    },
    {
      fact: disappeared,
      comparisonExpected: "current-coverage-limited",
      disposition: "not-selected",
      decision: "watch",
      rationale: "Incomplete current slice cannot establish absence.",
    },
    {
      fact: wronglyPinnedCurrent,
      disposition: "not-selected",
      decision: "watch",
      rationale: "Source digest failed admission.",
    },
    {
      fact: newFromPartialPrior,
      comparisonExpected: "prior-coverage-limited",
      disposition: "not-selected",
      decision: "watch",
      rationale: "Partial prior slice cannot establish novelty.",
    },
  ],
};

export const filingProbe: Cohort = {
  id: "filing-mode-no-go",
  mode: "filing",
  prior: [revisedBefore],
  current: [revised],
  labels: [
    {
      fact: revised,
      disposition: "demo-mode-no-go",
      decision: "watch",
      rationale:
        "Well-formed filing-mode artifact is not allowed into the public synthetic pilot.",
    },
  ],
};

export const COHORTS = [normal, bounded, filingProbe] as const;

export function packet(
  asOf: string,
  rows: readonly Row[],
  mode: Cohort["mode"],
) {
  const sources = [...new Map(rows.map((r) => [r.source, r])).values()];
  return {
    schemaVersion: 1,
    mode,
    asOf,
    lookbackDays: 90,
    sources: sources.map((r) => ({
      sourceId: r.source,
      kind: r.primary ? "primary" : "secondary",
      title: "Invented " + r.source,
      url:
        mode === "filing"
          ? "https://" + PILOT_HOST + "/fictional/" + r.source
          : null,
      excerpt: r.excerpt,
      sha256: sha(r.invalidPin ? r.excerpt + "wrong-pin" : r.excerpt),
      publishedOn: r.publishedOn,
    })),
    observations: rows.map((r) => ({
      companyId: r.issuer,
      eventId: r.event,
      kind: r.kind,
      eventOn: r.eventOn,
      availableOn: r.availableOn,
      sourceId: r.source,
      locator: r.locator,
    })),
  };
}
