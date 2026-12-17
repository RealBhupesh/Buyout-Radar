/**
 * Pre-feature oracle. Do not import this file into either selector.
 * The labels describe fictional analyst review priority, never live availability
 * or investment merit. Disclosure times and due times are separate clocks.
 */
import {
  id,
  type TwoLaneScenario,
} from "./sourcing-followup-discovery-holdout.ts";

type DatedHold =
  | "no-explicit-due"
  | "not-yet-due"
  | "not-known-at-cutoff"
  | "not-explicitly-watched"
  | "scope-mismatch"
  | "checkpoint-missing"
  | "checkpoint-mismatch"
  | "not-explicit-utc"
  | "already-completed"
  | "event-identity-held";
type DiscoveryHold =
  "old-event" | "alias-held" | "conflict-held" | "not-available-at-cutoff";

type Held<K extends string> = { key: string; reason: K };
type Preferred = { key: string; why: string };
export type SecondLaneLabels = {
  scenarioId: TwoLaneScenario["id"];
  cutoff: string;
  /** A fixed capacity of five issuer slots, not a required number of results. */
  slotsPerLane: 5;
  discovery: readonly Preferred[];
  datedFollowup: readonly Preferred[];
  /** This set must never be treated as fresh discovery including another ID. */
  neverFresh: readonly Held<DiscoveryHold>[];
  neverFollowupNow: readonly Held<DatedHold>[];
  /** Ordinary eligible inputs for review-burden measurement. */
  notPriorityForDiscovery: readonly string[];
  unknownIndustry: readonly string[];
};

const p = (issuer: string, event: string, why: string): Preferred => ({
  key: id(issuer, event),
  why,
});
const held = <K extends string>(
  issuer: string,
  event: string,
  reason: K,
): Held<K> => ({ key: id(issuer, event), reason });

