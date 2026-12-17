import type { SourcingSignal } from "../packages/engine/src/sourcing.ts";

export const sourcingPerformanceAsOf = "2026-12-17T09:00:00Z";
export const sourcingPerformanceOptions = { lookbackDays: 90, limit: 100 };

function record(i: number): SourcingSignal {
  return {
    companyId: "fictional-" + i,
    eventId: "event-main",
    kind: "strategic-review",
    eventOn: "2026-12-01",
    publishedOn: "2026-12-10T10:02:03Z",
    availableOn: "2026-12-10T10:02:04.001Z",
    evidence: {
      kind: "primary",
      sourceId: "fixture-" + i,
      sha256: i.toString(16).padStart(64, "0"),
      title: 'Synthetic evidence "' + i + '"',
      locator: "Exhibit A | Page 1",
      url: null,
    },
  };
}

export function sourcingPerformanceFixtures(): Record<
  string,
  SourcingSignal[]
> {
  const high = Array.from({ length: 10_000 }, (_, i) => record(i));
  const duplicates = Array.from({ length: 10_000 }, (_, i) =>
    record(Math.floor(i / 5)),
  );
  const conflicts = Array.from({ length: 10_000 }, (_, i) => {
    const item = record(Math.floor(i / 10));
    const j = i % 10;
    if (j >= 3 && j <= 6) item.eventId = "alias-2";
    if (j === 6) item.kind = "divestiture";
    if (j >= 7) item.eventId = "alias-3";
    if (j === 0) item.evidence.title += "\\quoted";
    return item;
  });
  const mixed = Array.from({ length: 10_000 }, (_, i) => {
    const item = record(Math.floor(i / 5));
    const j = i % 17;
    if (j > 10) item.evidence.title += "\\quoted";
    if (j === 6) item.evidence.kind = "secondary";
    if (j === 7) item.availableOn = "2026-12-18T09:00:00Z";
    if (j === 8) item.evidence.locator = "Exhibit A | Page 2";
    if (j === 9) item.kind = "divestiture";
    if (j === 10) item.eventId = "alias-later";
    if (j === 11) item.eventOn = "2026-07-01";
    return item;
  });
  return { high, duplicates, conflicts, mixed };
}
