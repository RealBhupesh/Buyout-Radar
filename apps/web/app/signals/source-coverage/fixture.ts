import { createHash } from "node:crypto";
import {
  planOfflineCollection,
  type ApprovedCollectionSource,
} from "../../../../../pipeline/sourcing/collection-policy.ts";
import { summarizeSourceCoverage } from "../../../../../pipeline/sourcing/source-coverage.ts";

type Input = Parameters<typeof summarizeSourceCoverage>[0];
type Observation = Input["observations"][number];

const asOf = "2026-12-18T09:00:00.000Z";
const policyStart = "2026-12-01T00:00:00.000Z";
const policyEnd = "2026-12-30T00:00:00.000Z";

export const sourceLabels: Readonly<Record<string, string>> = {
  "aster-notices": "Aster Turbine notices",
  "birch-disclosures": "Birch Materials disclosures",
  "canyon-updates": "Canyon Tools updates",
  "dune-releases": "Dune Pump releases",
  "elm-notices": "Elm Valve notices",
  "fieldstone-announcements": "Fieldstone Components announcements",
  "granite-bulletins": "Granite Fastener bulletins",
};
type SourceId = keyof typeof sourceLabels;

// These fixed endpoints demonstrate policy identity. They are not links, are
// never fetched, and are not serialized into the rendered report.
const fictionalRegistry: readonly ApprovedCollectionSource[] = Object.keys(
  sourceLabels,
).map((sourceId) => ({
  sourceId,
  companyId: `sim-${sourceId.split("-")[0]}`,
  url: `https://${sourceId}.example.invalid/issuer-notices`,
  kind: "press-release",
  sourceKind: "primary",
  approval: {
    status: "approved",
    reviewedAt: policyStart,
    expiresAt:
      sourceId === "fieldstone-announcements"
        ? "2026-12-18T00:00:00.000Z"
        : policyEnd,
  },
  robots: { status: "allowed", checkedAt: policyStart, expiresAt: policyEnd },
  minIntervalSeconds: 3_600,
  retry: { baseSeconds: 60, maxSeconds: 600, maxConsecutiveFailures: 2 },
}));

function observation(
  sourceId: SourceId,
  publication: string | null,
  availability: string,
  evidenceLabel: string | null,
  eligibility: Observation["eligibility"] = "eligible",
): Observation {
  const planned = planOfflineCollection(
    { sourceId, now: asOf },
    fictionalRegistry,
  );
  if (planned.status !== "ready")
    throw new Error("Invalid fictional fixture policy");
  const { companyId, url, policySha256 } = planned.source;
  return {
    sourceId,
    companyId,
    sourceUrl: url,
    policySha256,
    provenance: "synthetic",
    availableOn: availability,
    publishedOn: publication,
    eligibility,
    evidenceSha256: evidenceLabel
      ? createHash("sha256")
          .update(`coverage-example:${evidenceLabel}`)
          .digest("hex")
      : null,
  };
}

const completeSample: Input = {
  scopeId: "fictional-declared-sources",
  asOf,
  provenance: "synthetic",
  visibility: "complete",
  expected: Object.keys(sourceLabels).map((sourceId) => ({
    sourceId,
    freshnessHours: 24,
  })),
  observations: [
    observation(
      "aster-notices",
      "2026-12-17T09:00:00.000Z",
      "2026-12-18T09:00:00.000Z",
      "aster-one",
    ),
    observation(
      "birch-disclosures",
      "2026-12-17T02:00:00.000Z",
      "2026-12-18T07:00:00.000Z",
      "birch-one",
    ),
    observation(
      "canyon-updates",
      "2026-12-16T11:00:00.000Z",
      "2026-12-16T11:30:00.000Z",
      "canyon-old",
    ),
    observation(
      "canyon-updates",
      "2026-12-16T11:00:00.000Z",
      "2026-12-18T08:45:00.000Z",
      "canyon-old",
    ),
    observation(
      "dune-releases",
      "2026-12-17T17:00:00.000Z",
      "2026-12-17T18:00:00.000Z",
      "dune-previous",
    ),
    observation(
      "dune-releases",
      null,
      "2026-12-18T08:30:00.000Z",
      null,
      "held",
    ),
    observation(
      "elm-notices",
      "2026-12-18T08:50:00.000Z",
      "2026-12-18T09:01:00.000Z",
      "elm-too-late-for-cutoff",
    ),
    observation(
      "granite-bulletins",
      "2026-12-18T08:00:00.000Z",
      "2026-12-18T08:50:00.000Z",
      null,
      "not-eligible",
    ),
  ],
};

const partialSample: Input = {
  scopeId: "fictional-limited-sample",
  asOf,
  provenance: "synthetic",
  visibility: "partial",
  expected: [{ sourceId: "elm-notices", freshnessHours: 24 }],
  observations: [],
};

/** The page and read-only CLI share these exact synthetic reports. */
export function buildFictionalSourceCoverage() {
  return {
    complete: summarizeSourceCoverage(completeSample, fictionalRegistry),
    partial: summarizeSourceCoverage(partialSample, fictionalRegistry),
  };
}