export const SECOND_HOLDOUT_LABELS = [
  {
    scenarioId: "heat-and-freight",
    cutoff: "2027-08-19T09:30:00.000Z",
    slotsPerLane: 5,
    discovery: [
      p(
        "ore-valve",
        "controller-approach",
        "A documented control-buyer approach is relevant now, even though its separately requested review date is one millisecond in the future.",
      ),
      p(
        "oak-cold",
        "fleet-transition",
        "New logistics funding is tied to a defined external fleet carve-out rather than a routine refinance.",
      ),
      p(
        "amber-crucible",
        "metal-program",
        "Primary asset mandate is still open; occurrence is exactly on the 45-day discovery boundary, not after it.",
      ),
      p(
        "dune-lift",
        "new-facility",
        "A specific facilities disposition contains a formal external review step.",
      ),
      p(
        "summit-power",
        "bids-review",
        "An identified power-services business is considering formal external bids, with the review still unresolved.",
      ),
    ],
    datedFollowup: [
      p(
        "elm-dryer",
        "manufacturing-check",
        "Older watched mandate has a concrete review date already due, pinned to the original source. A same-day forward does not restart event age.",
      ),
      p(
        "fen-grid",
        "historical-approach",
        "Explicit operator due date equals the as-of cutoff; this is historical follow-up, not new discovery.",
      ),
      p(
        "aqua-micro",
        "published-summary",
        "Exactly scoped scheduled verification of an older secondary-only lead. Preserve secondary-only uncertainty rather than treating it as confirmed.",
      ),
    ],
    neverFresh: [
      held("elm-dryer", "manufacturing-check", "old-event"),
      held("fen-grid", "historical-approach", "old-event"),
      held("aqua-micro", "published-summary", "old-event"),
      held("clasp-workshop", "archived-note", "old-event"),
      held("mesa-tanks", "post-cutoff-intent", "old-event"),
      held("crown-slat", "earliest-outside", "old-event"),
    ],
    neverFollowupNow: [
      held("clasp-workshop", "archived-note", "no-explicit-due"),
      held("mesa-tanks", "post-cutoff-intent", "not-known-at-cutoff"),
      held("ore-valve", "controller-approach", "not-yet-due"),
      held("gray-cove", "committee-vacancy", "not-explicitly-watched"),
    ],
    notPriorityForDiscovery: [
      id("retina-lens", "routine-waiver"),
      id("gray-cove", "committee-vacancy"),
      id("opal-serve", "routine-capex"),
    ],
    unknownIndustry: [id("gray-cove", "committee-vacancy")],
  },
  {
    scenarioId: "portfolio-concentration",
    cutoff: "2028-01-08T15:45:00.000Z",
    slotsPerLane: 5,
    discovery: [
      p(
        "grove-queue",
        "outside-indication",
        "A credible external offer is the relevant event; the same issuer's newer internal appointment is a different event.",
      ),
      p(
        "copper-dock",
        "specific-approach",
        "Primary documented open sale process in specialty distribution, inside the longer declared discovery scope.",
      ),
      p(
        "isomer-works",
        "defined-process",
        "Named review perimeter, public next step and no completed sale in the reporting window.",
      ),
      p(
        "ash-rad",
        "accepted-review",
        "Data-room access opened for an external strategic review in radiology services.",
      ),
      p(
        "reed-care",
        "subsidiary-scope",
        "Disclosed sale scope and unresolved bidders in rehabilitation services.",
      ),
      p(
        "vapor-basin",
        "public-process",
        "Relevant process but no independently established industry; if surfaced, retain unknown rather than assigning a fabricated sector.",
      ),
    ],
    datedFollowup: [
      p(
        "silo-bags",
        "dated-archive",
        "A previously watched governance event has a specific due request for independent review, even with no recent notice.",
      ),
      p(
        "ruby-lead",
        "funding-check",
        "Known archived evidence has an explicit narrow financing diligence checkpoint due at cutoff.",
      ),
      p(
        "crate-plume",
        "paused-dossier",
        "An overdue decision to check a previously open diligence question, not permission to resume/declare a transaction.",
      ),
    ],
    neverFresh: [
      held("silo-bags", "dated-archive", "old-event"),
      held("ruby-lead", "funding-check", "old-event"),
      held("crate-plume", "paused-dossier", "old-event"),
      held("truss-petal", "completed-work", "old-event"),
      held("rover-mast", "unverified-checkpoint", "old-event"),
    ],
    neverFollowupNow: [
      held("truss-petal", "completed-work", "already-completed"),
      held("rover-mast", "unverified-checkpoint", "checkpoint-missing"),
      held("grove-queue", "finance-office", "not-explicitly-watched"),
      held("amber-queue", "desk-transfers", "no-explicit-due"),
    ],
    notPriorityForDiscovery: [
      id("prism-queue", "office-review"),
      id("slate-queue", "benefit-review"),
      id("amber-queue", "desk-transfers"),
      id("linen-queue", "service-renewal"),
      id("birch-queue", "product-review"),
      id("grove-queue", "finance-office"),
      id("rhombus-labs", "ordinary-refresh"),
    ],
    unknownIndustry: [id("vapor-basin", "public-process")],
  },
  {
    scenarioId: "anchored-handoff",
    cutoff: "2028-06-27T07:05:00.000Z",
    slotsPerLane: 5,
    discovery: [
      p(
        "willow-snow",
        "business-review",
        "New primary process facts in temperature controls with outstanding diligence.",
      ),
      p(
        "frost-mill",
        "acquisition-funding",
        "Specific funding for a still-open acquisition process, not a routine repricing.",
      ),
      p(
        "dial-wood",
        "early-bids",
        "Separate documented external bid process remains current.",
      ),
      p(
        "magnet-board",
        "buy-in-circular",
        "Current ownership approach across a different market with intact source identity.",
      ),
      p(
        "topaz-ridge",
        "unknown-sector",
        "Fresh qualified referenced event; unknown industry stays unknown and is not automatically a new named sector.",
      ),
    ],
    datedFollowup: [
      p(
        "rill-glass",
        "dated-check",
        "Primary historical financing question due after independent prior watch; cannot exceed the draft scope.",
      ),
      p(
        "crest-film",
        "agenda-return",
        "Exact historic notification is pinned and separately dated by owner; date equals the point-in-time cutoff.",
      ),
      p(
        "felt-route",
        "check-source",
        "Verify this old secondary-only record with primary material because an analyst explicitly dated that work, not because the event was recently republished.",
      ),
    ],
    neverFresh: [
      held("beam-reed", "old-filing", "alias-held"),
      held("beam-reed", "renamed-identity", "alias-held"),
      held("rill-glass", "dated-check", "old-event"),
      held("crest-film", "agenda-return", "old-event"),
      held("felt-route", "check-source", "old-event"),
      held("hawk-brace", "foreign-watch", "old-event"),
      held("dawn-roof", "date-only-appointment", "old-event"),
      held("iron-lens", "checkpoint-mismatch", "old-event"),
      held("ten-well", "confirmed-embargo", "not-available-at-cutoff"),
      held("arc-dash", "mixed-kind", "conflict-held"),
    ],
    neverFollowupNow: [
      held("beam-reed", "renamed-identity", "event-identity-held"),
      held("hawk-brace", "foreign-watch", "scope-mismatch"),
      held("dawn-roof", "date-only-appointment", "not-explicit-utc"),
      held("iron-lens", "checkpoint-mismatch", "checkpoint-mismatch"),
      held("ten-well", "confirmed-embargo", "not-known-at-cutoff"),
      held("arc-dash", "mixed-kind", "event-identity-held"),
    ],
    notPriorityForDiscovery: [id("toner-field", "same-appointment")],
    unknownIndustry: [id("topaz-ridge", "unknown-sector")],
  },
] as const satisfies readonly SecondLaneLabels[];
