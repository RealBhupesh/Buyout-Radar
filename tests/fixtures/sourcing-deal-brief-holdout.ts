/** Invented analyst worklist. Numbers and events here do not describe a real issuer. */
import { createHash } from "node:crypto";
import type { SourcingKind } from "../../packages/engine/src/sourcing.ts";
import { prepareSourcingInbox } from "../../pipeline/sourcing/inbox.ts";
import {
  exportSourcingShortlist,
  type SourcingShortlistDecision,
} from "../../pipeline/sourcing/shortlist-export.ts";

export const SHA = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
export const SCOPE_ID = "fictional-controlled-sourcing-scope";
export const WRONG_SCOPE = "fictional-other-sourcing-scope";
export const MARKET_HOST = "issuer.example.invalid";
export const PRIOR_AS_OF = "2027-02-15T12:00:00.000Z";
export const CURRENT_AS_OF = "2027-02-16T12:00:00.000Z";
export const LATE_AVAILABILITY = "2027-02-15T12:00:00.001Z";
export const TEXT_NOT_FOR_BRIEF =
  "Invented note, not a claim: the speculative target price is 1777 fictional units, not a valuation; do not share this raw note.";
export const SAME_ISSUER = "fictional-spire";

type LocalFact = {
  companyId: string;
  eventId: string;
  sourceId: string;
  kind: SourcingKind;
  eventOn: string;
  publishedOn: string;
  availableOn: string;
  primary: boolean;
  locator: string;
  filingLocator: string;
  excerpt: string;
};

function record(
  companyId: string,
  eventId: string,
  qualifier: string,
  patch: Partial<LocalFact> = {},
): LocalFact {
  return {
    companyId,
    eventId,
    sourceId: companyId + "-" + qualifier,
    kind: "strategic-review",
    eventOn: "2027-01-10T10:15:00.000Z",
    publishedOn: "2027-01-10T14:30:00.000Z",
    availableOn: "2027-01-11T06:00:00.000Z",
    primary: true,
    locator: "Fictional notice / paragraph 2",
    filingLocator: "article paragraph 2",
    excerpt:
      "Invented evidence " +
      companyId +
      " " +
      qualifier +
      ", not an actual event.",
    ...patch,
  };
}

export const changedBefore = record(SAME_ISSUER, "operating-review", "prior", {
  locator: "Archived notice / §3",
  filingLocator: "PDF page 3 row 1",
});
export const revisedPrimary = record(
  SAME_ISSUER,
  "operating-review",
  "current",
  {
    publishedOn: "2027-02-12T11:40:00.000Z",
    availableOn: "2027-02-13T12:00:00.000Z",
    locator: "Revised notice / §6; appendix C",
    filingLocator: "PDF page 6, table 1, row 2, column 3",
    excerpt: TEXT_NOT_FOR_BRIEF,
  },
);
export const revisedSecondary = record(
  SAME_ISSUER,
  "operating-review",
  "secondary",
  {
    publishedOn: "2027-02-13T09:40:00.000Z",
    availableOn: "2027-02-14T08:00:00.000Z",
    primary: false,
    locator: "Fictional review summary / paragraph 4",
    filingLocator: "article paragraph 4",
  },
);
export const separatelyNew = record(
  SAME_ISSUER,
  "independent-refinancing",
  "finance",
  {
    kind: "refinancing",
    eventOn: "2027-02-15T08:00:00.000Z",
    publishedOn: "2027-02-15T11:55:00.000Z",
    availableOn: LATE_AVAILABILITY,
    locator: "Funding terms / footnote 1",
    filingLocator: "PDF page 5 row 1",
  },
);
export const missing = record(
  "fictional-old",
  "historical-review",
  "last-seen",
  {
    locator: "Old fictional notice / paragraph 6",
    filingLocator: "article paragraph 6",
  },
);
const lookbackMs = 90 * 86_400_000;
export const aged = record("fictional-aging", "time-limited", "book", {
  eventOn: new Date(Date.parse(PRIOR_AS_OF) - lookbackMs).toISOString(),
  publishedOn: "2026-11-18T10:30:00.000Z",
  availableOn: "2026-11-18T11:00:00.000Z",
});
export const conflict = record(
  "fictional-conflict",
  "ambiguous-issue",
  "early",
);
export const conflicting = record(
  "fictional-conflict",
  "ambiguous-issue",
  "later",
  {
    kind: "ownership-change",
    locator: "Competing category / section 8",
    filingLocator: "PDF page 8",
  },
);
export const aliasOriginal = record(
  "fictional-alias",
  "archived-review",
  "anchor",
  {
    locator: "Same exact fictional document / unnumbered section",
    filingLocator: "printed page 4",
  },
);
export const aliasRenamed: LocalFact = {
  ...aliasOriginal,
  eventId: "new-event-name",
  locator: aliasOriginal.locator.toLowerCase(),
};
export const stale = record(
  "fictional-stale-choice",
  "prior-watch-only",
  "signal",
);
export const foreign = record(
  "fictional-foreign-choice",
  "other-scope-watch",
  "signal",
);
export const pass = record("fictional-separated", "not-a-watch", "pass");
export const hearsay = record(
  "fictional-secondhand",
  "unconfirmed-notice",
  "secondhand",
  {
    primary: false,
    locator: "Secondhand note / line 5",
    filingLocator: "main paragraph 5",
  },
);
export const notPresentKey = "fictional-absent/unwatched-in-both";
export const key = (e: LocalFact) => e.companyId + "/" + e.eventId;
export const ALL_PRIOR: readonly LocalFact[] = [
  changedBefore,
  separatelyNew,
  missing,
  aged,
  conflict,
  aliasOriginal,
  stale,
  foreign,
  pass,
  hearsay,
];
export const ALL_CURRENT: readonly LocalFact[] = [
  revisedPrimary,
  revisedSecondary,
  separatelyNew,
  aged,
  conflict,
  conflicting,
  aliasRenamed,
  stale,
  foreign,
  pass,
  hearsay,
];

