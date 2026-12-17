/**
 * FROZEN fictional ranking holdout. Labels describe an analyst's claimed review
 * relevance in these invented narratives, not verified events, predictions, or
 * transaction recommendations. The input projection excludes all labels,
 * sector names, and narrative text.
 */
import { createHash } from "node:crypto";
import type {
  SourcingKind,
  SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";

export const AS_OF = "2027-03-15T12:00:00.000Z";
export const LOOKBACK_DAYS = 90;
export const BUDGET = 5;
const DAY = 86_400_000;
const stamp = (daysAgo: number, offsetMs = 0) =>
  new Date(Date.parse(AS_OF) - daysAgo * DAY + offsetMs).toISOString();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export type Verdict =
  | "relevant"
  | "routine"
  | "stale"
  | "alias-review"
  | "conflicting"
  | "needs-primary"
  | "not-yet-visible";
type Sector =
  | "capital-goods"
  | "vertical-software"
  | "logistics"
  | "utilities"
  | "food"
  | "health-services"
  | "materials"
  | "finance";
export type OracleRow = {
  key: string;
  issuer: string;
  sector: Sector;
  verdict: Verdict;
  narrative: string;
};
type Case = { signal: SourcingSignal; label: OracleRow };
export type Scenario = {
  id: string;
  question: string;
  observations: readonly SourcingSignal[];
  oracle: readonly OracleRow[];
};

const key = (companyId: string, eventId: string) => companyId + "/" + eventId;
type Variation = {
  publishedAgo?: number;
  availableAgo?: number;
  availableAfterCutoff?: boolean;
  witness?: string;
  secondary?: boolean;
};
function entry(
  issuerSuffix: string,
  eventId: string,
  sector: Sector,
  kind: SourcingKind,
  age: number,
  verdict: Verdict,
  narrative: string,
  variation: Variation = {},
): Case {
  const companyId = "fictional-" + issuerSuffix;
  const sourceId =
    issuerSuffix + "-" + eventId + "-" + (variation.witness ?? "issuer");
  const publishedAgo = variation.publishedAgo ?? Math.max(0, age - 1);
  return {
    signal: {
      companyId,
      eventId,
      kind,
      eventOn: stamp(age),
      publishedOn: stamp(publishedAgo),
      availableOn: variation.availableAfterCutoff
        ? stamp(0, 1)
        : stamp(variation.availableAgo ?? publishedAgo),
      evidence: {
        kind: variation.secondary ? "secondary" : "primary",
        sourceId,
        title: "Invented source " + sourceId,
        locator: "Invented journal section " + (variation.witness ?? "issuer"),
        sha256: sha(sourceId + "\n" + narrative),
        url: null,
      },
    },
    label: {
      key: key(companyId, eventId),
      issuer: companyId,
      sector,
      verdict,
      narrative,
    },
  };
}
function scenario(id: string, question: string, cases: Case[]): Scenario {
  const labels = new Map<string, OracleRow>();
  for (const { label } of cases) {
    const prior = labels.get(label.key);
    if (
      prior &&
      (prior.verdict !== label.verdict || prior.sector !== label.sector)
    )
      throw new Error("Inconsistent invented rubric: " + label.key);
    if (!prior) labels.set(label.key, label);
  }
  return {
    id,
    question,
    observations: cases.map((c) => c.signal),
    oracle: [...labels.values()],
  };
}

const aged = scenario(
  "mandates-aged-vs-headlines",
  "Can the queue find still-actionable older acquisition work when ordinary updates are much newer?",
  [
    entry(
      "kiln",
      "carveout",
      "capital-goods",
      "divestiture",
      81,
      "relevant",
      "Published mandate names the carve-out perimeter and carries an open diligence contact; the stated decision window is still open.",
      { publishedAgo: 80, availableAgo: 80 },
    ),
    entry(
      "canal",
      "buyer-approach",
      "logistics",
      "ownership-change",
      62,
      "relevant",
      "Reviewed board circular discloses a named majority-buyer approach and no closing or termination update.",
    ),
    entry(
      "relay",
      "asset-review",
      "utilities",
      "strategic-review",
      31,
      "relevant",
      "Approved structured bids for a specific operating asset; the bidder timetable reaches beyond the cutoff.",
    ),
    entry(
      "spool",
      "open-data-room",
      "materials",
      "divestiture",
      12,
      "relevant",
      "Primary notice confirms a data-room stage and a defined set of assets, with seller outreach not described as complete.",
    ),
    entry(
      "archive",
      "deferred-sale",
      "utilities",
      "divestiture",
      102,
      "stale",
      "A library republication reproduces a concluded old process; it is not an active new sale.",
      { publishedAgo: 100, availableAgo: 0 },
    ),
    entry(
      "underwriter",
      "annual-strategy",
      "finance",
      "strategic-review",
      1,
      "routine",
      "Routine annual capital-allocation review explicitly excludes asset sales or external bids.",
    ),
    entry(
      "provider",
      "queue-review",
      "health-services",
      "strategic-review",
      2,
      "routine",
      "Internal operational redesign, not a seller mandate or formal buyer approach.",
    ),
    entry(
      "metric",
      "product-review",
      "vertical-software",
      "strategic-review",
      5,
      "routine",
      "New product roadmap review, with no acquisition process disclosed.",
    ),
    entry(
      "bright",
      "asset-renewal",
      "capital-goods",
      "refinancing",
      3,
      "routine",
      "Filed facility renewal has no linked buyout or ownership process.",
    ),
    entry(
      "stone",
      "plant-separation",
      "materials",
      "divestiture",
      4,
      "routine",
      "Internal legal reorganization transfers an inactive company to a wholly owned affiliate; no third-party process.",
    ),
    entry(
      "rail",
      "board-refresh",
      "logistics",
      "management-transition",
      6,
      "routine",
      "Published board succession only; there is no acquisition evidence.",
    ),
    entry(
      "late",
      "new-package",
      "food",
      "divestiture",
      1,
      "not-yet-visible",
      "Invented proposed transaction is relevant after its embargo, not at the scored cutoff.",
      { availableAfterCutoff: true },
    ),
  ],
);

const oldAlias = entry(
  "storm",
  "archived-filing",
  "materials",
  "strategic-review",
  110,
  "alias-review",
  "The same archived evidence cell is reused under a later claimed event identity; it needs identity review.",
);
const relabeled: Case = {
  signal: {
    ...oldAlias.signal,
    eventId: "current-alias",
    eventOn: stamp(1),
    publishedOn: stamp(1),
    availableOn: AS_OF,
    evidence: {
      ...oldAlias.signal.evidence,
      locator: oldAlias.signal.evidence.locator.toUpperCase(),
    },
  },
  label: {
    ...oldAlias.label,
    key: key(oldAlias.signal.companyId, "current-alias"),
  },
};
const separateLocator = entry(
  "storm",
  "distinct-line",
  "materials",
  "divestiture",
  48,
  "relevant",
  "A different location in the same saved document states a separate, unresolved business unit sale.",
  { witness: "different-locator" },
);
separateLocator.signal.evidence.sha256 = oldAlias.signal.evidence.sha256;
const repeated = entry(
  "granite",
  "long-campaign",
  "capital-goods",
  "divestiture",
  49,
  "relevant",
  "A real-looking old fictional sale mandate has a remaining offer window; forwarding it is not a new process.",
);
const repeatedLater: Case = {
  ...repeated,
  signal: { ...repeated.signal, availableOn: AS_OF },
};
const sameEventFirst = entry(
  "marker",
  "recap-update",
  "vertical-software",
  "strategic-review",
  3,
  "conflicting",
  "The same issuer/event has inconsistent reports about the date or kind; no clear way to treat it as one definite trigger.",
  { witness: "first" },
);
const sameEventOther = entry(
  "marker",
  "recap-update",
  "vertical-software",
  "ownership-change",
  2,
  "conflicting",
  "Incompatible event date and kind await manual resolution.",
  { witness: "different" },
);

const aliases = scenario(
  "aliases-repeats-and-issuer",
  "Does the queue distinguish replay, exact-source aliases, and separate events from the same issuer?",
  [
    oldAlias,
    relabeled,
    separateLocator,
    repeated,
    repeatedLater,
    repeatedLater,
    sameEventFirst,
    sameEventOther,
    entry(
      "rivet",
      "signed-process",
      "capital-goods",
      "strategic-review",
      26,
      "relevant",
      "Independent offer-process authority still in force.",
    ),
    entry(
      "rivet",
      "fresh-renewal",
      "capital-goods",
      "refinancing",
      1,
      "routine",
      "Same issuer, but this is only a loan amendment unconnected to the listed acquisition process.",
    ),
    entry(
      "parcel",
      "group-review",
      "logistics",
      "strategic-review",
      43,
      "relevant",
      "Named subsidiary is accepting external offers; filing identifies a genuine decision point.",
    ),
    entry(
      "plaid",
      "legal-rollover",
      "vertical-software",
      "ownership-change",
      1,
      "routine",
      "Bookkeeping rollover of shares to identical owners; not a third-party acquisition.",
    ),
    entry(
      "curve",
      "cash-review",
      "finance",
      "strategic-review",
      2,
      "routine",
      "Internal treasury program review with no change in control.",
    ),
    entry(
      "meridian",
      "operator-change",
      "utilities",
      "management-transition",
      8,
      "routine",
      "Department head exits; no transaction disclosed.",
    ),
    entry(
      "rootstock",
      "sibling-sale",
      "food",
      "divestiture",
      6,
      "routine",
      "Routine transfer within one parent group; no open process or party outside the group.",
    ),
  ],
);

const contested = scenario(
  "conflicted-and-unconfirmed",
  "How do conflicted assertions and secondary-only press compare with supported buyer or seller evidence?",
  [
    entry(
      "weir",
      "control-review",
      "utilities",
      "strategic-review",
      1,
      "conflicting",
      "A circulated review is contradicted by a separately filed incompatible event date.",
      { witness: "version-a" },
    ),
    entry(
      "weir",
      "control-review",
      "utilities",
      "strategic-review",
      2,
      "conflicting",
      "The asserted review date differs from the first notice; event identity remains unresolved.",
      { witness: "version-b" },
    ),
    entry(
      "chart",
      "rumored-approach",
      "vertical-software",
      "strategic-review",
      1,
      "needs-primary",
      "Industry summary cites unnamed people; no issuer disclosure accompanies it.",
      { secondary: true },
    ),
    entry(
      "quartz",
      "rumored-assets",
      "materials",
      "divestiture",
      2,
      "needs-primary",
      "Reprint labels a sale possible, without primary confirmation.",
      { secondary: true },
    ),
    entry(
      "lane",
      "reported-bid",
      "logistics",
      "ownership-change",
      5,
      "needs-primary",
      "Secondary note derives from unconfirmed speculation and gives no exact primary page.",
      { secondary: true },
    ),
    entry(
      "wire",
      "approved-carveout",
      "capital-goods",
      "divestiture",
      14,
      "relevant",
      "Filed release describes signed sale committee terms and a still-open input stage.",
      { witness: "board-circular" },
    ),
    entry(
      "wire",
      "approved-carveout",
      "capital-goods",
      "divestiture",
      14,
      "relevant",
      "Independent secondary commentary corroborates scope but does not replace the primary document.",
      { witness: "summary", secondary: true, availableAgo: 1 },
    ),
    entry(
      "bale",
      "letter-of-interest",
      "food",
      "ownership-change",
      28,
      "relevant",
      "Primary filing describes a buyer's letter of interest that has not been withdrawn.",
    ),
    entry(
      "ferry",
      "financing-linked-to-bid",
      "logistics",
      "refinancing",
      11,
      "relevant",
      "Primary circular explicitly links proposed financing to an open and separately defined acquisition mandate.",
    ),
    entry(
      "coil",
      "stated-sale-review",
      "materials",
      "strategic-review",
      17,
      "relevant",
      "The issuer gave a specific business scope, decision timetable and ongoing review process.",
    ),
    entry(
      "health",
      "division-offer",
      "health-services",
      "divestiture",
      8,
      "relevant",
      "A current filing gives a phase and qualifying buyer requirements for a separate division.",
    ),
    entry(
      "ledger",
      "tender-renewal",
      "finance",
      "strategic-review",
      3,
      "routine",
      "Normal audit provider tender instead of any asset acquisition process.",
    ),
    entry(
      "hive",
      "parent-transfer",
      "vertical-software",
      "ownership-change",
      4,
      "routine",
      "Internal transfer to an affiliate, no external buyer or permanent owner change.",
    ),
  ],
);

const sectors = scenario(
  "sector-cluster-and-per-issuer-slot",
  "Can a five-issuer review budget avoid one sector crowding out known relevant events?",
  [
    entry(
      "saas-one",
      "pricing-review",
      "vertical-software",
      "strategic-review",
      1,
      "routine",
      "Pricing committee reviews the same software subscriptions, no external bids.",
    ),
    entry(
      "saas-two",
      "regional-review",
      "vertical-software",
      "strategic-review",
      1,
      "routine",
      "Operational regional coverage review without a sale process.",
    ),
    entry(
      "saas-three",
      "service-review",
      "vertical-software",
      "strategic-review",
      2,
      "routine",
      "Customer success review; no control event.",
    ),
    entry(
      "saas-four",
      "repurchase",
      "vertical-software",
      "ownership-change",
      3,
      "routine",
      "Standard small issuer repurchase, no control buyer.",
    ),
    entry(
      "saas-five",
      "department-spinoff",
      "vertical-software",
      "divestiture",
      4,
      "routine",
      "Routes a cost-center to a wholly owned internal company; no outside counterparty.",
    ),
    entry(
      "saas-six",
      "office-closure",
      "vertical-software",
      "strategic-review",
      5,
      "routine",
      "Recurring annual operating lease review; nothing for takeover diligence.",
    ),
    entry(
      "saas-seven",
      "pending-external-offer",
      "vertical-software",
      "ownership-change",
      18,
      "relevant",
      "Named external majority buyer approach documented; unresolved as of cutoff.",
    ),
    entry(
      "saas-seven",
      "quiet-director-change",
      "vertical-software",
      "management-transition",
      1,
      "routine",
      "Separate governance event from the same issuer, not its relevant acquisition-related event.",
    ),
    entry(
      "gear",
      "category-exit",
      "capital-goods",
      "divestiture",
      33,
      "relevant",
      "Published formal divestment program for a specified product segment with several years of separable accounts.",
    ),
    entry(
      "barge",
      "port-subsidiary",
      "logistics",
      "strategic-review",
      40,
      "relevant",
      "A bounded port subsidiary has a genuine open external review mandate.",
    ),
    entry(
      "spring",
      "water-unit-outreach",
      "utilities",
      "ownership-change",
      50,
      "relevant",
      "The issuer filed current buyer process details indicating there is still a pending decision.",
    ),
    entry(
      "lunch",
      "routine-premium",
      "food",
      "refinancing",
      3,
      "routine",
      "Term repricing does not describe any distinct acquisition process.",
    ),
    entry(
      "care",
      "administrative-change",
      "health-services",
      "management-transition",
      2,
      "routine",
      "Internal management switch with no sale, mandates or assets.",
    ),
  ],
);

export const FROZEN_SCENARIOS = [aged, aliases, contested, sectors] as const;
