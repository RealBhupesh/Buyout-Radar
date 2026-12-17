import { afterEach, describe, expect, it, vi } from "vitest";
import { intakeSourcingPacket } from "../pipeline/sourcing/intake";
import {
  NEXT_MILLISECOND,
  PACKET_CUTOFF,
  PACKET_EXPECTED,
  SOURCE_PACKET,
  excerptDigest,
  lateObservation,
} from "./fixtures/sourcing-packet-holdout";
import {
  evaluateSyntheticPacket,
  replicatedPacket,
} from "./fixtures/sourcing-packet-scorecard";

afterEach(() => vi.unstubAllGlobals());

const intake = (packet = SOURCE_PACKET) => intakeSourcingPacket(packet);
const owned = () => structuredClone(SOURCE_PACKET);
const ranked = (result = intake()) =>
  result.report?.candidates
    .filter((candidate) => candidate.confidence === "primary-source")
    .map((candidate) => ({
      companyId: candidate.companyId,
      eventId: candidate.trigger.eventId,
    })) ?? [];

describe("independent synthetic owner-packet holdout", () => {
  it("intakes the valid siblings and withholds tampered, ambiguous, detached, unapproved and stale signals", () => {
    const result = intake();
    expect(result.status).toBe("partial");
    expect(result.mode).toBe("synthetic");
    expect(ranked(result)).toHaveLength(PACKET_EXPECTED.length);
    expect(ranked(result)).toEqual(
      expect.arrayContaining([...PACKET_EXPECTED]),
    );
    expect(result.counts).toEqual({
      sources: 17,
      sourceAccepted: 11,
      observations: 17,
      observationAccepted: 10,
    });
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          scope: "source",
          id: "pkt-tampered",
          reason: "source-fingerprint-mismatch",
        }),
        expect.objectContaining({
          scope: "source",
          id: "pkt-conflicting-id",
          reason: "duplicate-source-id",
        }),
        expect.objectContaining({
          scope: "observation",
          id: "unseen-source",
          reason: "missing-source-reference",
        }),
        expect.objectContaining({
          scope: "observation",
          id: "unbound-line",
          reason: "invalid-observation-fields",
        }),
        expect.objectContaining({
          scope: "observation",
          id: "read-before-release",
          reason: "invalid-observation-chronology",
        }),
      ]),
    );
    expect(result.report?.counts).toMatchObject({
      future: 2,
      stale: 1,
      duplicate: 1,
    });
    expect(
      result.report?.candidates.find(
        (item) => item.companyId === "packet-j-secondary",
      ),
    ).toMatchObject({ confidence: "secondary-source-only" });
    expect(result.report?.review).toEqual([
      expect.objectContaining({
        companyId: "packet-g-conflict",
        reason: "conflicting-event-identity",
        eventKinds: ["ownership-change", "refinancing"],
      }),
    ]);
  });

  it("rejects exact UTF-8 byte changes even when issuer text and locator stay the same", () => {
    const packet = owned();
    packet.sources = packet.sources.filter(
      (source) => source.sourceId === "pkt-dune",
    );
    packet.observations = packet.observations.filter(
      (row) => row.sourceId === "pkt-dune",
    );
    const source = packet.sources[0];
    source.excerpt = "Invented fixture: café, ₹, résumé.\r\n";
    source.sha256 = excerptDigest(source.excerpt);
    expect(ranked(intake(packet))).toEqual([
      { companyId: "packet-z-dune", eventId: "debt-work" },
    ]);
    source.excerpt = source.excerpt.replace("\r\n", "\n");
    const tampered = intake(packet);
    expect(tampered.counts.sourceAccepted).toBe(0);
    expect(ranked(tampered)).toEqual([]);
    expect(JSON.stringify(tampered)).not.toContain("café");
  });

  it("quarantines repeated canonical source IDs even if one row is invalid or exactly repeated", () => {
    const packet = owned();
    const source = packet.sources.find(
      (entry) => entry.sourceId === "pkt-amber",
    )!;
    packet.sources = [source, { ...source }];
    packet.observations = [packet.observations[0]];
    expect(ranked(intake(packet))).toEqual([]);
    expect(intake(packet).counts.sourceAccepted).toBe(0);

    packet.sources[1] = { ...source, sourceId: "PKT-AMBER", sha256: "invalid" };
    expect(ranked(intake(packet))).toEqual([]);
    expect(intake(packet).counts.sourceAccepted).toBe(0);
  });

  it("does not use a valid source when an observation cites a missing ID", () => {
    const packet = owned();
    packet.sources = packet.sources.filter(
      (entry) => entry.sourceId === "pkt-dune",
    );
    const row = packet.observations.find(
      (entry) => entry.sourceId === "pkt-dune",
    )!;
    packet.observations = [{ ...row, sourceId: "unknown-source" }];
    const report = intake(packet);
    expect(report.counts).toMatchObject({
      sourceAccepted: 1,
      observationAccepted: 0,
    });
    expect(ranked(report)).toEqual([]);
    expect(
      report.diagnostics.some((issue) => issue.scope === "observation"),
    ).toBe(true);
  });

  it("knows an observation exactly at cutoff and abstains on a valid receipt 1 ms later", () => {
    const packet = owned();
    const before = intake(packet);
    expect(before.report?.asOf).toBe(PACKET_CUTOFF);
    expect(ranked(before).map((item) => item.companyId)).toContain(
      "packet-z-bristle",
    );
    expect(ranked(before).map((item) => item.companyId)).not.toContain(
      lateObservation.companyId,
    );
    packet.asOf = NEXT_MILLISECOND;
    const after = intake(packet);
    expect(after.counts.observationAccepted).toBe(
      before.counts.observationAccepted,
    );
    expect(after.report?.counts.future).toBe(1);
    expect(ranked(after)).toContainEqual({
      companyId: lateObservation.companyId,
      eventId: lateObservation.eventId,
    });
  });

  it("normalizes submitted observation keys, timestamps and locator whitespace before ranking", () => {
    const packet = owned();
    packet.sources = [
      packet.sources.find((entry) => entry.sourceId === "pkt-bristle")!,
    ];
    packet.sources[0].publishedOn = "2026-12-17T11:55:00Z";
    const observation = packet.observations.find(
      (entry) => entry.sourceId === "pkt-bristle",
    )!;
    packet.observations = [
      {
        ...observation,
        companyId: "  PACKET-Z-BRISTLE  ",
        eventId: "CARVE-OUT",
        sourceId: " PKT-BRISTLE ",
        availableOn: "2026-12-17T12:00:00Z",
        locator: "  Synthetic   page 2, event   summary ",
      },
    ];
    const result = intake(packet);
    expect(result.diagnostics).toEqual([]);
    expect(result.report?.candidates).toMatchObject([
      {
        companyId: "packet-z-bristle",
        trigger: {
          eventId: "carve-out",
          firstAvailableOn: PACKET_CUTOFF,
          evidence: [
            {
              sourceId: "pkt-bristle",
              locator: "Synthetic page 2, event summary",
              publishedOn: "2026-12-17T11:55:00.000Z",
              availableOn: PACKET_CUTOFF,
            },
          ],
        },
      },
    ]);
  });

  it("keeps replay stable and removes source excerpts from returned results", () => {
    const packet = owned();
    const before = JSON.stringify(packet);
    const first = intake(packet);
    expect(intake(packet)).toEqual(first);
    expect(JSON.stringify(packet)).toBe(before);
    const reversed = intake({
      ...packet,
      sources: [...packet.sources].reverse(),
      observations: [...packet.observations].reverse(),
    });
    expect(reversed.report).toEqual(first.report);
    expect(reversed.counts).toEqual(first.counts);
    const result = JSON.stringify(first);
    expect(result).not.toContain('"excerpt"');
    expect(result).not.toContain("Invented teaching fixture");
    expect(result).not.toContain(
      "This is a conflicting curated version B excerpt.",
    );
  });

  it("requires independently approved exact filing hosts, never calls the network, and refuses packet self-approval", () => {
    const fetch = vi.fn(() => {
      throw new Error("Unexpected network call");
    });
    vi.stubGlobal("fetch", fetch);
    const packet = owned();
    const source = packet.sources.find(
      (entry) => entry.sourceId === "pkt-bristle",
    )!;
    const observation = packet.observations.find(
      (entry) => entry.sourceId === "pkt-bristle",
    )!;
    const single = {
      ...packet,
      mode: "filing",
      sources: [
        {
          ...source,
          url: "https://issuer.example.invalid/invented.pdf",
        },
      ],
      observations: [{ ...observation, eventOn: "2026-12-17T00:00:00.000Z" }],
    };
    expect(ranked(intakeSourcingPacket(single))).toEqual([]);
    expect(
      ranked(
        intakeSourcingPacket(single, {
          allowedHosts: ["issuer.example.invalid"],
        }),
      ),
    ).toEqual([{ companyId: "packet-z-bristle", eventId: "carve-out" }]);
    const suffix = structuredClone(single);
    suffix.sources[0].url =
      "https://issuer.example.invalid.extra.invalid/invented.pdf";
    expect(
      ranked(
        intakeSourcingPacket(suffix, {
          allowedHosts: ["issuer.example.invalid"],
        }),
      ),
    ).toEqual([]);
    expect(
      intakeSourcingPacket({
        ...single,
        allowedHosts: ["issuer.example.invalid"],
      }).status,
    ).toBe("invalid-packet");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("enforces packet bounds before resolving evidence", () => {
    const packet = owned();
    expect(
      intakeSourcingPacket({
        ...packet,
        sources: Array(101).fill(packet.sources[0]),
      }).status,
    ).toBe("invalid-packet");
    expect(
      intakeSourcingPacket({
        ...packet,
        observations: Array(1001).fill(packet.observations[0]),
      }).status,
    ).toBe("invalid-packet");
    expect(intakeSourcingPacket({ ...packet, schemaVersion: 99 }).status).toBe(
      "invalid-packet",
    );
    expect(
      intakeSourcingPacket({ ...packet, asOf: "2026-02-29T12:00:00Z" }).status,
    ).toBe("invalid-packet");
  });

  it("compares validated shortlist to an as-of-visible, issuer-deduplicated recency baseline", () => {
    const score = evaluateSyntheticPacket();
    expect(score.packet.hits).toBe(PACKET_EXPECTED.length);
    expect(score.packet.wrong).toBe(0);
    expect(score.packet.visibleRecall).toBeGreaterThan(
      score.baseline.visibleRecall,
    );
    expect(score.packet.precision).toBeGreaterThan(score.baseline.precision);
    // Larger input replays deterministically; CPU microbenchmark is opt-in, not a flaky CI gate.
    const bigger = replicatedPacket();
    expect(intakeSourcingPacket(bigger)).toEqual(intakeSourcingPacket(bigger));
    expect(intakeSourcingPacket(bigger).report?.candidates).not.toHaveLength(0);
  });
});
