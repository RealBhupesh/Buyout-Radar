/** Offline-only oracle. All issuers, public notices and timestamps here are invented. */
import { createHash } from "node:crypto";

export const HOST = "issuer.example.invalid";
export const APPROVED_ISSUER = "fictional-sable";
export const OTHER_ISSUER = "fictional-other";
export const SOURCE_ID = "fictional-sable-investor-notices";
export const OTHER_SOURCE_ID = "fictional-other-investor-notices";
export const URL = "https://" + HOST + "/fictional-sable/investor-notices.html";
export const OTHER_URL =
  "https://" + HOST + "/fictional-other/investor-notices.html";
export const SCOPE_ID = "fictional-local-event-review";
export const MIME = "text/html; charset=utf-8";
export const PRIOR_CUTOFF = "2027-02-15T12:00:00.000Z";
export const CURRENT_CUTOFF = "2027-02-16T12:00:00.000Z";

export const DATE_ONLY = "2027-02-15";
export const FIRST_EVENT_ON = "2027-02-09T08:00:00.000Z";
export const FIRST_PUBLISHED_ON = "2027-02-10T03:00:00.000Z";
export const FIRST_CAPTURED_ON = "2027-02-11T10:05:00.000Z";
export const FIRST_AVAILABLE_ON = "2027-02-12T08:00:00.000Z";
export const NEXT_EVENT_ON = "2027-02-15T08:30:00.000Z";
export const NEXT_PUBLISHED_ON = "2027-02-15T11:45:00.000Z";
export const NEXT_CAPTURED_ON = "2027-02-15T11:58:00.000Z";
export const NEXT_AVAILABLE_ON = "2027-02-15T12:00:00.001Z";
export const WAY_TOO_SOON = "2027-02-11T10:05:01.000Z";
export const NEXT_CAPTURE_ATTEMPT = "2027-02-16T12:15:00.000Z";
export const FIRST_EVENT_ID = "first-fabricated-review";
export const NEXT_EVENT_ID = "next-fabricated-review";
export const FIRST_PASSAGE =
  "The fictional board agreed to review its non-core operations; it has not approved any divestiture.";
export const NEXT_PASSAGE =
  "A separate fictional review concerns one product division, but the board has not offered any asset for sale.";
export const NOT_A_WITHDRAWAL =
  "No new transaction was announced. This notice does not cancel any prior action or verify current sale interest.";

export const sha256 = (content: string | Uint8Array) =>
  createHash("sha256").update(content).digest("hex");

export function savedPress(
  publication: string | undefined,
  disclosure: string,
  heading = "Investor notices",
) {
  return [
    "<!doctype html>",
    '<html lang="en"><head><title>Fictional Sable company notices</title>',
    publication
      ? `<meta property="article:published_time" content="${publication}">`
      : "",
    "</head>",
    `<body><main><article><h1>${heading}</h1>`,
    `<p>${disclosure}</p>`,
    "<p>This is invented test evidence, not a statement by an actual issuer.</p>",
    "</article></main></body></html>",
  ].join("\n");
}

export const FIRST_HTML = savedPress(FIRST_PUBLISHED_ON, FIRST_PASSAGE);
export const NEXT_HTML = savedPress(NEXT_PUBLISHED_ON, NEXT_PASSAGE);
export const DATE_ONLY_HTML = savedPress(DATE_ONLY, NEXT_PASSAGE);
export const NO_PUBLICATION_HTML = savedPress(undefined, NEXT_PASSAGE);
export const QUIET_HTML = savedPress(NEXT_PUBLISHED_ON, NOT_A_WITHDRAWAL);
export const CHANGED_BYTES_SAME_PASSAGE = FIRST_HTML + "\n";
export const PREDEFINED_LOCATOR = {
  kind: "passage" as const,
  container: "article" as const,
  paragraphIndex: 1,
  heading: "Investor notices",
};

export const SOURCE_ORACLE = {
  first: {
    eventId: FIRST_EVENT_ID,
    eventOn: FIRST_EVENT_ON,
    publisherInstant: FIRST_PUBLISHED_ON,
    captureInstant: FIRST_CAPTURED_ON,
    analystAvailability: FIRST_AVAILABLE_ON,
    captureSha256: sha256(FIRST_HTML),
    witnessSha256: sha256(FIRST_PASSAGE),
  },
  next: {
    eventId: NEXT_EVENT_ID,
    eventOn: NEXT_EVENT_ON,
    publisherInstant: NEXT_PUBLISHED_ON,
    captureInstant: NEXT_CAPTURED_ON,
    analystAvailability: NEXT_AVAILABLE_ON,
    captureSha256: sha256(NEXT_HTML),
    witnessSha256: sha256(NEXT_PASSAGE),
  },
} as const;

export const EXPECTED_NOVELTY = {
  priorVisible: [APPROVED_ISSUER + "/" + FIRST_EVENT_ID],
  nextVisible: [
    APPROVED_ISSUER + "/" + FIRST_EVENT_ID,
    APPROVED_ISSUER + "/" + NEXT_EVENT_ID,
  ],
  firstReview:
    "not-reobserved means absent from the supplied current packet, never withdrawn",
  nextReview:
    "a +1 ms available witness must not be visible in the prior snapshot",
} as const;

const POLICY_START = "2027-02-01T00:00:00.000Z";
const POLICY_END = "2027-03-01T00:00:00.000Z";
export const MIN_INTERVAL_SECONDS = 86_400;

export const APPROVED_POLICY = {
  sourceId: SOURCE_ID,
  companyId: APPROVED_ISSUER,
  url: URL,
  kind: "press-release" as const,
  sourceKind: "primary" as const,
  approval: {
    status: "approved" as const,
    reviewedAt: POLICY_START,
    expiresAt: POLICY_END,
  },
  robots: {
    status: "allowed" as const,
    checkedAt: POLICY_START,
    expiresAt: POLICY_END,
  },
  minIntervalSeconds: MIN_INTERVAL_SECONDS,
  retry: {
    baseSeconds: 60,
    maxSeconds: 300,
    maxConsecutiveFailures: 3,
  },
};

export const REGISTRY = [
  APPROVED_POLICY,
  {
    ...APPROVED_POLICY,
    sourceId: OTHER_SOURCE_ID,
    companyId: OTHER_ISSUER,
    url: OTHER_URL,
  },
] as const;

export const FIRST_REVIEWED_ON = "2027-02-12T09:00:00.000Z";
export const NEXT_REVIEWED_ON = "2027-02-15T13:00:00.000Z";
export const FIRST_PACKET_SOURCE = "fictional-sable-first-citation";
export const NEXT_PACKET_SOURCE = "fictional-sable-next-citation";
export const CANDIDATE_SELECTION = { kind: "passage", index: 0 } as const;

export function delivered(sourceUrl: string, fetchedOn: string, html: string) {
  return {
    kind: "delivered" as const,
    sourceUrl,
    status: 200,
    contentType: MIME,
    body: new TextEncoder().encode(html),
    robots: "allowed" as const,
    redirected: false,
    authenticated: false,
    fetchedOn,
  };
}
