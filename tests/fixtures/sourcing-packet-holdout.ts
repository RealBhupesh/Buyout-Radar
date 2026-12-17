import { createHash } from "node:crypto";

export const PACKET_CUTOFF = "2026-12-17T12:00:00.000Z";
export const NEXT_MILLISECOND = "2026-12-17T12:00:00.001Z";

type Kind =
  | "strategic-review"
  | "divestiture"
  | "ownership-change"
  | "refinancing"
  | "management-transition";

export function excerptDigest(excerpt: string) {
  return createHash("sha256").update(excerpt, "utf8").digest("hex");
}

function primary(
  sourceId: string,
  publishedOn: string,
  sentence: string,
  kind: "primary" | "secondary" = "primary",
) {
  const excerpt =
    "Invented teaching fixture; not a filing.\n" + sentence + "\n";
  return {
    sourceId,
    kind,
    title: "Synthetic packet: " + sourceId,
    url: null as string | null,
    excerpt,
    sha256: excerptDigest(excerpt),
    publishedOn,
  };
}

function observe(
  companyId: string,
  eventId: string,
  kind: Kind,
  eventOn: string,
  availableOn: string,
  source: ReturnType<typeof primary>,
) {
  return {
    companyId,
    eventId,
    kind,
    eventOn,
    availableOn,
    sourceId: source.sourceId,
    locator: "Synthetic page 2, event summary",
  };
}

const amber = primary(
  "pkt-amber",
  "2026-12-16T08:00:00.000Z",
  "An invented manufacturer opened a strategic review on 15 December.",
);
const bristle = primary(
  "pkt-bristle",
  "2026-12-17T11:55:00.000Z",
  "The fictional parent disclosed a carve-out decision on 17 December.",
);
const dune = primary(
  "pkt-dune",
  "2026-12-16T10:00:00.000Z",
  "The invented board opened a refinancing on 14 December.",
);
const late = primary(
  "pkt-late",
  "2026-12-17T11:57:00.000Z",
  "An invented controller transfer was recorded on 17 December.",
);
const future = primary(
  "pkt-future",
  "2026-12-18T09:00:00.000Z",
  "A future invented asset separation occurred on 18 December.",
);
const tampered = primary(
  "pkt-tampered",
  "2026-12-17T11:58:30.000Z",
  "An invented 16 December debt event is described here.",
);
const conflictA = primary(
  "pkt-conflicting-id",
  "2026-12-17T11:58:30.000Z",
  "This is an invented version A notice.",
);
const conflictB = primary(
  "pkt-conflicting-id",
  "2026-12-17T11:58:30.000Z",
  "This is a conflicting curated version B excerpt.",
);
const repeat = primary(
  "pkt-exact-repeat",
  "2026-12-17T11:58:30.000Z",
  "This synthetic notice has two identical source records.",
);
const missing = primary(
  "pkt-missing",
  "2026-12-17T11:58:30.000Z",
  "Only the observation is present in the test packet.",
);
const detached = primary(
  "pkt-detached",
  "2026-12-17T11:58:40.000Z",
  "A fictional segment update with an observation missing its source locator.",
);
const disallowed = primary(
  "pkt-disallowed-url",
  "2026-12-17T11:58:45.000Z",
  "This is an invented note and cannot carry an external URL.",
);
const identityA = primary(
  "pkt-identity-a",
  "2026-12-17T11:58:30.000Z",
  "This invented event is described as ownership change.",
);
const identityB = primary(
  "pkt-identity-b",
  "2026-12-17T11:58:30.000Z",
  "The same curated event is described as refinancing instead.",
);
const wrongOrder = primary(
  "pkt-wrong-order",
  "2026-12-17T12:00:00.001Z",
  "The synthetic notice predates neither the recorded availability nor the event.",
);
const old = primary(
  "pkt-archived",
  "2026-12-17T11:58:50.000Z",
  "Republishing a fictional 1 October event here does not change its date.",
);
const secondary = primary(
  "pkt-trade-report",
  "2026-12-17T11:58:00.000Z",
  "An invented trade commentator mentions a possible strategic review.",
  "secondary",
);

