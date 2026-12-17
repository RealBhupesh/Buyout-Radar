import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing.ts";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";
import { exportSourcingShortlist } from "../pipeline/sourcing/shortlist-export.ts";

const signedOffEarlierCoordinate = "Printed page 24, row 10, column 3";
const signedOffLaterCoordinate = "table 5 row 16 column 2";
const earlierUrl =
  "https://filings.example.invalid/archive/earlier.pdf#page=24";
const laterUrl = "https://filings.example.invalid/archive/later.html";
const sha = (v: string) => createHash("sha256").update(v).digest("hex");
const earlierSha = sha("earlier fictional filing evidence");
const laterSha = sha("later fictional filing evidence");
const decision = {
  dedupeKey: "fixture-issuer/fixture-event",
  scopeId: "fixture-filing-projection",
  snapshotId: "fixture-later",
  decision: "watch",
};

function snapshots(
  earlier = signedOffEarlierCoordinate,
  later = signedOffLaterCoordinate,
  mode: "filing" | "synthetic" = "filing",
) {
  const side = (isLater: boolean) => ({
    snapshotId: isLater ? "fixture-later" : "fixture-earlier",
    scopeId: decision.scopeId,
    intakeStatus: "ok" as const,
    report: rankSourcingSignals(
      isLater ? "2027-02-16T12:00:00Z" : "2027-02-15T12:00:00Z",
      [
        {
          companyId: "fixture-issuer",
          eventId: "fixture-event",
          kind: "strategic-review",
          eventOn: "2027-02-13",
          publishedOn: "2027-02-14T09:00:00.000Z",
          availableOn: "2027-02-14T10:00:00.000Z",
          evidence: {
            kind: "primary",
            sourceId: isLater
              ? "fixture-current-filing"
              : "fixture-prior-filing",
            title: "Fictional filing used for local tests",
            sha256: isLater ? laterSha : earlierSha,
            locator: isLater ? later : earlier,
            url: mode === "synthetic" ? null : isLater ? laterUrl : earlierUrl,
          },
        },
      ],
      { mode },
    ),
  });
  const output = compareSourcingSnapshots(side(false), side(true));
  expect(output.status).toBe("ok");
  expect(output.rows[0]?.status).toBe("changed");
  return output;
}

describe("portable filing locator projection", () => {
  it("copies exact prior and current structural labels/digests but not their provenance URLs", () => {
    const comparison = snapshots();
    const original = structuredClone(comparison);
    const file = exportSourcingShortlist(comparison, [decision], {
      format: "json",
    });
    if (file.status !== "ok") throw new Error(file.issue);
    expect(file.rows).toBe(1);
    expect(JSON.parse(file.text)).toMatchObject({
      rows: [
        {
          before: {
            sources: [
              { locator: signedOffEarlierCoordinate, sha256: earlierSha },
            ],
          },
          after: {
            sources: [{ locator: signedOffLaterCoordinate, sha256: laterSha }],
          },
        },
      ],
    });
    const csv = exportSourcingShortlist(comparison, [decision], {
      format: "csv",
    });
    if (csv.status !== "ok") throw new Error(csv.issue);
    for (const keep of [
      signedOffEarlierCoordinate,
      signedOffLaterCoordinate,
      earlierSha,
      laterSha,
    ])
      expect(csv.text).toContain(keep);
    for (const artifact of [file.text, csv.text])
      expect(artifact).not.toMatch(/https?:|sourceUrl|"url"/);
    expect(comparison).toEqual(original);
  });

  it.each(["before", "after"] as const)(
    "holds untyped %s filing labels without echoing or changing the comparison",
    (side) => {
      const manual = "Locally reviewed archive note, section two";
      const comparison =
        side === "before"
          ? snapshots(manual)
          : snapshots(signedOffEarlierCoordinate, manual);
      const original = structuredClone(comparison);
      for (const format of ["json", "csv"] as const) {
        const output = exportSourcingShortlist(comparison, [decision], {
          format,
        });
        expect(output).toEqual({
          status: "invalid-request",
          issue: "invalid-selected-evidence",
        });
        expect(JSON.stringify(output)).not.toContain(manual);
      }
      expect(comparison).toEqual(original);
    },
  );

  it("keeps ordinary legacy synthetic display labels valid", () => {
    const earlier = "Fixture exhibit A, page 1";
    const later = "Fictional planning note / appendix B";
    const comparison = snapshots(earlier, later, "synthetic");
    const output = exportSourcingShortlist(comparison, [decision], {
      format: "json",
    });
    if (output.status !== "ok") throw new Error(output.issue);
    expect(output.text).toContain(earlier);
    expect(output.text).toContain(later);
    expect(output.rows).toBe(1);
  });
});
