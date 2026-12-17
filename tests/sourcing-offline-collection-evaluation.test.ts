import { afterEach, describe, expect, it, vi } from "vitest";
import {
  replayApprovedCollection,
  stageCollectedSourcingWitness,
} from "../pipeline/sourcing/offline-collection.ts";
import { intakeSourcingPacket } from "../pipeline/sourcing/intake.ts";
import { prepareSourcingInbox } from "../pipeline/sourcing/inbox.ts";
import {
  APPROVED_ISSUER,
  APPROVED_POLICY,
  CANDIDATE_SELECTION,
  CHANGED_BYTES_SAME_PASSAGE,
  CURRENT_CUTOFF,
  DATE_ONLY,
  DATE_ONLY_HTML,
  EXPECTED_NOVELTY,
  FIRST_AVAILABLE_ON,
  FIRST_CAPTURED_ON,
  FIRST_EVENT_ID,
  FIRST_EVENT_ON,
  FIRST_HTML,
  FIRST_PACKET_SOURCE,
  FIRST_PASSAGE,
  FIRST_PUBLISHED_ON,
  FIRST_REVIEWED_ON,
  HOST,
  MIN_INTERVAL_SECONDS,
  NEXT_AVAILABLE_ON,
  NEXT_CAPTURE_ATTEMPT,
  NEXT_CAPTURED_ON,
  NEXT_EVENT_ID,
  NEXT_EVENT_ON,
  NEXT_HTML,
  NEXT_PACKET_SOURCE,
  NEXT_REVIEWED_ON,
  NO_PUBLICATION_HTML,
  OTHER_ISSUER,
  OTHER_SOURCE_ID,
  PREDEFINED_LOCATOR,
  PRIOR_CUTOFF,
  QUIET_HTML,
  REGISTRY,
  SCOPE_ID,
  SOURCE_ID,
  SOURCE_ORACLE,
  URL,
  WAY_TOO_SOON,
  delivered,
  sha256,
} from "./fixtures/sourcing-offline-collection-holdout.ts";

type Replay = Awaited<ReturnType<typeof replayApprovedCollection>>;
type Captured = Extract<Replay, { status: "captured" }>;
type Request = Parameters<typeof replayApprovedCollection>[0];
type Transport = NonNullable<
  Parameters<typeof replayApprovedCollection>[1]["transport"]
>;
type Draft = Parameters<typeof stageCollectedSourcingWitness>[1];
type Staged = ReturnType<typeof stageCollectedSourcingWitness>;
type Candidate = Extract<Staged, { status: "candidate" }>;

const policy = { allowedHosts: [HOST] };
const transport = (html: string) =>
  vi.fn<Transport>(async ({ sourceUrl, now }) =>
    delivered(sourceUrl, now, html),
  );
const firstRequest: Request = { sourceId: SOURCE_ID, now: FIRST_CAPTURED_ON };

function captured(result: Replay): Captured {
  expect(result.status).toBe("captured");
  if (result.status !== "captured") throw new Error(result.reason);
  return result;
}

function candidate(result: Staged): Candidate {
  expect(result.status).toBe("candidate");
  if (result.status !== "candidate") throw new Error(result.reason);
  return result;
}
function expectHeld(result: Replay | Staged) {
  expect(result.status).toBe("held");
  expect(result).not.toHaveProperty("observation");
  expect(result).not.toHaveProperty("source");
  expect(result).not.toHaveProperty("capture");
}

async function capture(html = FIRST_HTML, request: Request = firstRequest) {
  return captured(
    await replayApprovedCollection(request, {
      registry: REGISTRY,
      transport: transport(html),
    }),
  );
}

function humanDraft(
  collection: Captured,
  next = false,
  overrides: Partial<Draft> = {},
): Draft {
  return {
    decision: "include",
    expectedReceiptSha256: collection.receiptSha256,
    expectedCaptureSha256: collection.receipt.htmlSha256,
    companyId: APPROVED_ISSUER,
    packetSourceId: next ? NEXT_PACKET_SOURCE : FIRST_PACKET_SOURCE,
    selection: CANDIDATE_SELECTION,
    eventId: next ? NEXT_EVENT_ID : FIRST_EVENT_ID,
    eventKind: "strategic-review",
    eventOn: next ? NEXT_EVENT_ON : FIRST_EVENT_ON,
    availableOn: next ? NEXT_AVAILABLE_ON : FIRST_AVAILABLE_ON,
    reviewedOn: next ? NEXT_REVIEWED_ON : FIRST_REVIEWED_ON,
    ...overrides,
  };
}

