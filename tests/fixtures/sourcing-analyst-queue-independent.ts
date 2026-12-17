import { createHash } from "node:crypto";
import type {
  SourcingKind,
  SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";

/** Fictional holdout, authored from analyst review criteria before running a selector. */
const hash = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
const day = 86_400_000;
const time = (base: string, offsetDays: number) =>
  new Date(Date.parse(base) + Math.round(offsetDays * day)).toISOString();
const minute = 1 / (24 * 60);
const clock = {
  coast: "2026-09-12T13:00:00.000Z",
  utility: "2026-10-30T18:30:00.000Z",
  winter: "2026-12-09T06:00:00.000Z",
} as const;

function signal(
  asOf: string,
  companyId: string,
  eventId: string,
  kind: SourcingKind,
  eventDaysBefore: number,
  claim: string,
  options: { secondary?: true; availableOn?: string } = {},
): SourcingSignal {
  const eventOn = time(asOf, -eventDaysBefore);
  return {
    companyId,
    eventId,
    kind,
    eventOn,
    publishedOn: time(eventOn, 1 / 24),
    availableOn: options.availableOn ?? time(eventOn, 2 / 24),
    evidence: {
      kind: options.secondary ? "secondary" : "primary",
      sourceId: `${companyId}-${eventId}`,
      sha256: hash(`Independent fictional exhibit\n${companyId}\n${claim}\n`),
      title: `Fictional exhibit: ${claim}`,
      locator: "Saved exhibit, paragraph 2",
      url: null,
    },
  };
}

const key = ({ companyId, eventId }: SourcingSignal) =>
  `${companyId}/${eventId}`;

type Intent = {
  scopeId: string;
  dedupeKey: string;
  decision: "watch" | "review" | "pass" | null;
  recordedOn: string;
  dueOn: string | null;
  checkpoint: {
    snapshotSha256: string;
    evidenceSha256: string;
    observedOn: string;
    sourceId: string;
    locator: string;
  } | null;
  completionOn: string | null;
};

function book(
  id: string,
  asOf: string,
  priorDays: number,
  discoveryLookbackDays: number,
) {
  const scopeId = `fictional-independent-${id}`;
  const priorAsOf = time(asOf, -priorDays);
  const snapshotIds = {
    prior: hash(`${scopeId}:explicit-prior:${priorAsOf}`),
    current: hash(`${scopeId}:explicit-current:${asOf}`),
  };
  return {
    id,
    scopeId,
    asOf,
    priorAsOf,
    discoveryLookbackDays,
    budgetPerLane: 5 as const,
    diversificationMaxPerSector: 1 as const,
    snapshotIds,
  };
}

type Book = ReturnType<typeof book>;
function watch(
  b: Book,
  s: SourcingSignal,
  side: "prior" | "current",
  dueOffsetMinutes: number,
  overrides: Partial<
    Pick<Intent, "scopeId" | "decision" | "dueOn" | "completionOn">
  > & { badPin?: true } = {},
): Intent {
  const { badPin, ...fields } = overrides;
  const recordedOn = side === "prior" ? b.priorAsOf : b.asOf;
  return {
    scopeId: b.scopeId,
    dedupeKey: key(s),
    decision: "watch",
    recordedOn,
    dueOn: time(b.asOf, dueOffsetMinutes * minute),
    checkpoint: {
      snapshotSha256: b.snapshotIds[side],
      evidenceSha256: badPin
        ? hash("unrelated independent fictional artifact")
        : s.evidence.sha256,
      observedOn: s.availableOn,
      sourceId: s.evidence.sourceId,
      locator: s.evidence.locator,
    },
    completionOn: null,
    ...fields,
  };
}

// Coastal, short lookback, complete snapshot. Exact availability and due cutoff.
const coast = book("coastal-ledgers", clock.coast, 3, 14);
const ferry = signal(
  coast.asOf,
  "tarn-ferries",
  "concession-control",
  "ownership-change",
  1,
  "Port authority records a named concession transfer.",
);
const cold = signal(
  coast.asOf,
  "salt-ice",
  "plant-separation",
  "divestiture",
  2,
  "Board notice separates one refrigeration plant from the network.",
);
const clinic = signal(
  coast.asOf,
  "fen-clinics",
  "outpatient-review",
  "strategic-review",
  4,
  "Clinic group starts a documented review of one outpatient service line.",
);
const fibre = signal(
  coast.asOf,
  "north-splice",
  "debt-refinance",
  "refinancing",
  5,
  "Network trust names lenders and confirms an executed refinancing.",
);
const grain = signal(
  coast.asOf,
  "bracken-grain",
  "silo-review",
  "strategic-review",
  2,
  "Business notice schedules a review of a named silo division.",
  { availableOn: coast.asOf },
);
const ferryAlt = signal(
  coast.asOf,
  "drift-workboats",
  "harbor-lease",
  "refinancing",
  1,
  "A trade bulletin mentions routine changes in lease borrowing.",
  { secondary: true },
);
const noSector = signal(
  coast.asOf,
  "lantern-courts",
  "chair-transition",
  "management-transition",
  4,
  "An unaffiliated bulletin lists an interim chair without identifying the business line.",
  { secondary: true },
);
const oldLift = signal(
  coast.asOf,
  "marsh-lifts",
  "crane-review",
  "strategic-review",
  15,
  "An older crane service notice lists a completed review period.",
);
const oldLiftRead = { ...oldLift, availableOn: time(coast.asOf, -minute) };
const absentNet = signal(
  coast.asOf,
  "heron-netting",
  "compliance-chair",
  "management-transition",
  8,
  "An earlier governance notice names a compliance chair.",
);
const aliasOld = signal(
  coast.asOf,
  "channel-bearings",
  "seal-unit-closure",
  "divestiture",
  6,
  "A single published exhibit refers to closing the seal unit.",
);
const aliasNew = {
  ...aliasOld,
  eventId: "seals-disposal-second-label",
  availableOn: coast.asOf,
};
const futurePier = signal(
  coast.asOf,
  "black-pier",
  "parcel-transfer",
  "ownership-change",
  2,
  "The next access window includes a port parcel exhibit.",
  { availableOn: time(coast.asOf, minute) },
);

const coastInput = {
  ...coast,
  currentIntakeStatus: "ok" as const,
  priorIntakeStatus: "ok" as const,
  priorSources: [clinic, fibre, noSector, oldLift, absentNet, aliasOld],
  sources: [
    ferry,
    cold,
    clinic,
    fibre,
    grain,
    ferryAlt,
    noSector,
    oldLiftRead,
    aliasNew,
    futurePier,
  ],
  industries: {
    "tarn-ferries": "marine-transport",
    "salt-ice": "cold-chain",
    "fen-clinics": "outpatient-care",
    "north-splice": "fibre-infrastructure",
    "bracken-grain": "grain-logistics",
    "drift-workboats": "marine-transport",
    "lantern-courts": null,
    "marsh-lifts": "equipment-maintenance",
    "heron-netting": "marine-supplies",
    "channel-bearings": "industrial-components",
    "black-pier": "marine-transport",
  },
  intents: [
    watch(coast, grain, "current", 0),
    watch(coast, absentNet, "prior", -950),
    watch(coast, fibre, "prior", -40),
    watch(coast, oldLift, "prior", -1180),
    watch(coast, clinic, "prior", -490),
    watch(coast, noSector, "prior", 1),
    watch(coast, ferry, "current", 0, { badPin: true }),
    watch(coast, aliasNew, "current", 0),
    watch(coast, futurePier, "current", 0),
  ],
};

// Services and utilities, broad lookback. Credible unknown sector is not a sector bonus.
const utility = book("utility-handovers", clock.utility, 4, 30);
const gardens = signal(
  utility.asOf,
  "ridge-harvest",
  "warehouse-transfer",
  "ownership-change",
  1.5,
  "Signed logistics notice describes a transfer of orchard warehouse ownership.",
);
const meters = signal(
  utility.asOf,
  "slate-meters",
  "metering-branch",
  "divestiture",
  9,
  "The board authorized a separate metering branch process and specifies boundaries.",
);
const care = signal(
  utility.asOf,
  "juniper-care",
  "home-care-continuity",
  "strategic-review",
  6,
  "Operator announced a review of home care services and continuity requirements.",
);
const pulp = signal(
  utility.asOf,
  "plover-pulp",
  "pulp-supply-review",
  "strategic-review",
  5,
  "A trade source quotes a specific pulp supply review without first-party corroboration.",
  { secondary: true },
);
const unlabeled = signal(
  utility.asOf,
  "compass-rooms",
  "named-control-transfer",
  "ownership-change",
  2,
  "A primary announcement names the control transfer; the catalog leaves industry blank.",
);
const minorMeter = signal(
  utility.asOf,
  "moss-gauges",
  "treasurer-transition",
  "management-transition",
  2,
  "A short newsletter lists a temporary treasurer for a metering provider.",
  { secondary: true },
);
const minorCare = signal(
  utility.asOf,
  "broom-care",
  "closed-credit-extension",
  "refinancing",
  2,
  "A newsletter records a routine credit extension for a care provider.",
  { secondary: true },
);
const staleCartons = signal(
  utility.asOf,
  "basswood-cartons",
  "plant-renewal",
  "refinancing",
  32,
  "A dated carton plant exhibit records financing with no current update.",
);
const staleCartonsRead = {
  ...staleCartons,
  availableOn: time(utility.asOf, -minute),
};
const undecidedWind = signal(
  utility.asOf,
  "alder-microgrid",
  "capital-agenda",
  "ownership-change",
  8,
  "One notice describes an ownership action for the microgrid.",
);
const windConflict = {
  ...undecidedWind,
  kind: "refinancing" as const,
  availableOn: utility.asOf,
  evidence: {
    ...undecidedWind.evidence,
    sourceId: "alder-microgrid-lender-note",
    sha256: hash("Independent fictional lender version"),
    title: "Fictional exhibit: lender says only debt changed",
  },
};
const futureFood = signal(
  utility.asOf,
  "grebe-feed",
  "control-letter",
  "ownership-change",
  1,
  "A feed supplier notice is embargoed until after the review cutoff.",
  { availableOn: time(utility.asOf, minute) },
);

const utilityInput = {
  ...utility,
  currentIntakeStatus: "ok" as const,
  priorIntakeStatus: "ok" as const,
  priorSources: [meters, care, pulp, staleCartons, undecidedWind],
  sources: [
    gardens,
    meters,
    care,
    pulp,
    unlabeled,
    minorMeter,
    minorCare,
    staleCartonsRead,
    undecidedWind,
    windConflict,
    futureFood,
  ],
  industries: {
    "ridge-harvest": "produce-logistics",
    "slate-meters": "industrial-metering",
    "juniper-care": "home-care",
    "plover-pulp": "paper-inputs",
    "compass-rooms": null,
    "moss-gauges": "industrial-metering",
    "broom-care": "home-care",
    "basswood-cartons": "packaging",
    "alder-microgrid": "onsite-energy",
    "grebe-feed": "feed-supply",
  },
  intents: [
    watch(utility, staleCartons, "prior", -1120),
    watch(utility, care, "prior", -365),
    watch(utility, gardens, "current", 0),
    watch(utility, pulp, "prior", -23),
    watch(utility, meters, "prior", -480),
    watch(utility, unlabeled, "current", 15),
    watch(utility, minorMeter, "current", 0, {
      scopeId: "fictional-other-approved-scope",
    }),
    watch(utility, undecidedWind, "prior", -11),
    watch(utility, minorCare, "current", 0, { decision: "review" }),
  ],
};

// Winter shift, incomplete newer input. Visible qualifying evidence is distinct
// from prior events missing out of that supplied slice. No archived-pin adapter.
const winter = book("winter-shift", clock.winter, 2, 7);
const water = signal(
  winter.asOf,
  "mist-waterworks",
  "maintenance-spinout",
  "divestiture",
  4,
  "Water operations committee defines a maintenance division separation.",
);
const mills = signal(
  winter.asOf,
  "fieldpath-mills",
  "flour-plant-control",
  "ownership-change",
  0.75,
  "A milling operations notice names a control change for one site.",
);
const medical = signal(
  winter.asOf,
  "snowbell-clinic",
  "rehab-unit-review",
  "strategic-review",
  3,
  "Clinic release gives a scope for a rehabilitation unit review.",
);
const fleet = signal(
  winter.asOf,
  "pathlight-fleet",
  "tracking-division",
  "divestiture",
  3.5,
  "Fleet operator's release identifies one tracking division and its boundaries.",
);
const metals = signal(
  winter.asOf,
  "foxglove-forge",
  "tooling-unit-refinance",
  "refinancing",
  6,
  "Fabrication lender notice confirms the tooling unit funding change.",
);
const alternateForge = signal(
  winter.asOf,
  "granite-fasteners",
  "interim-chair",
  "management-transition",
  1,
  "A trade bulletin names a temporary chair of another metal shop.",
  { secondary: true },
);
const olderOre = signal(
  winter.asOf,
  "tundra-ore",
  "ore-handling-review",
  "strategic-review",
  8,
  "Older ore handling review is still scheduled for an analyst's revisit.",
);
const olderOreRead = { ...olderOre, availableOn: time(winter.asOf, -minute) };
const absentRepair = signal(
  winter.asOf,
  "ridge-repairs",
  "director-notice",
  "management-transition",
  5,
  "An earlier shop notice appointed a backup operations director.",
);
const futureDairy = signal(
  winter.asOf,
  "starlit-dairy",
  "cold-room-ownership",
  "ownership-change",
  1,
  "Dairy capital exhibit cannot be seen until the next access window.",
  { availableOn: time(winter.asOf, minute) },
);
const unknownParts = signal(
  winter.asOf,
  "hemlock-east",
  "unscoped-lender-letter",
  "refinancing",
  1,
  "A trade summary reports a refinance, with industry and covered operation unspecified.",
  { secondary: true },
);

const winterInput = {
  ...winter,
  currentIntakeStatus: "partial" as const,
  priorIntakeStatus: "ok" as const,
  priorSources: [water, medical, fleet, metals, olderOre, absentRepair],
  sources: [
    water,
    mills,
    medical,
    fleet,
    metals,
    alternateForge,
    olderOreRead,
    futureDairy,
    unknownParts,
  ],
  industries: {
    "mist-waterworks": "water-operations",
    "fieldpath-mills": "food-milling",
    "snowbell-clinic": "rehabilitation",
    "pathlight-fleet": "fleet-technology",
    "foxglove-forge": "metals-fabrication",
    "granite-fasteners": "metals-fabrication",
    "tundra-ore": "materials-handling",
    "ridge-repairs": "equipment-services",
    "starlit-dairy": "food-milling",
    "hemlock-east": null,
  },
  intents: [
    watch(winter, water, "prior", -500),
    watch(winter, medical, "prior", -430),
    watch(winter, fleet, "prior", -80),
    watch(winter, metals, "prior", -3),
    watch(winter, mills, "current", 0),
    watch(winter, olderOre, "prior", 1),
    watch(winter, absentRepair, "prior", 7),
    watch(winter, alternateForge, "current", 0, { dueOn: null }),
    watch(winter, unknownParts, "current", 0, { decision: "pass" }),
  ],
};

export const independentAnalystQueueInputs = [
  coastInput,
  utilityInput,
  winterInput,
] as const;

const label = (s: SourcingSignal, why: string) => ({ dedupeKey: key(s), why });

/** Independent analyst outcomes, not the implicit result of any ranking formula. */
export const independentAnalystQueueLabels = [
  {
    id: coast.id,
    discoveryPriority: [
      label(
        ferry,
        "A named concession transfer is concrete evidence and adds the marine-transport review.",
      ),
      label(
        cold,
        "A primary document names the separated plant, from a distinct cold-chain segment.",
      ),
      label(
        clinic,
        "An issuer-defined service boundary matters even when a notice is several days old.",
      ),
      label(
        fibre,
        "Executed, named borrowing still merits a distinct infrastructure review.",
      ),
      label(
        grain,
        "The first accessible named-silo exhibit arrives exactly at the inclusive cutoff.",
      ),
    ],
    datedPriority: [
      label(
        oldLift,
        "Earliest explicit, exactly bound due watch; it is historical, not new.",
      ),
      label(
        absentNet,
        "Earlier watched notice is due and not reobserved; no withdrawal inferred.",
      ),
      label(clinic, "Known authorized watch is due ahead of the review close."),
      label(
        fibre,
        "Punctual follow-up chosen by the analyst, independent of triage score.",
      ),
      label(
        grain,
        "At-cutoff choice and due instant are both explicit, not inferred from freshness.",
      ),
    ],
    mustNeverFresh: [
      label(oldLift, "Reread of the same old witness."),
      label(
        aliasNew,
        "Same exhibit renamed across trusted snapshots, not a new deal.",
      ),
      label(futurePier, "Availability is strictly after cutoff."),
      label(absentNet, "Earlier only; no later matching event."),
    ],
    mustNeverDue: [
      label(noSector, "Explicit date strictly after cutoff."),
      label(ferry, "Changed witness pin cannot authorize the reminder."),
      label(
        aliasNew,
        "A conflicted alias must not be promoted into an actionable due row.",
      ),
      label(
        futurePier,
        "No available prior/current evidence for the asserted watch.",
      ),
    ],
    historicalDated: [key(oldLift), key(absentNet)],
    industryUnknown: [key(noSector)],
  },
  {
    id: utility.id,
    discoveryPriority: [
      label(gardens, "Specific signed site transfer adds produce logistics."),
      label(
        meters,
        "Named branch and scope beats an undetailed personnel bulletin from the same industry.",
      ),
      label(
        care,
        "A documented home care review gives an analyst a specific continuity question.",
      ),
      label(
        pulp,
        "A bounded secondary source adds paper inputs; must retain its source uncertainty.",
      ),
      label(
        unlabeled,
        "A concrete named transfer can inform review while its industry remains unspecified.",
      ),
    ],
    datedPriority: [
      label(
        staleCartons,
        "Old evidence, but the earliest independently scheduled follow-up is still due.",
      ),
      label(
        meters,
        "Explicit watch for the branch process, due in this window.",
      ),
      label(
        care,
        "The analyst scheduled a continuity re-check independently of discovery.",
      ),
      label(
        pulp,
        "An explicit dated task is to verify a secondary report, not assume authenticity.",
      ),
      label(
        gardens,
        "Exactly-at-cutoff authorization and due time are explicit.",
      ),
    ],
    mustNeverFresh: [
      label(staleCartons, "Newly read stale document at the same pin."),
      label(
        undecidedWind,
        "Contradictory event descriptions remain in review.",
      ),
      label(futureFood, "Embargoed beyond the cutoff."),
    ],
    mustNeverDue: [
      label(unlabeled, "Watch not yet due."),
      label(minorMeter, "No matching approved scope."),
      label(
        undecidedWind,
        "Current evidence is held; no actionable due promotion.",
      ),
      label(minorCare, "Review is not an affirmative Watch."),
    ],
    historicalDated: [key(staleCartons)],
    industryUnknown: [key(unlabeled)],
  },
  {
    id: winter.id,
    discoveryPriority: [
      label(
        water,
        "Defines a named operating unit, with visible admissible evidence despite a partial source window.",
      ),
      label(
        mills,
        "A named site transfer supplies current distinct food-milling evidence.",
      ),
      label(medical, "The rehab scope is stated in a primary exhibit."),
      label(
        fleet,
        "Explicit organizational boundaries allow a bounded fleet-technology review.",
      ),
      label(
        metals,
        "Named financing change is more usable than the alternative routine personnel bulletin.",
      ),
    ],
    datedPriority: [
      label(
        water,
        "Explicit prior authorization and earliest due date in the known review set.",
      ),
      label(medical, "A due instruction to revisit a known scoped exhibit."),
      label(fleet, "Dated review remains due without a new discovery action."),
      label(
        metals,
        "An exact prior record at three minutes before cutoff is eligible for follow-up.",
      ),
      label(
        mills,
        "The visible current witness and exact at-cutoff watch are independently stated.",
      ),
    ],
    mustNeverFresh: [
      label(
        olderOre,
        "Re-read is not a new event within the seven-day window.",
      ),
      label(
        absentRepair,
        "Not visible in partial current input, unrelated to withdrawal.",
      ),
      label(futureDairy, "Not yet available."),
    ],
    mustNeverDue: [
      label(olderOre, "Older watch revisited tomorrow, not by this cutoff."),
      label(
        absentRepair,
        "Upcoming review is not due and partial visibility says nothing about issuer status.",
      ),
      label(alternateForge, "No supplied due date."),
      label(unknownParts, "Pass is not an affirmative Watch."),
    ],
    historicalDated: [],
    industryUnknown: [key(unknownParts)],
    notVisibleInCurrent: [key(absentRepair)],
  },
] as const;
