import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import type { SourcingKind } from "../../packages/engine/src/sourcing.ts";
import {
  planOfflineCollection,
  type ApprovedCollectionSource,
  type CollectionCheckpoint,
} from "./collection-policy.ts";
import { validateOfflineCollectionResponse } from "./collection-response.ts";
import {
  parseCorporateHtml,
  type CorporateHtmlInput,
  type CorporateHtmlReport,
} from "./corporate-html.ts";
import { prepareCorporatePacketWitness } from "./corporate-packet-witness.ts";
import type { PacketSource } from "./packet-provenance.ts";

const hash = (input: string) =>
  createHash("sha256").update(input, "utf8").digest("hex");
const slug = (value: unknown): value is string =>
  typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,69}$/.test(value);
const kinds = new Set<SourcingKind>([
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
]);

export interface CollectionReceipt {
  schemaVersion: 1;
  sourceId: string;
  companyId: string;
  sourceUrl: string;
  parserKind: CorporateHtmlInput["kind"];
  sourceKind: PacketSource["kind"];
  policySha256: string;
  fetchedOn: string;
  htmlSha256: string;
  byteCount: number;
  contentType: string;
}

export type OfflineCollectionReplay =
  | {
      status: "held";
      reason: string;
      checkpoint?: CollectionCheckpoint;
      nextEligibleAt?: string;
    }
  | {
      status: "captured";
      mode: "offline-replay";
      receipt: CollectionReceipt;
      receiptSha256: string;
      capture: CorporateHtmlInput;
      checkpoint: CollectionCheckpoint;
      report: CorporateHtmlReport;
    };

export type ReplayTransport = (request: {
  sourceId: string;
  sourceUrl: string;
  now: string;
  signal: AbortSignal;
}) => Promise<unknown> | unknown;

const timedOut = Object.freeze({ kind: "held", reason: "timeout" });