const amberFirst = observe(
  "packet-z-amber",
  "internal-review",
  "strategic-review",
  "2026-12-15",
  "2026-12-16T09:00:00.000Z",
  amber,
);
const bristleFirst = observe(
  "packet-z-bristle",
  "carve-out",
  "divestiture",
  "2026-12-17",
  PACKET_CUTOFF,
  bristle,
);
const duneFirst = observe(
  "packet-z-dune",
  "debt-work",
  "refinancing",
  "2026-12-14",
  "2026-12-16T11:00:00.000Z",
  dune,
);
export const lateObservation = observe(
  "packet-z-late",
  "control-transfer",
  "ownership-change",
  "2026-12-17",
  NEXT_MILLISECOND,
  late,
);

export const SOURCE_PACKET = {
  schemaVersion: 1 as const,
  mode: "synthetic" as const,
  asOf: PACKET_CUTOFF,
  lookbackDays: 30,
  sources: [
    amber,
    bristle,
    dune,
    late,
    future,
    // One extra newline changes SHA-256 without changing the locator sentence.
    { ...tampered, excerpt: tampered.excerpt + "\n" },
    conflictA,
    conflictB,
    repeat,
    { ...repeat },
    detached,
    { ...disallowed, url: "https://issuer.example.invalid/invented.pdf" },
    identityA,
    identityB,
    wrongOrder,
    old,
    secondary,
  ],
  observations: [
    amberFirst,
    { ...amberFirst, availableOn: "2026-12-17T11:58:00.000Z" },
    bristleFirst,
    duneFirst,
    lateObservation,
    observe(
      "packet-z-future",
      "pending-circular",
      "divestiture",
      "2026-12-18",
      "2026-12-18T09:05:00.000Z",
      future,
    ),
    observe(
      "packet-a-tampered",
      "debt-proof",
      "refinancing",
      "2026-12-16",
      "2026-12-17T11:59:05.000Z",
      tampered,
    ),
    observe(
      "packet-b-conflicting",
      "competing-source",
      "divestiture",
      "2026-12-16",
      "2026-12-17T11:59:10.000Z",
      conflictA,
    ),
    observe(
      "packet-c-repeated",
      "duplicate-source",
      "divestiture",
      "2026-12-16",
      "2026-12-17T11:59:07.000Z",
      repeat,
    ),
    observe(
      "packet-d-missing",
      "unseen-source",
      "refinancing",
      "2026-12-16",
      "2026-12-17T11:59:09.000Z",
      missing,
    ),
    {
      ...observe(
        "packet-e-detached",
        "unbound-line",
        "ownership-change",
        "2026-12-16",
        "2026-12-17T11:59:12.000Z",
        detached,
      ),
      locator: "   ",
    },
    observe(
      "packet-f-disallowed",
      "url-not-permitted",
      "divestiture",
      "2026-12-16",
      "2026-12-17T11:59:15.000Z",
      disallowed,
    ),
    observe(
      "packet-g-conflict",
      "shared-identity",
      "ownership-change",
      "2026-12-16",
      "2026-12-17T11:59:55.000Z",
      identityA,
    ),
    observe(
      "packet-g-conflict",
      "shared-identity",
      "refinancing",
      "2026-12-16",
      "2026-12-17T11:59:56.000Z",
      identityB,
    ),
    observe(
      "packet-h-wrong-order",
      "read-before-release",
      "divestiture",
      "2026-12-17",
      PACKET_CUTOFF,
      wrongOrder,
    ),
    observe(
      "packet-i-stale",
      "reprinted-old",
      "ownership-change",
      "2026-10-01",
      "2026-12-17T11:59:50.000Z",
      old,
    ),
    observe(
      "packet-j-secondary",
      "comment-only",
      "strategic-review",
      "2026-12-17",
      "2026-12-17T11:58:01.000Z",
      secondary,
    ),
  ],
};

export type SyntheticPacket = typeof SOURCE_PACKET;

/** Independent labels for the three available, source-bound primary opportunities. */
export const PACKET_EXPECTED = [
  { companyId: "packet-z-amber", eventId: "internal-review" },
  { companyId: "packet-z-bristle", eventId: "carve-out" },
  { companyId: "packet-z-dune", eventId: "debt-work" },
] as const;
