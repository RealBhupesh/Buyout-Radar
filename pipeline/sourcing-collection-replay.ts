import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import {
  assessEvidenceLineage,
  type OfflineReplayLineage,
} from "./sourcing/evidence-lineage.ts";
import { prepareSourcingInbox } from "./sourcing/inbox.ts";
import {
  replayApprovedCollection,
  stageCollectedSourcingWitness,
} from "./sourcing/offline-collection.ts";
import type { ApprovedCollectionSource } from "./sourcing/collection-policy.ts";

const registry: ApprovedCollectionSource[] = [
  {
    sourceId: "fixture-ir",
    companyId: "fixture-harbor",
    url: "https://issuer.invalid/ir/board-notice",
    kind: "press-release",
    sourceKind: "primary",
    approval: {
      status: "approved",
      reviewedAt: "2026-12-17T12:00:00Z",
      expiresAt: "2026-12-24T12:00:00Z",
    },
    robots: {
      status: "allowed",
      checkedAt: "2026-12-17T12:00:00Z",
      expiresAt: "2026-12-24T12:00:00Z",
    },
    minIntervalSeconds: 60,
    retry: { baseSeconds: 60, maxSeconds: 900, maxConsecutiveFailures: 4 },
  },
];
const publishedOn = "2026-12-18T08:00:00Z";

async function run() {
  if (process.argv.length !== 2) {
    console.error("Run the fixed offline fixture without arguments.");
    process.exitCode = 2;
    return;
  }
  // The only transport used here returns bytes constructed in memory. The
  // example annotations below are prewritten fictional reviewer choices.
  const one = (
    now: string,
    text: string,
    previous?: NonNullable<
      Awaited<ReturnType<typeof replayApprovedCollection>>["checkpoint"]
    >,
  ) =>
    replayApprovedCollection(
      { sourceId: "fixture-ir", now, previous },
      {
        registry,
        transport: ({ sourceUrl, now }) => ({
          kind: "delivered",
          sourceUrl,
          status: 200,
          fetchedOn: now,
          contentType: "text/html; charset=utf-8",
          robots: "allowed",
          redirected: false,
          authenticated: false,
          body: Buffer.from(
            '<html><head><title>Fictional Harbor notice</title><meta property="article:published_time" content="' +
              publishedOn +
              '"></head><body><article><h1>Board notice</h1><p>' +
              text +
              "</p></article></body></html>",
            "utf8",
          ),
        }),
      },
    );
  const prior = await one(
    "2026-12-18T09:00:00Z",
    "The fictional board opened a strategic review of the packaging division. No sale was approved.",
  );
  if (prior.status !== "captured") throw new Error("prior replay held");
  const current = await one(
    "2026-12-19T09:00:00Z",
    "The fictional board continued the strategic review and named the packaging and logistics divisions. No sale was approved.",
    prior.checkpoint,
  );
  if (current.status !== "captured") throw new Error("current replay held");
  const stage = (collected: typeof prior, reviewedOn: string) =>
    stageCollectedSourcingWitness(
      collected,
      {
        decision: "include",
        expectedReceiptSha256: collected.receiptSha256,
        expectedCaptureSha256: collected.receipt.htmlSha256,
        companyId: "fixture-harbor",
        packetSourceId: "fixture-board-notice",
        selection: { kind: "passage", index: 0 },
        eventId: "fixture-packaging-review",
        eventKind: "strategic-review",
        eventOn: "2026-12-18T07:30:00Z",
        availableOn: reviewedOn,
        reviewedOn,
      },
      { registry },
    );
  const before = stage(prior, "2026-12-18T09:01:00Z");
  const after = stage(current, "2026-12-19T09:01:00Z");
  if (before.status !== "candidate" || after.status !== "candidate")
    throw new Error("fixture review held");
  const snapshot = (id: string, candidate: typeof before) => ({
    snapshotId: id,
    packet: {
      schemaVersion: 1,
      // Use the strict timestamp/source validation rules in the numeric engine.
      // The surrounding replay and output explicitly remain fictional.
      mode: "filing",
      asOf: candidate.reviewedOn,
      lookbackDays: 30,
      sources: [candidate.source],
      observations: [candidate.observation],
    },
  });
  const result = prepareSourcingInbox(
    {
      schemaVersion: 1,
      scopeId: "offline-replay-example",
      prior: snapshot("fixture-first", before),
      current: snapshot("fixture-second", after),
    },
    { allowedHosts: ["issuer.invalid"] },
  );
  if (!result.comparison || result.comparison.status !== "ok")
    throw new Error("fixture inbox held");
  const receipts = [
    { collected: prior, staged: before },
    { collected: current, staged: after },
  ].map(({ collected, staged }) => {
    const { receipt, receiptSha256 } = collected;
    const claim: OfflineReplayLineage = {
      schemaVersion: 1,
      subject: "source-capture",
      origin: "offline-replay",
      scopeId: "offline-replay-example",
      sourceId: receipt.sourceId,
      companyId: receipt.companyId,
      sourceUrl: receipt.sourceUrl,
      artifactSha256: receipt.htmlSha256,
      excerptSha256: staged.source.sha256,
      policySha256: receipt.policySha256,
      receiptSha256,
      capturedOn: receipt.fetchedOn,
      availableOn: staged.observation.availableOn,
    };
    const expected: OfflineReplayLineage = {
      schemaVersion: 1,
      subject: "source-capture",
      origin: "offline-replay",
      scopeId: "offline-replay-example",
      sourceId: registry[0].sourceId,
      companyId: registry[0].companyId,
      sourceUrl: registry[0].url,
      artifactSha256: createHash("sha256")
        .update(collected.capture.html, "utf8")
        .digest("hex"),
      excerptSha256: createHash("sha256")
        .update(staged.source.excerpt, "utf8")
        .digest("hex"),
      policySha256: collected.checkpoint.policySha256,
      receiptSha256: createHash("sha256")
        .update(JSON.stringify(receipt), "utf8")
        .digest("hex"),
      capturedOn: collected.checkpoint.lastAttemptAt,
      availableOn: staged.reviewedOn,
    };
    const lineage = assessEvidenceLineage(claim, {
      purpose: "offline-review",
      asOf: staged.reviewedOn,
      expected,
    });
    if (lineage.status !== "offline-review-only")
      throw new Error("fixture lineage held");
    return { ...receipt, receiptSha256, lineage };
  });
  console.log(
    JSON.stringify({
      mode: "fictional-offline-replay",
      boundary:
        "Fixed in-memory response bytes and prewritten fictional human choices. No retrieval, live event or ranking approval.",
      receipts,
      review: [before, after].map(({ reviewedOn, observation, source }) => ({
        reviewedOn,
        eventId: observation.eventId,
        eventOn: observation.eventOn,
        publishedOn: source.publishedOn,
        availableOn: observation.availableOn,
        excerptSha256: source.sha256,
      })),
      comparison: result.comparison.rows.map(({ id, status, reason }) => ({
        id,
        status,
        reason,
      })),
    }),
  );
}

try {
  await run();
} catch {
  console.error("The fixed offline collection replay did not complete.");
  process.exitCode = 1;
}
