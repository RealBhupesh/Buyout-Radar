/**
 * Second fictional holdout, authored before optional lane implementations.
 * Inputs only; analyst evaluation labels are stored separately.
 */
import { createHash } from "node:crypto";
import type {
  SourcingKind,
  SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";

const DAY = 86_400_000;
export const SECOND_HOLDOUT_LANE_BUDGET = 5;
const sha = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
export const when = (asOf: string, daysAgo: number, extraMs = 0): string =>
  new Date(Date.parse(asOf) - DAY * daysAgo + extraMs).toISOString();
export const id = (issuer: string, event: string) =>
  "invented-" + issuer + "/" + event;

export type DatedAnalystIntent = {
  scopeId: string;
  /** A declared exact issuer/event work item, not a free-text issuer hint. */
  dedupeKey: string;
  decision: "watch" | "review" | "pass" | null;
  /** UTC record, or deliberately missing/date-only in input-trap cases. */
  recordedOn: string;
  dueOn: string | null;
  checkpoint: {
    snapshotSha256: string;
    evidenceSha256: string;
    observedOn: string;
  } | null;
  /** Optional explicit disposition; no automation was run for these events. */
  completionOn: string | null;
};

export type TwoLaneScenario = {
  id: string;
  scopeId: string;
  asOf: string;
  discoveryLookbackDays: number;
  budgetPerLane: 5;
  sources: readonly SourcingSignal[];
  industries: Readonly<Record<string, string | null>>;
  intents: readonly DatedAnalystIntent[];
};

type Seed = {
  issuer: string;
  event: string;
  signal: SourcingSignal;
  industry: string | null;
};
type Variant = {
  publishedAgo?: number;
  availableAgo?: number;
  eventOffsetMs?: number;
  availableOffsetMs?: number;
  tag?: string;
  secondary?: boolean;
};
function observed(
  scenario: string,
  asOf: string,
  issuer: string,
  event: string,
  industry: string | null,
  kind: SourcingKind,
  daysAgo: number,
  variant: Variant = {},
): Seed {
  const tag = variant.tag ?? "saved";
  const pub = variant.publishedAgo ?? Math.max(0, daysAgo - 1);
  const sourceId = scenario + "-" + issuer + "-" + event + "-" + tag;
  return {
    issuer,
    event,
    industry,
    signal: {
      companyId: "invented-" + issuer,
      eventId: event,
      kind,
      eventOn: when(asOf, daysAgo, variant.eventOffsetMs ?? 0),
      publishedOn: when(asOf, pub),
      availableOn: when(
        asOf,
        variant.availableAgo ?? pub,
        variant.availableOffsetMs ?? 0,
      ),
      evidence: {
        kind: variant.secondary ? "secondary" : "primary",
        sourceId,
        sha256: sha("fictional pinned observation: " + sourceId),
        locator: "Invented saved exhibit / " + tag,
        title: "Fictional exhibit " + tag,
        url: null,
      },
    },
  };
}

function intent(
  scopeId: string,
  caseAsOf: string,
  event: Seed,
  dueOn: string | null,
  overrides: Partial<DatedAnalystIntent> = {},
): DatedAnalystIntent {
  return {
    scopeId,
    dedupeKey: id(event.issuer, event.event),
    decision: "watch",
    recordedOn:
      event.signal.availableOn > when(caseAsOf, 14)
        ? event.signal.availableOn
        : when(caseAsOf, 14),
    dueOn,
    checkpoint: {
      snapshotSha256: sha(
        "historical watched receipt " +
          scopeId +
          " " +
          id(event.issuer, event.event),
      ),
      evidenceSha256: event.signal.evidence.sha256,
      observedOn: event.signal.availableOn,
    },
    completionOn: null,
    ...overrides,
  };
}
function scenario(
  name: string,
  asOf: string,
  lookback: number,
  rows: Seed[],
  intents: DatedAnalystIntent[],
): TwoLaneScenario {
  const industries: Record<string, string | null> = {};
  for (const event of rows) {
    const issuer = event.signal.companyId;
    if (
      Object.hasOwn(industries, issuer) &&
      industries[issuer] !== event.industry
    )
      throw new Error("Fixture assigns inconsistent industry to one issuer");
    industries[issuer] = event.industry;
  }
  return {
    id: name,
    scopeId: "fixture-" + name,
    asOf,
    discoveryLookbackDays: lookback,
    budgetPerLane: SECOND_HOLDOUT_LANE_BUDGET,
    sources: rows.map(({ signal }) => signal),
    industries,
    intents,
  };
}

// A normal date window with older independent dated watches and one-millisecond
// freshness boundary. The older raw observations stay in the fixture so a
// replaying reader must distinguish historical evidence from fresh discovery.
const A = "heat-and-freight";
const A_SCOPE = "fixture-" + A;
const A_AT = "2027-08-19T09:30:00.000Z";
const a = (
  ...args: Parameters<typeof observed> extends [string, string, ...infer Rest]
    ? Rest
    : never
) => observed(A, A_AT, ...args);
const elm = a(
  "elm-dryer",
  "manufacturing-check",
  "thermal-equipment",
  "divestiture",
  128,
);
const elmForwarded: Seed = {
  ...elm,
  signal: { ...elm.signal, availableOn: A_AT },
};
const fen = a(
  "fen-grid",
  "historical-approach",
  "power-transmission",
  "ownership-change",
  77,
);
const aqua = a(
  "aqua-micro",
  "published-summary",
  "water-services",
  "strategic-review",
  62,
  { secondary: true },
);
const clasp = a(
  "clasp-workshop",
  "archived-note",
  "industrial-maintenance",
  "management-transition",
  58,
);
const mesa = a(
  "mesa-tanks",
  "post-cutoff-intent",
  "materials-handling",
  "refinancing",
  69,
);
const ore = a(
  "ore-valve",
  "controller-approach",
  "flow-controls",
  "ownership-change",
  17,
);
const cold = a(
  "oak-cold",
  "fleet-transition",
  "cold-logistics",
  "refinancing",
  6,
);
const crucible = a(
  "amber-crucible",
  "metal-program",
  "foundry-services",
  "divestiture",
  45,
);
const outside = a(
  "crown-slat",
  "earliest-outside",
  "flooring-products",
  "strategic-review",
  45,
  { eventOffsetMs: -1, availableAgo: 0 },
);
const retina = a(
  "retina-lens",
  "routine-waiver",
  "ophthalmic-devices",
  "refinancing",
  3,
);
const lift = a(
  "dune-lift",
  "new-facility",
  "warehouse-services",
  "divestiture",
  8,
);
const power = a(
  "summit-power",
  "bids-review",
  "power-transmission",
  "strategic-review",
  15,
);
const cove = a(
  "gray-cove",
  "committee-vacancy",
  null,
  "management-transition",
  12,
);
const queued = a(
  "opal-serve",
  "routine-capex",
  "industrial-maintenance",
  "strategic-review",
  4,
);
const alpha = scenario(
  A,
  A_AT,
  45,
  [
    elm,
    elmForwarded,
    fen,
    aqua,
    clasp,
    mesa,
    ore,
    cold,
    crucible,
    outside,
    retina,
    lift,
    power,
    cove,
    queued,
  ],
  [
    intent(A_SCOPE, A_AT, elm, when(A_AT, 4)),
    intent(A_SCOPE, A_AT, fen, A_AT),
    intent(A_SCOPE, A_AT, aqua, when(A_AT, 2)),
    intent(A_SCOPE, A_AT, clasp, null),
    intent(A_SCOPE, A_AT, mesa, when(A_AT, 2), {
      recordedOn: when(A_AT, 0, 1),
    }),
    intent(A_SCOPE, A_AT, ore, when(A_AT, 0, 1)),
    intent(A_SCOPE, A_AT, cove, when(A_AT, 0), { decision: null }),
  ],
);

// Long age aperture, strong activity clustering, a repeated current event from
// one issuer, and persistent exact archived watch receipts in other industries.
const B = "portfolio-concentration";
const B_SCOPE = "fixture-" + B;
const B_AT = "2028-01-08T15:45:00.000Z";
const b = (...args: Parameters<typeof a>) => observed(B, B_AT, ...args);
const analytics1 = b(
  "prism-queue",
  "office-review",
  "workflow-analytics",
  "strategic-review",
  1,
);
const analytics2 = b(
  "slate-queue",
  "benefit-review",
  "workflow-analytics",
  "strategic-review",
  3,
);
const analytics3 = b(
  "amber-queue",
  "desk-transfers",
  "workflow-analytics",
  "divestiture",
  2,
);
const analytics4 = b(
  "linen-queue",
  "service-renewal",
  "workflow-analytics",
  "refinancing",
  4,
);
const analytics5 = b(
  "birch-queue",
  "product-review",
  "workflow-analytics",
  "strategic-review",
  2,
);
const grove = b(
  "grove-queue",
  "outside-indication",
  "workflow-analytics",
  "ownership-change",
  34,
);
const groveNewerNoise = b(
  "grove-queue",
  "finance-office",
  "workflow-analytics",
  "management-transition",
  1,
);
const chiller = b(
  "copper-dock",
  "specific-approach",
  "specialty-distribution",
  "divestiture",
  72,
);
const isomer = b(
  "isomer-works",
  "defined-process",
  "specialty-chemistry",
  "strategic-review",
  55,
);
const ash = b(
  "ash-rad",
  "accepted-review",
  "radiology-services",
  "ownership-change",
  23,
);
const daybed = b(
  "reed-care",
  "subsidiary-scope",
  "rehabilitation-services",
  "divestiture",
  31,
);
const unclassified = b(
  "vapor-basin",
  "public-process",
  null,
  "strategic-review",
  62,
);
const oldSilo = b(
  "silo-bags",
  "dated-archive",
  "industrial-packaging",
  "management-transition",
  172,
);
const oldValve = b(
  "ruby-lead",
  "funding-check",
  "pump-assembly",
  "refinancing",
  155,
);
const oldCrate = b(
  "crate-plume",
  "paused-dossier",
  "crate-rental",
  "divestiture",
  190,
);
const oldTower = b(
  "truss-petal",
  "completed-work",
  "tower-maintenance",
  "strategic-review",
  146,
);
const oldRover = b(
  "rover-mast",
  "unverified-checkpoint",
  "rail-service",
  "ownership-change",
  158,
);
const peer = b(
  "rhombus-labs",
  "ordinary-refresh",
  "specialty-chemistry",
  "strategic-review",
  5,
);
const roverRecent: Seed = {
  ...oldRover,
  signal: { ...oldRover.signal, availableOn: B_AT },
};
const beta = scenario(
  B,
  B_AT,
  110,
  [
    analytics1,
    analytics2,
    analytics3,
    analytics4,
    analytics5,
    grove,
    groveNewerNoise,
    chiller,
    isomer,
    ash,
    daybed,
    unclassified,
    oldSilo,
    oldValve,
    oldCrate,
    oldTower,
    oldRover,
    roverRecent,
    peer,
  ],
  [
    intent(B_SCOPE, B_AT, oldSilo, when(B_AT, 8)),
    intent(B_SCOPE, B_AT, oldValve, when(B_AT, 0)),
    intent(B_SCOPE, B_AT, oldCrate, when(B_AT, 3)),
    intent(B_SCOPE, B_AT, oldTower, when(B_AT, 5), {
      completionOn: when(B_AT, 2),
    }),
    intent(B_SCOPE, B_AT, oldRover, when(B_AT, 4), { checkpoint: null }),
    intent(B_SCOPE, B_AT, groveNewerNoise, when(B_AT, 2), { decision: "pass" }),
    intent(B_SCOPE, B_AT, analytics3, null),
  ],
);

// Short cutoff, track identity conflicts and unknown, foreign and future
// decisions separately from genuine dated return points.
const C = "anchored-handoff";
const C_SCOPE = "fixture-" + C;
const C_AT = "2028-06-27T07:05:00.000Z";
const c = (...args: Parameters<typeof a>) => observed(C, C_AT, ...args);
const beam = c(
  "beam-reed",
  "old-filing",
  "modular-building",
  "strategic-review",
  90,
);
const beamAlias: Seed = {
  ...beam,
  event: "renamed-identity",
  signal: {
    ...beam.signal,
    eventId: "renamed-identity",
    eventOn: when(C_AT, 2),
    publishedOn: when(C_AT, 1),
    availableOn: C_AT,
    evidence: {
      ...beam.signal.evidence,
      locator: beam.signal.evidence.locator.toUpperCase(),
    },
  },
};
const glass = c(
  "rill-glass",
  "dated-check",
  "industrial-filtration",
  "refinancing",
  105,
);
const crest = c(
  "crest-film",
  "agenda-return",
  "materials-coatings",
  "divestiture",
  43,
);
const felt = c(
  "felt-route",
  "check-source",
  "regional-transport",
  "ownership-change",
  60,
  { secondary: true },
);
const hawk = c(
  "hawk-brace",
  "foreign-watch",
  "construction-hardware",
  "management-transition",
  49,
);
const dawn = c(
  "dawn-roof",
  "date-only-appointment",
  "roofing-systems",
  "strategic-review",
  36,
);
const iron = c(
  "iron-lens",
  "checkpoint-mismatch",
  "machine-vision",
  "divestiture",
  66,
);
const ten = c(
  "ten-well",
  "confirmed-embargo",
  "water-services",
  "ownership-change",
  5,
  { availableAgo: 0, availableOffsetMs: 1 },
);
const willow = c(
  "willow-snow",
  "business-review",
  "temperature-controls",
  "divestiture",
  9,
);
const frost = c(
  "frost-mill",
  "acquisition-funding",
  "industrial-filtration",
  "refinancing",
  12,
);
const dial = c(
  "dial-wood",
  "early-bids",
  "specialty-distribution",
  "strategic-review",
  16,
);
const toner = c(
  "toner-field",
  "same-appointment",
  "print-services",
  "management-transition",
  2,
);
const magnet = c(
  "magnet-board",
  "buy-in-circular",
  "machine-vision",
  "ownership-change",
  7,
);
const both1 = c(
  "arc-dash",
  "mixed-kind",
  "construction-hardware",
  "divestiture",
  7,
  { tag: "statement-one" },
);
const both2 = c(
  "arc-dash",
  "mixed-kind",
  "construction-hardware",
  "strategic-review",
  7,
  { tag: "statement-two" },
);
const remainder = c("topaz-ridge", "unknown-sector", null, "divestiture", 10);
const gamma = scenario(
  C,
  C_AT,
  25,
  [
    beam,
    beamAlias,
    glass,
    crest,
    felt,
    hawk,
    dawn,
    iron,
    ten,
    willow,
    frost,
    dial,
    toner,
    magnet,
    both1,
    both2,
    remainder,
  ],
  [
    intent(C_SCOPE, C_AT, beamAlias, when(C_AT, 0)),
    intent(C_SCOPE, C_AT, glass, when(C_AT, 3)),
    intent(C_SCOPE, C_AT, crest, C_AT),
    intent(C_SCOPE, C_AT, felt, when(C_AT, 1)),
    intent(C_SCOPE, C_AT, hawk, when(C_AT, 2), {
      scopeId: "fixture-unrelated-customer",
    }),
    intent(C_SCOPE, C_AT, dawn, C_AT.slice(0, 10)),
    intent(C_SCOPE, C_AT, iron, when(C_AT, 0), {
      checkpoint: {
        snapshotSha256: sha("different fictional checkpoint"),
        evidenceSha256: willow.signal.evidence.sha256,
        observedOn: iron.signal.availableOn,
      },
    }),
    intent(C_SCOPE, C_AT, ten, C_AT, { recordedOn: when(C_AT, 0, 1) }),
    intent(C_SCOPE, C_AT, both1, when(C_AT, 0)),
  ],
);

export const SECOND_HOLDOUT = [alpha, beta, gamma] as const;