async function replayTransport(
  request: { sourceId: string; sourceUrl: string; now: string },
  transport: ReplayTransport,
  timeoutMs: number,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(() =>
        transport({ ...request, signal: controller.signal }),
      ),
      new Promise<unknown>((resolve) => {
        timer = setTimeout(() => {
          resolve(timedOut);
          controller.abort();
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function replayApprovedCollection(
  input: { sourceId: string; now: string; previous?: CollectionCheckpoint },
  dependencies: {
    registry: readonly ApprovedCollectionSource[];
    transport?: ReplayTransport;
    timeoutMs?: number;
  },
): Promise<OfflineCollectionReplay> {
  const plan = planOfflineCollection(input, dependencies.registry);
  if (plan.status === "held") return plan;
  if (typeof dependencies.transport !== "function")
    return { status: "held", reason: "transport-not-configured" };
  const timeoutMs = dependencies.timeoutMs ?? 1000;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 25 || timeoutMs > 2500)
    return { status: "held", reason: "invalid-replay-deadline" };

  const { source, now } = plan;
  const checkpoint = (
    lastOutcome: CollectionCheckpoint["lastOutcome"],
  ): CollectionCheckpoint => ({
    sourceId: source.sourceId,
    url: source.url,
    policySha256: source.policySha256,
    lastAttemptAt: now,
    lastOutcome,
    consecutiveFailures:
      lastOutcome === "succeeded"
        ? 0
        : (input.previous?.consecutiveFailures ?? 0) + 1,
  });
  let response: unknown;
  try {
    response = await replayTransport(
      { sourceId: source.sourceId, sourceUrl: source.url, now },
      dependencies.transport,
      timeoutMs,
    );
  } catch {
    return {
      status: "held",
      reason: "transport-unavailable",
      checkpoint: checkpoint("transient-failure"),
    };
  }
  if (response === timedOut)
    return {
      status: "held",
      reason: "transport-timeout",
      checkpoint: checkpoint("transient-failure"),
    };

  const body = validateOfflineCollectionResponse(
    { sourceUrl: source.url, fetchedOn: now },
    response,
  );
  if (body.status === "held") {
    const retryable = new Set<string>([
      "timeout",
      "unavailable",
      "transport-timeout",
      "transport-unavailable",
      "temporarily-unavailable",
    ]).has(body.reason);
    return {
      status: "held",
      reason: body.reason,
      checkpoint: checkpoint(
        retryable ? "transient-failure" : "permanent-failure",
      ),
    };
  }
  const receipt: CollectionReceipt = {
    schemaVersion: 1,
    sourceId: source.sourceId,
    companyId: source.companyId,
    sourceUrl: body.sourceUrl,
    parserKind: source.kind,
    sourceKind: source.sourceKind,
    policySha256: source.policySha256,
    fetchedOn: body.fetchedOn,
    htmlSha256: body.sha256,
    byteCount: body.byteCount,
    contentType: body.contentType,
  };
  const capture = {
    sourceUrl: receipt.sourceUrl,
    kind: receipt.parserKind,
    fetchedOn: receipt.fetchedOn,
    html: body.bodyText,
  };
  return {
    status: "captured",
    mode: "offline-replay",
    receipt,
    receiptSha256: hash(JSON.stringify(receipt)),
    capture,
    checkpoint: checkpoint("succeeded"),
    report: parseCorporateHtml(capture, {
      allowedHosts: [new URL(source.url).hostname],
    }),
  };
}

interface CollectionReview {
  decision: "include" | "hold";
  expectedReceiptSha256: string;
  expectedCaptureSha256: string;
  companyId: string;
  packetSourceId: string;
  selection: { kind: "fact" | "passage"; index: number };
  eventId: string;
  eventKind: SourcingKind;
  eventOn: string;
  availableOn: string;
  reviewedOn: string;
}

function utc(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^(?:19\d{2}|20\d{2}|2100)-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(
      value,
    )
  )
    return null;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  const canonical = parsed.toISOString();
  return canonical.slice(0, 19) === value.slice(0, 19) ? canonical : null;
}

export function stageCollectedSourcingWitness(
  collected: OfflineCollectionReplay,
  review: CollectionReview,
  context: { registry: readonly ApprovedCollectionSource[] },
) {
  const held = (reason: string) => ({ status: "held" as const, reason });
  if (review.decision !== "include") return held("explicit-review-required");
  if (collected.status !== "captured" || collected.mode !== "offline-replay")
    return held("capture-not-available");

  const { receipt, capture, receiptSha256 } = collected;
  if (
    !/^[a-f0-9]{64}$/.test(review.expectedReceiptSha256) ||
    review.expectedReceiptSha256 !== receiptSha256 ||
    hash(JSON.stringify(receipt)) !== receiptSha256
  )
    return held("receipt-pin-mismatch");
  if (
    review.companyId !== receipt.companyId ||
    !slug(review.companyId) ||
    !slug(review.eventId) ||
    !slug(review.packetSourceId) ||
    !kinds.has(review.eventKind)
  )
    return held("unapproved-event-scope");
  const reviewedOn = utc(review.reviewedOn);
  const eventOn = utc(review.eventOn);
  const availableOn = utc(review.availableOn);
  const fetchedOn = utc(receipt.fetchedOn);
  if (
    !reviewedOn ||
    !eventOn ||
    !availableOn ||
    !fetchedOn ||
    availableOn < fetchedOn ||
    availableOn > reviewedOn ||
    eventOn > availableOn
  )
    return held("invalid-review-chronology");

  const capturePolicy = planOfflineCollection(
    { sourceId: receipt.sourceId, now: fetchedOn },
    context.registry,
  );
  if (
    capturePolicy.status !== "ready" ||
    capturePolicy.source.policySha256 !== receipt.policySha256
  )
    return held("capture-outside-approved-policy");
  const checkedPolicy = planOfflineCollection(
    { sourceId: receipt.sourceId, now: reviewedOn },
    context.registry,
  );
  if (
    checkedPolicy.status !== "ready" ||
    checkedPolicy.source.policySha256 !== receipt.policySha256 ||
    checkedPolicy.source.url !== receipt.sourceUrl ||
    checkedPolicy.source.companyId !== receipt.companyId ||
    checkedPolicy.source.kind !== receipt.parserKind ||
    checkedPolicy.source.sourceKind !== receipt.sourceKind
  )
    return held("policy-changed-or-unapproved");
  if (
    receipt.schemaVersion !== 1 ||
    capture.sourceUrl !== receipt.sourceUrl ||
    capture.kind !== receipt.parserKind ||
    capture.fetchedOn !== receipt.fetchedOn ||
    typeof capture.html !== "string" ||
    capture.html.length > 512 * 1024 ||
    Buffer.byteLength(capture.html, "utf8") !== receipt.byteCount ||
    review.expectedCaptureSha256 !== receipt.htmlSha256
  )
    return held("capture-pin-mismatch");

  const evidence = prepareCorporatePacketWitness(capture, review.selection, {
    sourceId: review.packetSourceId,
    evidenceKind: receipt.sourceKind,
    expectedCaptureSha256: review.expectedCaptureSha256,
    allowedHosts: [new URL(receipt.sourceUrl).hostname],
  });
  if (evidence.status !== "needs-event-review") return held(evidence.issue);
  if (
    eventOn > evidence.source.publishedOn ||
    availableOn < evidence.source.publishedOn
  )
    return held("invalid-publication-chronology");
  const original = evidence.evidence.locator;
  const locator =
    original.kind === "table-cell"
      ? "table " +
        original.tableIndex +
        " row " +
        original.rowIndex +
        " column " +
        original.columnIndex
      : original.container + " paragraph " + original.paragraphIndex;
  return {
    status: "candidate" as const,
    mode: "offline-replay" as const,
    source: evidence.source,
    observation: {
      companyId: review.companyId,
      eventId: review.eventId,
      kind: review.eventKind,
      eventOn,
      availableOn,
      sourceId: evidence.source.sourceId,
      locator,
    },
    evidence: evidence.evidence,
    receiptSha256,
    reviewedOn,
    boundary:
      "Fictional replay and explicit analyst labeling only. Not live data, publisher authentication, ranking approval or proof of a transaction. No packet is admitted automatically.",
  };
}