function packet(
  asOf: string,
  observations: readonly LocalFact[],
  mode: "synthetic" | "filing",
) {
  return {
    schemaVersion: 1,
    mode,
    asOf,
    lookbackDays: 90,
    sources: observations.map((p) => ({
      sourceId: p.sourceId,
      kind: p.primary ? "primary" : "secondary",
      title: "Fictional source record " + p.sourceId,
      url:
        mode === "filing"
          ? "https://" + MARKET_HOST + "/documents/" + p.sourceId
          : null,
      excerpt: p.excerpt,
      sha256: SHA(p.excerpt),
      publishedOn: p.publishedOn,
    })),
    observations: observations.map((p) => ({
      companyId: p.companyId,
      eventId: p.eventId,
      kind: p.kind,
      eventOn: p.eventOn,
      availableOn: p.availableOn,
      sourceId: p.sourceId,
      locator: mode === "filing" ? p.filingLocator : p.locator,
    })),
  };
}

export function holdout(
  mode: "synthetic" | "filing" = "synthetic",
  reverse = false,
) {
  const ordered = (facts: readonly LocalFact[]) =>
    reverse ? [...facts].reverse() : facts;
  const built = prepareSourcingInbox(
    {
      schemaVersion: 1,
      scopeId: SCOPE_ID,
      prior: {
        snapshotId: "fictional-prior-receipt",
        packet: packet(PRIOR_AS_OF, ordered(ALL_PRIOR), mode),
      },
      current: {
        snapshotId: "fictional-current-receipt",
        packet: packet(CURRENT_AS_OF, ordered(ALL_CURRENT), mode),
      },
    },
    { allowedHosts: [MARKET_HOST] },
  );
  if (built.status === "invalid-inbox" || built.comparison.status !== "ok") {
    throw new Error("Fictional shortlist fixture unexpectedly incomparable");
  }
  const comparison = built.comparison;
  const decision = (
    fact: LocalFact,
    pick: SourcingShortlistDecision["decision"] = "watch",
    scopeId = SCOPE_ID,
    snapshotId = built.current.snapshotId,
  ): SourcingShortlistDecision => ({
    dedupeKey: key(fact),
    scopeId,
    snapshotId,
    decision: pick,
  });
  const choices = [
    decision(revisedPrimary),
    decision(separatelyNew),
    decision(missing),
    decision(aged),
    decision(conflict),
    decision(aliasRenamed),
    decision(stale, "watch", SCOPE_ID, built.prior.snapshotId),
    decision(foreign, "watch", WRONG_SCOPE),
    decision(pass, "pass"),
    decision(hearsay),
  ];
  const exported = exportSourcingShortlist(
    reverse
      ? { ...comparison, rows: [...comparison.rows].reverse() }
      : comparison,
    reverse ? [...choices].reverse() : choices,
    { format: "json" },
  );
  if (exported.status !== "ok")
    throw new Error("Fictional export rejected: " + exported.issue);
  return {
    mode,
    comparison,
    choices,
    snapshotId: built.current.snapshotId,
    shortlistJson: exported.text,
    expectedShortlistSha256: SHA(exported.text),
    shortlist: JSON.parse(exported.text),
  };
}

/** One real comparison shape, with deliberately retained evidence count above the six-source display cap. */
export function boundedHoldout(clippedSide: "prior" | "current" = "current") {
  const issuer = "fictional-capped-sources";
  const eventId = "same-review";
  const original = record(issuer, eventId, "archive");
  const sightings = Array.from({ length: 7 }, (_, i) =>
    record(
      issuer,
      eventId,
      "new-doc-" + i,
      i === 0
        ? {
            primary: false,
            availableOn: "2027-01-10T15:00:00.000Z",
          }
        : {},
    ),
  );
  const built = prepareSourcingInbox({
    schemaVersion: 1,
    scopeId: SCOPE_ID,
    prior: {
      snapshotId: "bounded-old",
      packet: packet(
        PRIOR_AS_OF,
        clippedSide === "prior" ? sightings : [original],
        "synthetic",
      ),
    },
    current: {
      snapshotId: "bounded-new",
      packet: packet(
        CURRENT_AS_OF,
        clippedSide === "current" ? sightings : [original],
        "synthetic",
      ),
    },
  });
  if (built.status === "invalid-inbox" || built.comparison.status !== "ok")
    throw new Error("Fictional bounded comparison unavailable");
  const dedupeKey = key(original);
  const exported = exportSourcingShortlist(
    built.comparison,
    [
      {
        dedupeKey,
        scopeId: SCOPE_ID,
        snapshotId: built.current.snapshotId,
        decision: "watch",
      },
    ],
    { format: "json" },
  );
  if (exported.status !== "ok")
    throw new Error("Fictional bounded export rejected");
  return {
    dedupeKey,
    shortlistJson: exported.text,
    expectedShortlistSha256: SHA(exported.text),
    snapshotId: built.current.snapshotId,
    shortlist: JSON.parse(exported.text),
  };
}
