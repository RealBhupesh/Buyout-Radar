import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { prepareSourcingInbox } from "../../pipeline/sourcing/inbox.ts";
import {
  replayApprovedCollection,
  stageCollectedSourcingWitness,
} from "../../pipeline/sourcing/offline-collection.ts";

const sourceId = "release-notice";
const companyId = "fictional-stone";
const sourceUrl = "https://release.issuer.invalid/notices/review";
const host = "release.issuer.invalid";
const now = "2025-10-17T07:40:05.000Z";
const publishedOn = "2025-10-16T16:00:00.000Z";
const availableOn = "2025-10-17T07:50:00.000Z";
const policy = {
  sourceId,
  companyId,
  url: sourceUrl,
  kind: "press-release",
  sourceKind: "primary",
  approval: {
    status: "approved",
    reviewedAt: "2025-10-15T10:00:00.000Z",
    expiresAt: "2025-10-18T10:00:00.000Z",
  },
  robots: {
    status: "allowed",
    checkedAt: "2025-10-17T07:30:00.000Z",
    expiresAt: "2025-10-17T09:00:00.000Z",
  },
  minIntervalSeconds: 900,
  retry: {
    baseSeconds: 60,
    maxSeconds: 900,
    maxConsecutiveFailures: 3,
  },
} as const;
const registry = [policy];
const witnessText =
  "The fictional board started a strategic review of the pottery unit. It did not announce a sale.";
const html = `<!doctype html><html lang="en">
<head>
<title>Fictional Stone · Review notice</title>
<meta property="article:published_time" content="${publishedOn}">
</head>
<body><main><article><h1>Fictional Stone · Review notice</h1>
<p>${witnessText}</p>
</article></main><footer>WRITE_SIDE_EFFECT_MARKER</footer></body></html>`;
const hash = (input: string) =>
  createHash("sha256").update(input, "utf8").digest("hex");

async function lifecycle() {
  let transportCalls = 0;
  const captured = await replayApprovedCollection(
    { sourceId, now },
    {
      registry,
      transport: (request) => {
        transportCalls++;
        assert.equal(request.sourceId, sourceId);
        assert.equal(request.sourceUrl, sourceUrl);
        assert.equal(request.now, now);
        return {
          kind: "delivered",
          sourceUrl,
          fetchedOn: now,
          status: 200,
          contentType: "text/html; charset=UTF-8",
          body: Buffer.from(html, "utf8"),
          robots: "allowed",
          redirected: false,
          authenticated: false,
        };
      },
    },
  );
  if (captured.status !== "captured") {
    throw new Error(
      "Fictional collection did not produce a receipt: " + captured.reason,
    );
  }
  assert.equal(captured.receipt.htmlSha256, hash(html));
  assert.equal(captured.receipt.byteCount, Buffer.byteLength(html));
  assert.equal(captured.receipt.fetchedOn, now);
  assert.equal(captured.report.source?.publishedAt, publishedOn);
  assert.equal(Object.hasOwn(captured, "observation"), false);

  const review = {
    decision: "include",
    expectedReceiptSha256: captured.receiptSha256,
    expectedCaptureSha256: captured.receipt.htmlSha256,
    companyId,
    packetSourceId: "release-verified-witness",
    selection: { kind: "passage", index: 0 },
    eventId: "pottery-unit-review",
    eventKind: "strategic-review",
    eventOn: "2025-10-16T15:30:00.000Z",
    availableOn,
    reviewedOn: "2025-10-17T08:00:00.000Z",
  } as const;
  const draft = stageCollectedSourcingWitness(captured, review, { registry });
  const withheld = stageCollectedSourcingWitness(
    captured,
    { ...review, decision: "hold" },
    { registry },
  );
  assert.deepEqual(withheld, {
    status: "held",
    reason: "explicit-review-required",
  });
  assert.equal(Object.hasOwn(withheld, "source"), false);
  const badPin = stageCollectedSourcingWitness(
    captured,
    { ...review, expectedReceiptSha256: "0".repeat(64) },
    { registry },
  );
  assert.deepEqual(badPin, { status: "held", reason: "receipt-pin-mismatch" });
  assert.equal(Object.hasOwn(badPin, "observation"), false);
  if (draft.status !== "candidate") {
    throw new Error(
      "Explicit fictional evidence review did not produce a draft",
    );
  }
  assert.equal(draft.source.sha256, hash(witnessText));
  assert.equal(draft.observation.availableOn, availableOn);
  const packet = {
    schemaVersion: 1,
    mode: "filing",
    lookbackDays: 30,
    sources: [draft.source],
    observations: [draft.observation],
  };
  const inbox = prepareSourcingInbox(
    {
      schemaVersion: 1,
      scopeId: "fictional-collection-release",
      prior: {
        snapshotId: "before-availability",
        packet: { ...packet, asOf: "2025-10-17T07:49:59.999Z" },
      },
      current: {
        snapshotId: "at-availability",
        packet: { ...packet, asOf: availableOn },
      },
    },
    { allowedHosts: [host] },
  );
  assert.equal(inbox.status, "ok");
  assert.equal(inbox.comparison?.rows.length, 1);
  const row = inbox.comparison?.rows[0];
  assert.equal(row?.companyId, companyId);
  assert.equal(row?.eventId, review.eventId);
  assert.equal(row?.before, null);
  assert.equal(row?.after?.trigger.firstAvailableOn, availableOn);

  return {
    transportCalls,
    receipt: captured.receipt,
    receiptSha256: captured.receiptSha256,
    sourceSha256: draft.source.sha256,
    locator: draft.observation.locator,
    rowStatus: row?.status,
    snapshotId: inbox.current?.snapshotId,
  };
}