function packet(asOf: string, choices: Candidate[]) {
  return {
    schemaVersion: 1,
    mode: "filing",
    asOf,
    lookbackDays: 90,
    sources: choices.map((chosen) => chosen.source),
    observations: choices.map((chosen) => chosen.observation),
  };
}

function inbox(
  prior: ReturnType<typeof packet>,
  current: ReturnType<typeof packet>,
) {
  return prepareSourcingInbox(
    {
      schemaVersion: 1,
      scopeId: SCOPE_ID,
      prior: { snapshotId: "frozen-first-collection", packet: prior },
      current: { snapshotId: "frozen-next-collection", packet: current },
    },
    policy,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("independent offline collection → authorized evidence → sourcing inbox", () => {
  it("uses only an injected transport and pins separately authorized source bytes and the selected witness", async () => {
    const forbiddenNetwork = vi.fn(() => {
      throw new Error("This integration fixture must stay offline.");
    });
    vi.stubGlobal("fetch", forbiddenNetwork);
    const injected = transport(FIRST_HTML);
    const collection = captured(
      await replayApprovedCollection(firstRequest, {
        registry: REGISTRY,
        transport: injected,
      }),
    );
    expect(injected).toHaveBeenCalledTimes(1);
    expect(injected.mock.calls[0][0]).toMatchObject({
      sourceId: SOURCE_ID,
      sourceUrl: URL,
      now: FIRST_CAPTURED_ON,
    });
    expect(collection.receipt).toMatchObject({
      schemaVersion: 1,
      sourceId: SOURCE_ID,
      sourceUrl: URL,
      companyId: APPROVED_ISSUER,
      sourceKind: "primary",
      parserKind: "press-release",
      fetchedOn: FIRST_CAPTURED_ON,
      htmlSha256: SOURCE_ORACLE.first.captureSha256,
      byteCount: new TextEncoder().encode(FIRST_HTML).byteLength,
    });
    expect(collection.receiptSha256).toBe(
      sha256(JSON.stringify(collection.receipt)),
    );
    expect(collection.capture).toMatchObject({
      html: FIRST_HTML,
      sourceUrl: URL,
      fetchedOn: FIRST_CAPTURED_ON,
    });
    expect(collection.report).toMatchObject({
      status: "parsed",
      source: { publishedAt: FIRST_PUBLISHED_ON },
    });
    expect(collection.report.passages[0].locator).toMatchObject(
      PREDEFINED_LOCATOR,
    );
    expect(collection).not.toHaveProperty("observation");

    const selected = candidate(
      stageCollectedSourcingWitness(collection, humanDraft(collection), {
        registry: REGISTRY,
      }),
    );
    expect(selected.source).toMatchObject({
      sourceId: FIRST_PACKET_SOURCE,
      url: URL,
      excerpt: FIRST_PASSAGE,
      sha256: SOURCE_ORACLE.first.witnessSha256,
      publishedOn: FIRST_PUBLISHED_ON,
    });
    expect(selected.source.sha256).not.toBe(collection.receipt.htmlSha256);
    expect(selected.observation).toMatchObject({
      companyId: APPROVED_ISSUER,
      sourceId: FIRST_PACKET_SOURCE,
      eventId: FIRST_EVENT_ID,
      kind: "strategic-review",
      eventOn: FIRST_EVENT_ON,
      availableOn: FIRST_AVAILABLE_ON,
    });
    expect(selected.observation.locator.length).toBeGreaterThan(0);
    expect(forbiddenNetwork).not.toHaveBeenCalled();
  });

  it("keeps exact +1 ms availability embargoed until the current snapshot, without using capture as availability", async () => {
    const first = await capture();
    const later = await capture(NEXT_HTML, {
      sourceId: SOURCE_ID,
      now: NEXT_CAPTURED_ON,
      previous: first.checkpoint,
    });
    const choices = [first, later].map((receipt, i) =>
      candidate(
        stageCollectedSourcingWitness(receipt, humanDraft(receipt, i === 1), {
          registry: REGISTRY,
        }),
      ),
    );
    const priorPacket = packet(PRIOR_CUTOFF, choices);
    const currentPacket = packet(CURRENT_CUTOFF, choices);
    const before = intakeSourcingPacket(priorPacket, policy);
    const after = intakeSourcingPacket(currentPacket, policy);
    expect(before.status).toBe("ok");
    expect(after.status).toBe("ok");
    expect(before.report?.counts.future).toBe(1);
    expect(after.report?.counts.future).toBe(0);
    expect(
      before.report?.candidates.flatMap((c) =>
        c.triggers.map((t) => t.dedupeKey),
      ),
    ).toEqual(EXPECTED_NOVELTY.priorVisible);
    expect(
      after.report?.candidates
        .flatMap((c) => c.triggers.map((t) => t.dedupeKey))
        .sort(),
    ).toEqual([...EXPECTED_NOVELTY.nextVisible].sort());

    const compared = inbox(priorPacket, currentPacket);
    expect(compared.status).toBe("ok");
    const rows = compared.comparison?.rows ?? [];
    expect(rows.find((row) => row.eventId === FIRST_EVENT_ID)?.status).toBe(
      "unchanged",
    );
    const newlyVisible = rows.find((row) => row.eventId === NEXT_EVENT_ID);
    expect(newlyVisible).toMatchObject({
      status: "new",
      before: null,
      after: { trigger: { firstAvailableOn: NEXT_AVAILABLE_ON } },
    });
    expect(newlyVisible?.after?.trigger.firstAvailableOn).not.toBe(
      NEXT_CAPTURED_ON,
    );
    expect(JSON.stringify(inbox(priorPacket, currentPacket))).toBe(
      JSON.stringify(compared),
    );
  });

  it("does not infer publication from a date-only notice, capture, or a missing publication field", async () => {
    const datedOnly = await capture(DATE_ONLY_HTML, {
      sourceId: SOURCE_ID,
      now: NEXT_CAPTURED_ON,
    });
    expect(datedOnly.report.source).toMatchObject({
      publishedOn: DATE_ONLY,
      publishedAt: null,
      fetchedOn: NEXT_CAPTURED_ON,
    });
    expectHeld(
      stageCollectedSourcingWitness(datedOnly, humanDraft(datedOnly, true), {
        registry: REGISTRY,
      }),
    );
    const undated = await capture(NO_PUBLICATION_HTML, {
      sourceId: SOURCE_ID,
      now: NEXT_CAPTURED_ON,
    });
    expect(undated.report.source).toMatchObject({
      publishedOn: null,
      publishedAt: null,
      fetchedOn: NEXT_CAPTURED_ON,
    });
    expectHeld(
      stageCollectedSourcingWitness(undated, humanDraft(undated, true), {
        registry: REGISTRY,
      }),
    );
  });

  it("requires independently supplied, chronological availability and an affirmative review decision", async () => {
    const collection = await capture();
    for (const bad of [
      { decision: "hold" },
      { availableOn: "" },
      { availableOn: "2027-02-12" },
      { availableOn: FIRST_PUBLISHED_ON },
      { availableOn: "2027-02-12T09:00:00.001Z" },
      { reviewedOn: FIRST_PUBLISHED_ON },
    ] as Partial<Draft>[]) {
      expectHeld(
        stageCollectedSourcingWitness(
          collection,
          humanDraft(collection, false, bad),
          { registry: REGISTRY },
        ),
      );
    }
    expect(
      candidate(
        stageCollectedSourcingWitness(collection, humanDraft(collection), {
          registry: REGISTRY,
        }),
      ).observation.availableOn,
    ).toBe(FIRST_AVAILABLE_ON);
  });

  it("holds unknown source IDs before injection and mismatched human classifications on an approved shared host", async () => {
    const injected = transport(FIRST_HTML);
    expectHeld(
      await replayApprovedCollection(
        { ...firstRequest, sourceId: "unregistered-fictional-source" },
        { registry: REGISTRY, transport: injected },
      ),
    );
    expect(injected).not.toHaveBeenCalled();
    const collection = await capture();
    expectHeld(
      stageCollectedSourcingWitness(
        collection,
        humanDraft(collection, false, { companyId: OTHER_ISSUER }),
        { registry: REGISTRY },
      ),
    );
    const other = await capture(FIRST_HTML, {
      sourceId: OTHER_SOURCE_ID,
      now: FIRST_CAPTURED_ON,
    });
    expect(other.receipt.companyId).toBe(OTHER_ISSUER);
    expectHeld(
      stageCollectedSourcingWitness(other, humanDraft(other), {
        registry: REGISTRY,
      }),
    );
  });

  it("invalidates previous pins if bytes change even when the normalized selected passage does not", async () => {
    const before = await capture();
    const changed = await capture(CHANGED_BYTES_SAME_PASSAGE);
    expect(before.report.passages[0].excerptSha256).toBe(
      changed.report.passages[0].excerptSha256,
    );
    expect(changed.receipt.htmlSha256).not.toBe(before.receipt.htmlSha256);
    expect(changed.receiptSha256).not.toBe(before.receiptSha256);
    expectHeld(
      stageCollectedSourcingWitness(changed, humanDraft(before), {
        registry: REGISTRY,
      }),
    );
    expectHeld(
      stageCollectedSourcingWitness(
        changed,
        humanDraft(changed, false, {
          expectedReceiptSha256: before.receiptSha256,
        }),
        { registry: REGISTRY },
      ),
    );
    expectHeld(
      stageCollectedSourcingWitness(
        changed,
        humanDraft(changed, false, {
          expectedCaptureSha256: before.receipt.htmlSha256,
        }),
        { registry: REGISTRY },
      ),
    );
    expectHeld(
      stageCollectedSourcingWitness(
        {
          ...before,
          capture: { ...before.capture, html: CHANGED_BYTES_SAME_PASSAGE },
        },
        humanDraft(before),
        { registry: REGISTRY },
      ),
    );
    expect(
      candidate(
        stageCollectedSourcingWitness(changed, humanDraft(changed), {
          registry: REGISTRY,
        }),
      ).source.sha256,
    ).toBe(SOURCE_ORACLE.first.witnessSha256);
  });

  it("reparses the pinned HTML instead of copying a changed saved display report", async () => {
    const original = await capture();
    const copied = structuredClone(original);
    const invented =
      "A fictional edited display note falsely claims that a sale was verified.";
    copied.report.passages[0].text = invented;
    copied.report.passages[0].excerpt = invented;
    copied.report.passages[0].excerptSha256 = sha256(invented);

    const staged = candidate(
      stageCollectedSourcingWitness(copied, humanDraft(original), {
        registry: REGISTRY,
      }),
    );
    expect(staged.source.excerpt).toBe(FIRST_PASSAGE);
    expect(staged.source.sha256).toBe(SOURCE_ORACLE.first.witnessSha256);
    expect(JSON.stringify(staged)).not.toContain(invented);
  });

  it("holds a too-early repeat or revoked approval without claiming fresh evidence", async () => {
    const first = await capture();
    const forbiddenNetwork = vi.fn(() => {
      throw new Error("unexpected network");
    });
    vi.stubGlobal("fetch", forbiddenNetwork);
    const injected = transport(NEXT_HTML);
    const tooSoon = await replayApprovedCollection(
      {
        sourceId: SOURCE_ID,
        now: WAY_TOO_SOON,
        previous: first.checkpoint,
      },
      { registry: REGISTRY, transport: injected },
    );
    expectHeld(tooSoon);
    expect(tooSoon).toHaveProperty(
      "nextEligibleAt",
      new Date(
        Date.parse(FIRST_CAPTURED_ON) + MIN_INTERVAL_SECONDS * 1_000,
      ).toISOString(),
    );

    const revoked = [
      {
        ...APPROVED_POLICY,
        approval: { ...APPROVED_POLICY.approval, status: "revoked" as const },
      },
      REGISTRY[1],
    ];
    expectHeld(
      await replayApprovedCollection(
        {
          sourceId: SOURCE_ID,
          now: NEXT_CAPTURE_ATTEMPT,
          previous: first.checkpoint,
        },
        { registry: revoked, transport: injected },
      ),
    );
    expectHeld(
      stageCollectedSourcingWitness(first, humanDraft(first), {
        registry: revoked,
      }),
    );
    expect(injected).not.toHaveBeenCalled();
    expect(forbiddenNetwork).not.toHaveBeenCalled();
  });

  it("does not admit a pinned archive whose capture predates its source approval or robots window", async () => {
    for (const strictStart of [
      {
        ...APPROVED_POLICY,
        approval: {
          ...APPROVED_POLICY.approval,
          reviewedAt: FIRST_CAPTURED_ON,
        },
      },
      {
        ...APPROVED_POLICY,
        robots: { ...APPROVED_POLICY.robots, checkedAt: FIRST_CAPTURED_ON },
      },
    ]) {
      const registry = [strictStart, REGISTRY[1]];
      const onBoundary = captured(
        await replayApprovedCollection(firstRequest, {
          registry,
          transport: transport(FIRST_HTML),
        }),
      );
      expect(
        stageCollectedSourcingWitness(onBoundary, humanDraft(onBoundary), {
          registry,
        }).status,
      ).toBe("candidate");

      // Simulate a separately pinned offline archive descriptor carrying an
      // earlier captured stamp. The saved HTML and its exact content pin still
      // agree, and the permission is current at review, but it was not yet
      // current when this descriptor says those bytes were captured.
      const beforePolicy = new Date(
        Date.parse(FIRST_CAPTURED_ON) - 1,
      ).toISOString();
      const receipt = { ...onBoundary.receipt, fetchedOn: beforePolicy };
      const archive = {
        ...onBoundary,
        receipt,
        receiptSha256: sha256(JSON.stringify(receipt)),
        capture: { ...onBoundary.capture, fetchedOn: beforePolicy },
        checkpoint: { ...onBoundary.checkpoint, lastAttemptAt: beforePolicy },
      };
      expectHeld(
        stageCollectedSourcingWitness(archive, humanDraft(archive), {
          registry,
        }),
      );
    }
  });

  it("does not turn a quiet notice, held review, or non-reobservation into an invented withdrawal", async () => {
    const first = await capture();
    const prior = candidate(
      stageCollectedSourcingWitness(first, humanDraft(first), {
        registry: REGISTRY,
      }),
    );
    const quiet = await capture(QUIET_HTML, {
      sourceId: SOURCE_ID,
      now: NEXT_CAPTURED_ON,
    });
    expect(quiet.report.passages[0].text).toContain(
      "does not cancel any prior action",
    );
    expect(quiet).not.toHaveProperty("observation");
    const noClassification = humanDraft(quiet, true, { decision: "hold" });
    expectHeld(
      stageCollectedSourcingWitness(quiet, noClassification, {
        registry: REGISTRY,
      }),
    );
    const attemptedWithdrawal = {
      ...humanDraft(quiet, true),
      eventKind: "withdrawn",
    } as unknown as Draft;
    expectHeld(
      stageCollectedSourcingWitness(quiet, attemptedWithdrawal, {
        registry: REGISTRY,
      }),
    );
    // This empty snapshot is deliberately supplied by an operator, not generated
    // from a held collection outcome. It describes only the supplied packet.
    const after = inbox(
      packet(PRIOR_CUTOFF, [prior]),
      packet(CURRENT_CUTOFF, []),
    );
    expect(after.status).toBe("ok");
    expect(after.comparison?.rows).toHaveLength(1);
    expect(after.comparison?.rows[0]).toMatchObject({
      status: "not-reobserved",
      after: null,
    });
    expect(after.comparison?.boundary.toLowerCase()).toContain(
      "does not mean withdrawn",
    );
  });
});
