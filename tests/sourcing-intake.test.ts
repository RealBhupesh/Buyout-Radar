import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { intakeSourcingPacket } from "../pipeline/sourcing/intake";

const excerpt =
  "Fictional board reviewed a non-core operation.\nNot a real filing.";
const digest = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const source = {
  sourceId: "fixture-board",
  kind: "primary",
  title: "Fictional governance note",
  url: null,
  excerpt,
  sha256: digest(excerpt),
  publishedOn: "2026-12-16T09:00:00Z",
};
const observation = {
  companyId: "fixture-company",
  eventId: "unit-review",
  kind: "strategic-review",
  eventOn: "2026-12-15",
  sourceId: source.sourceId,
  availableOn: "2026-12-16T09:10:00Z",
  locator: "Exhibit A, page 1",
};
const packet = {
  schemaVersion: 1,
  mode: "synthetic",
  asOf: "2026-12-17T09:00:00Z",
  lookbackDays: 30,
  sources: [source],
  observations: [observation],
};

describe("owner-supplied sourcing packet intake", () => {
  it("never reuses a valid date-only event parse for a filing availability time", () => {
    const filing = { ...source, url: "https://issuer.example/exhibit.pdf" };
    const result = intakeSourcingPacket(
      {
        ...packet,
        mode: "filing",
        sources: [filing],
        observations: [
          observation,
          {
            ...observation,
            companyId: "other-fixture",
            availableOn: observation.eventOn,
          },
        ],
      },
      { allowedHosts: ["issuer.example"] },
    );
    expect(result.status).toBe("partial");
    expect(result.counts.observationAccepted).toBe(1);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        scope: "observation",
        index: 1,
        reason: "invalid-observation-time",
      }),
    ]);
  });

  it("accepts a pinned excerpt, never echoes it, and deterministically ranks accepted observations", () => {
    const accepted = intakeSourcingPacket(packet);
    expect(accepted.status).toBe("ok");
    expect(accepted.diagnostics).toEqual([]);
    expect(accepted.counts).toEqual({
      sources: 1,
      sourceAccepted: 1,
      observations: 1,
      observationAccepted: 1,
    });
    expect(accepted.report?.candidates[0].trigger.evidence).toMatchObject([
      {
        title: source.title,
        sha256: source.sha256,
        sourceId: source.sourceId,
        publishedOn: "2026-12-16T09:00:00.000Z",
        locator: observation.locator,
      },
    ]);
    expect(JSON.stringify(accepted)).not.toContain("Fictional board reviewed");
    expect(intakeSourcingPacket(JSON.parse(JSON.stringify(packet)))).toEqual(
      accepted,
    );
  });

  it("preserves valid related rows when an excerpt byte has been tampered with", () => {
    const bad = { ...source, sourceId: "tampered", excerpt: excerpt + " " };
    const result = intakeSourcingPacket({
      ...packet,
      sources: [bad, source],
      observations: [
        { ...observation, eventId: "bad", sourceId: bad.sourceId },
        observation,
        { ...observation, eventId: "missing", sourceId: "not-in-packet" },
      ],
    });
    expect(result.status).toBe("partial");
    expect(result.counts).toMatchObject({
      sourceAccepted: 1,
      observationAccepted: 1,
    });
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ scope: "source", index: 0, id: "tampered" }),
      {
        scope: "observation",
        index: 0,
        id: "bad",
        reason: "unusable-source-reference",
      },
      {
        scope: "observation",
        index: 2,
        id: "missing",
        reason: "missing-source-reference",
      },
    ]);
    expect(result.report?.candidates).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("Fictional board reviewed");
  });

  it.each([
    source,
    { ...source, sourceId: " Fixture-Board ", sha256: "malformed" },
  ])(
    "refuses all definitions of a shared source ID, even if one row is exact or malformed",
    (duplicate) => {
      const other = { ...source, sourceId: "independent-fixture" };
      const result = intakeSourcingPacket({
        ...packet,
        sources: [source, duplicate, other],
        observations: [
          observation,
          { ...observation, eventId: "other", sourceId: other.sourceId },
        ],
      });
      expect(result.status).toBe("partial");
      expect(result.counts).toMatchObject({
        sourceAccepted: 1,
        observationAccepted: 1,
      });
      expect(result.diagnostics.map(({ reason }) => reason)).toEqual([
        "duplicate-source-id",
        "duplicate-source-id",
        "unusable-source-reference",
      ]);
      expect(result.report?.candidates[0].trigger.eventId).toBe("other");
    },
  );

  it("holds an event with a known unusable sibling without hiding another company's input", () => {
    const bad = { ...source, sourceId: "tampered", excerpt: excerpt + " " };
    const rejected = { ...observation, sourceId: bad.sourceId };
    const other = { ...observation, companyId: "fixture-unrelated" };
    const result = intakeSourcingPacket({
      ...packet,
      sources: [source, bad],
      observations: [observation, other, rejected],
    });
    expect(result.status).toBe("partial");
    expect(result.report?.candidates.map(({ companyId }) => companyId)).toEqual(
      [other.companyId],
    );
    expect(
      result.diagnostics.slice(1).map(({ index, reason }) => [index, reason]),
    ).toEqual([
      [0, "event-has-unusable-witness"],
      [2, "unusable-source-reference"],
    ]);

    const notKnown = intakeSourcingPacket({
      ...packet,
      sources: [source, bad],
      observations: [observation, { ...rejected, availableOn: "2026-12-18" }],
    });
    expect(notKnown.status).toBe("partial");
    expect(notKnown.report?.candidates).toHaveLength(1);
    expect(
      notKnown.diagnostics.every(
        ({ reason }) => reason !== "event-has-unusable-witness",
      ),
    ).toBe(true);
  });

  it("distinguishes accepted future input from impossible chronology", () => {
    const data = intakeSourcingPacket({
      ...packet,
      observations: [
        {
          ...observation,
          eventId: "observed-later",
          availableOn: "2026-12-17T09:00:00.001Z",
        },
        {
          ...observation,
          eventId: "claimed-too-early",
          availableOn: "2026-12-15",
        },
        { ...observation, eventId: "impossible-date", eventOn: "2026-02-30" },
      ],
    });
    expect(data.counts.observationAccepted).toBe(1);
    expect(data.report?.counts.future).toBe(1);
    expect(data.report?.candidates).toEqual([]);
    expect(data.diagnostics.map(({ reason }) => reason)).toEqual([
      "invalid-observation-chronology",
      "invalid-observation-time",
    ]);
  });

  it("acquires no files and checks a filing URL against out-of-band trust policy", () => {
    const filing = {
      ...packet,
      mode: "filing",
      sources: [
        { ...source, url: "https://exchange.example.test/archive.pdf" },
      ],
    };
    expect(intakeSourcingPacket(filing).status).toBe("invalid-packet");
    const allowed = intakeSourcingPacket(filing, {
      allowedHosts: ["exchange.example.test"],
    });
    expect(allowed.status).toBe("ok");
    expect(allowed.report?.candidates[0].trigger.evidence[0].url).toBe(
      filing.sources[0].url,
    );
    const blocked = intakeSourcingPacket(filing, {
      allowedHosts: ["example.test"],
    });
    expect(blocked.status).toBe("partial");
    expect(blocked.report?.candidates).toEqual([]);
    expect(
      intakeSourcingPacket({
        ...filing,
        allowedHosts: ["exchange.example.test"],
      }).diagnostics[0].reason,
    ).toBe("invalid-envelope");

    const dateOnly = intakeSourcingPacket(
      {
        ...filing,
        sources: [{ ...filing.sources[0], publishedOn: "2026-12-16" }],
      },
      { allowedHosts: ["exchange.example.test"] },
    );
    expect(dateOnly.status).toBe("partial");
    expect(dateOnly.counts.sourceAccepted).toBe(0);
  });

  it("rejects programmatic accessor-backed records without evaluating them", () => {
    let accessed = false;
    const suspect = {
      ...source,
      get title() {
        accessed = true;
        return source.title;
      },
    };
    const report = intakeSourcingPacket({
      ...packet,
      sources: [source, suspect],
    });
    expect(accessed).toBe(false);
    expect(report.counts.sourceAccepted).toBe(0);
    expect(report.diagnostics.map(({ reason }) => reason)).toEqual([
      "duplicate-source-id",
      "duplicate-source-id",
      "unusable-source-reference",
    ]);
  });

  it("short-circuits invalid envelopes, malformed cutoff, and excessive row counts", () => {
    for (const malformed of [
      null,
      { ...packet, schemaVersion: 2 },
      { ...packet, asOf: "2026-12-17T09:00:00+05:30" },
      { ...packet, lookbackDays: 367 },
      { ...packet, asOf: "2026-12-17\u005cn" },
      { ...packet, sources: Array(101).fill(source) },
      { ...packet, observations: Array(1001).fill(observation) },
    ]) {
      const result = intakeSourcingPacket(malformed);
      expect(result.status).toBe("invalid-packet");
      expect(result.report).toBeNull();
      expect(result.diagnostics).toHaveLength(1);
    }
  });
});
