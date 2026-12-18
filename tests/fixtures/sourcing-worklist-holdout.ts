/** Invented events only. The oracle is a labeled fixture, not a ranking model. */
import { createHash } from "node:crypto";
import {
  rankSourcingSignals,
  type SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";

export const PRIOR_AS_OF = "2027-01-15T12:00:00.000Z";
export const CURRENT_AS_OF = "2027-01-16T12:00:00.000Z";
export const DAY = 86_400_000;
export const LOOKBACK_DAYS = 90;
const digest = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");

export function holdoutSignal(
  companyId: string,
  eventId: string,
  patch: Partial<SourcingSignal> = {},
): SourcingSignal {
  return {
    companyId,
    eventId,
    kind: "strategic-review",
    eventOn: "2026-12-22T08:00:00.000Z",
    publishedOn: "2027-01-08T10:00:00.000Z",
    availableOn: "2027-01-08T12:00:00.000Z",
    evidence: {
      kind: "primary",
      sourceId: companyId + "-notice",
      sha256: digest("fictional-document:" + companyId + ":" + eventId),
      title: "Reserved fictional issuer documentation",
      locator: "Decision notice • section 1",
      url: null,
    },
    ...patch,
  };
}

export const unchanged = holdoutSignal("fictional-steady", "annual-review", {
  eventOn: "2026-12-22T12:00:00.000Z",
});
export const changed = holdoutSignal("fictional-updated", "same-review");
export const missing = holdoutSignal("fictional-missing", "quiet-issuer");
export const ambiguous = holdoutSignal("fictional-ambiguous", "disputed");
export const archived = holdoutSignal("fictional-aging", "near-lookback", {
  eventOn: new Date(
    Date.parse(PRIOR_AS_OF) - LOOKBACK_DAYS * DAY,
  ).toISOString(),
});
export const late = holdoutSignal("fictional-late", "embargoed-review", {
  availableOn: "2027-01-15T12:00:00.001Z",
});
export const yearPinned = holdoutSignal("fictional-year", "year-boundary", {
  eventOn: "2026-12-31T08:00:00.000Z",
});
export const aliasOriginal = holdoutSignal(
  "fictional-alias",
  "original-review",
);
export const aliasRenamed: SourcingSignal = {
  ...aliasOriginal,
  eventId: "renamed-bargain",
  evidence: {
    ...aliasOriginal.evidence,
    locator: aliasOriginal.evidence.locator.toUpperCase(),
  },
};
export const secondAnchor = holdoutSignal(
  "fictional-alias",
  "genuine-new-event",
  {
    kind: "refinancing",
    eventOn: "2027-01-07T08:00:00.000Z",
    evidence: {
      ...aliasOriginal.evidence,
      locator: "Decision notice • section 2",
    },
  },
);
export const changedAnchor: SourcingSignal = {
  ...changed,
  evidence: {
    ...changed.evidence,
    sha256: digest("fictional updated excerpt"),
    locator: "Approved correction, section 4",
  },
};
export const ambiguousCorrection: SourcingSignal = {
  ...ambiguous,
  kind: "divestiture",
  evidence: {
    ...ambiguous.evidence,
    sha256: digest("fictional competing witness"),
  },
};
export const wrongYear: SourcingSignal = {
  ...yearPinned,
  // The same underlying anchor cannot prove continuity of a changed occurrence.
  // Both dates precede publication and fit the lookback; intake alone will admit it.
  eventOn: "2027-01-01T08:00:00.000Z",
};
export const replayedWitness: SourcingSignal = {
  ...unchanged,
  availableOn: "2027-01-16T08:30:00.000Z",
};
export const unsupportedWithdrawal = {
  ...missing,
  kind: "withdrawn",
  evidence: {
    ...missing.evidence,
    sha256: digest("fictional explicit classification not supported"),
  },
};

export const PRIOR_ROWS = [
  unchanged,
  changed,
  missing,
  ambiguous,
  archived,
  late,
  yearPinned,
  aliasOriginal,
];
export const CURRENT_ROWS = [
  unchanged,
  replayedWitness,
  changedAnchor,
  ambiguous,
  ambiguousCorrection,
  archived,
  late,
  wrongYear,
  aliasRenamed,
  secondAnchor,
];

export function holdoutReports() {
  return {
    prior: rankSourcingSignals(PRIOR_AS_OF, PRIOR_ROWS, {
      lookbackDays: LOOKBACK_DAYS,
      limit: 100,
    }),
    current: rankSourcingSignals(CURRENT_AS_OF, CURRENT_ROWS, {
      lookbackDays: LOOKBACK_DAYS,
      limit: 100,
    }),
  };
}

export const HOLDOUT_EXPECTATIONS = [
  {
    key: "fictional-steady/annual-review",
    observation: "stable evidence",
    interpretation:
      "Historical replay with one later observation is not fresh evidence.",
  },
  {
    key: "fictional-updated/same-review",
    observation: "changed evidence",
    interpretation:
      "Changed digest and locator are new evidence about the same event, not a new event.",
  },
  {
    key: "fictional-ambiguous/disputed",
    observation: "held for review",
    interpretation:
      "The visible competing event kind prevents silent removal or replacement.",
  },
  {
    key: "fictional-aging/near-lookback",
    observation: "outside lookback",
    interpretation: "An aged-out signal is not a withdrawal.",
  },
  {
    key: "fictional-missing/quiet-issuer",
    observation: "not reobserved",
    interpretation:
      "Even a complete packet describes its own coverage, not a seller's actual intentions.",
  },
  {
    key: "fictional-late/embargoed-review",
    observation: "newly available",
    interpretation:
      "Exactly one millisecond past the prior cutoff first becomes eligible in current scope.",
  },
  {
    key: "fictional-year/year-boundary",
    observation: "identity date drift",
    interpretation:
      "An identical evidence anchor with a different event year must not pass as unchanged.",
  },
  {
    key: "fictional-alias/renamed-bargain",
    observation: "possible alias",
    interpretation:
      "Canonical locator and digest match an earlier event; renaming must not invent a fresh signal.",
  },
  {
    key: "fictional-alias/genuine-new-event",
    observation: "new distinct anchor",
    interpretation:
      "Source-document reuse at a different locator is not itself evidence reuse.",
  },
] as const;