async function unavailable() {
  let transportCalls = 0;
  const omitted = await replayApprovedCollection(
    { sourceId, now },
    { registry },
  );
  const thrown = await replayApprovedCollection(
    { sourceId, now },
    {
      registry,
      transport: () => {
        transportCalls++;
        throw new Error("not-a-public-error");
      },
    },
  );
  let aborted = false;
  const stalled = await replayApprovedCollection(
    { sourceId, now },
    {
      registry,
      timeoutMs: 25,
      transport: ({ signal }) => {
        transportCalls++;
        signal.addEventListener(
          "abort",
          () => {
            aborted = true;
          },
          { once: true },
        );
        return new Promise(() => {});
      },
    },
  );
  if (
    omitted.status !== "held" ||
    thrown.status !== "held" ||
    stalled.status !== "held"
  ) {
    throw new Error("Failed replay must not produce a receipt");
  }
  assert.equal(omitted.reason, "transport-not-configured");
  assert.equal(Object.hasOwn(omitted, "checkpoint"), false);
  assert.equal(thrown.reason, "transport-unavailable");
  assert.equal(stalled.reason, "transport-timeout");
  assert.equal(aborted, true);
  for (const attempted of [thrown, stalled]) {
    assert.equal(attempted.checkpoint?.lastAttemptAt, now);
    assert.equal(attempted.checkpoint?.consecutiveFailures, 1);
    assert.equal(attempted.checkpoint?.lastOutcome, "transient-failure");
  }
  for (const held of [omitted, thrown, stalled]) {
    assert.equal(held.status, "held");
    for (const field of [
      "receipt",
      "report",
      "capture",
      "source",
      "observation",
    ]) {
      assert.equal(Object.hasOwn(held, field), false);
    }
  }
  return {
    omittedStatus: omitted.status,
    thrownStatus: thrown.status,
    stalledStatus: stalled.status,
    aborted,
    transportCalls,
  };
}

const mode = process.argv[2];
if (mode !== "lifecycle" && mode !== "failure") {
  throw new Error("Release fixture expects lifecycle or failure.");
}
console.log(
  JSON.stringify(await (mode === "lifecycle" ? lifecycle() : unavailable())),
);
