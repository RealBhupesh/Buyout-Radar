import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { rankSourcingSignals } from "@buyout/engine";
import catalog from "../packages/engine/fixtures/sourcing-demo.json";

it("keeps all demo source fingerprints tied to exact fictional excerpts", () => {
  const excerpts: Record<string, string> = catalog.sourceExcerpts;
  for (const signal of catalog.signals) {
    expect(signal.evidence.url).toBeNull();
    expect(
      createHash("sha256")
        .update(excerpts[signal.evidence.sourceId])
        .digest("hex"),
    ).toBe(signal.evidence.sha256);
  }
});

it("ranks only eligible point-in-time candidates and does not refresh the repeated observation", () => {
  const args = {
    mode: "synthetic",
    lookbackDays: catalog.lookbackDays,
  } as const;
  const snapshot = rankSourcingSignals(catalog.asOf, catalog.signals, args);
  expect(snapshot.status).toBe("ok");
  const ids = snapshot.candidates.map(({ companyId }) => companyId);
  expect(ids[0]).toBe("sim-kestrel");
  expect(ids).toContain("sim-harbor");
  expect(ids).not.toContain("sim-quarry");
  expect(ids).not.toContain("sim-redwood");
  expect(ids).not.toContain("sim-avocet");
  expect(snapshot.review).toHaveLength(1);
  expect(snapshot.candidates[0].trigger.firstAvailableOn).toBe(
    "2026-12-16T08:00:00.000Z",
  );
  expect(snapshot.candidates[0].trigger.evidence).toHaveLength(1);
  expect(
    rankSourcingSignals(catalog.asOf, [...catalog.signals].reverse(), args),
  ).toEqual(snapshot);
});
