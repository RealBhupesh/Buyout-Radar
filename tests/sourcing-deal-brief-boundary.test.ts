import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing.ts";
import { compareSourcingSnapshots } from "../pipeline/sourcing/compare-snapshots.ts";
import { buildOfflineDealBrief } from "../pipeline/sourcing/deal-brief.ts";
import { exportSourcingShortlist } from "../pipeline/sourcing/shortlist-export.ts";

const digest = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("hex");
const scopeId = "fixture-analyst-scope";
const priorSnapshotId = digest("fixture prior snapshot");
const currentSnapshotId = digest("fixture current snapshot");
const priorAsOf = "2026-12-10T09:00:00.000Z";
const currentAsOf = "2026-12-17T09:00:00.000Z";
const companyId = "fixture-foundry";
const otherCompany = "unselected-fixture-issuer";
const eventId = "strategic-review";
const dedupeKey = `${companyId}/${eventId}`;
const displayLocator = 'Section [Q1] & <overview> — "Operating review"';

function sourceRow(issuer: string) {
  return {
    companyId: issuer,
    eventId,
    kind: "strategic-review",
    eventOn: "2026-12-03",
    publishedOn: "2026-12-04T09:00:00.000Z",
    availableOn: "2026-12-04T09:30:00.000Z",
    evidence: {
      kind: "primary",
      sourceId: `${issuer}-announcement`,
      sha256: digest(`synthetic ${issuer} notice`),
      title: "Fixture public notice",
      locator: displayLocator,
      url: null,
    },
  };
}

function shortlist({ historical = false, watch = true } = {}) {
  const ranked = (asOf: string, rows: ReturnType<typeof sourceRow>[]) =>
    rankSourcingSignals(asOf, rows, { mode: "synthetic" });
  const fixture = sourceRow(companyId);
  const unrelated = sourceRow(otherCompany);
  const comparison = compareSourcingSnapshots(
    {
      scopeId,
      snapshotId: priorSnapshotId,
      intakeStatus: "ok",
      report: ranked(priorAsOf, [fixture, unrelated]),
    },
    {
      scopeId,
      snapshotId: currentSnapshotId,
      intakeStatus: "ok",
      report: ranked(
        currentAsOf,
        historical ? [unrelated] : [fixture, unrelated],
      ),
    },
  );
  expect(comparison.status).toBe("ok");
  const selection = exportSourcingShortlist(
    comparison,
    [
      {
        scopeId,
        snapshotId: currentSnapshotId,
        dedupeKey,
        decision: watch ? "watch" : "review",
      },
      {
        scopeId,
        snapshotId: currentSnapshotId,
        dedupeKey: `${otherCompany}/${eventId}`,
        decision: "watch",
      },
    ],
    { format: "json" },
  );
  if (selection.status !== "ok") throw new Error(selection.issue);
  return selection.text;
}

function request(shortlistJson = shortlist()) {
  return {
    shortlistJson,
    expectedShortlistSha256: digest(shortlistJson),
    scopeId,
    currentSnapshotId,
    dedupeKey,
  };
}

type EditableSource = {
  availableOn: string;
  locator: string;
  rawHtml?: string;
};
type EditableRow = {
  dedupeKey: string;
  comparisonStatus: string;
  after: { sourceCount: number; sources: EditableSource[] };
  contact?: string;
};
function revise(
  change: (
    file: { rows: EditableRow[]; hiddenNotes?: string },
    row: EditableRow,
  ) => void,
) {
  const file = JSON.parse(shortlist()) as {
    rows: EditableRow[];
    hiddenNotes?: string;
  };
  const row = file.rows.find((item) => item.dedupeKey === dedupeKey);
  if (!row) throw new Error("fixture watch row missing");
  change(file, row);
  return request(JSON.stringify(file));
}

afterEach(() => vi.unstubAllGlobals());

describe("local deal-brief export boundary", () => {
  it("selects one exact watched scope/current row, with deterministic text and no network", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const input = request();
    const a = await buildOfflineDealBrief(input);
    expect(a.status).toBe("ready");
    expect(await buildOfflineDealBrief(input)).toEqual(a);
    if (a.status !== "ready")
      throw new Error("fixture did not produce a brief");
    const output = JSON.stringify(a);
    expect(output).toContain(scopeId);
    expect(output).toContain(currentSnapshotId);
    expect(output).toContain(digest(`synthetic ${companyId} notice`));
    expect(output).not.toContain(otherCompany);
    expect(a.brief).toMatchObject({
      format: "buyout-radar-offline-deal-brief",
      version: 1,
      mode: "synthetic",
      prior: { snapshotId: priorSnapshotId, asOf: priorAsOf },
      current: { snapshotId: currentSnapshotId, asOf: currentAsOf },
      shortlistSha256: input.expectedShortlistSha256,
    });
    expect(a.brief.boundary).toMatch(
      /not a live status.*not independently authenticated/,
    );
    expect(a.brief.references).toHaveLength(1);
    expect(Object.keys(a.brief.references[0]).sort()).toEqual([
      "availableOn",
      "kind",
      "locator",
      "publishedOn",
      "sha256",
      "sourceId",
    ]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not emit an artifact when scope, the current snapshot or exact saved bytes disagree", async () => {
    const input = request();
    for (const altered of [
      { ...input, scopeId: "different-analyst-scope" },
      { ...input, currentSnapshotId: priorSnapshotId },
      { ...input, shortlistJson: `${input.shortlistJson}\n` },
    ]) {
      const output = await buildOfflineDealBrief(altered);
      expect(output.status).not.toBe("ready");
      expect(output).not.toHaveProperty("markdown");
      expect(output).not.toHaveProperty("brief");
    }
  });

  it("withholds historical-only or unselected rows even when the input file pin matches", async () => {
    const historical = await buildOfflineDealBrief(
      request(shortlist({ historical: true })),
    );
    expect(historical).toMatchObject({
      status: "review-required",
      reason: "historical-only",
    });
    const unselected = await buildOfflineDealBrief(
      request(shortlist({ watch: false })),
    );
    expect(unselected.status).not.toBe("ready");
    for (const output of [historical, unselected]) {
      expect(output).not.toHaveProperty("markdown");
      expect(output).not.toHaveProperty("brief");
    }
  });

  it("serializes ordinary evidence punctuation as text rather than Markdown or HTML markup", async () => {
    const output = await buildOfflineDealBrief(request());
    if (output.status !== "ready")
      throw new Error("fixture did not produce a brief");
    expect(output.markdown).toContain("Operating review");
    expect(output.markdown).not.toContain("<overview>");
    expect(output.markdown).not.toContain("Section [Q1]");
    expect(output.markdown).not.toContain("https://");
  });

  it("never includes unapproved notes, contact details or raw material from added input fields", async () => {
    const modifications: Parameters<typeof revise>[0][] = [
      (file) => {
        file.hiddenNotes = "Private fixture meeting note";
      },
      (_file, row) => {
        row.contact = "fixture-contact@example.test";
      },
      (_file, row) => {
        row.after.sources[0].rawHtml = "<p>Original fixture exhibit markup</p>";
      },
      (_file, row) => {
        row.after.sources[0].locator =
          "Fixture contact: fixture-contact@example.test";
      },
    ];
    for (const change of modifications) {
      const output = await buildOfflineDealBrief(revise(change));
      expect(output.status).toBe("invalid");
      expect(JSON.stringify(output)).not.toMatch(
        /Private fixture meeting note|fixture-contact|Original fixture exhibit markup/,
      );
    }
  });

  it("does not promote post-cutoff evidence or current conflict as an approved brief", async () => {
    const modifications: Parameters<typeof revise>[0][] = [
      (_file, row) => {
        row.after.sources[0].availableOn = "2026-12-18T09:00:00.000Z";
      },
      (_file, row) => {
        row.comparisonStatus = "review";
      },
    ];
    for (const change of modifications) {
      const output = await buildOfflineDealBrief(revise(change));
      expect(output.status).not.toBe("ready");
      expect(output).not.toHaveProperty("markdown");
    }
  });

  it("warns when current references are a retained subset instead of implying complete coverage", async () => {
    const output = await buildOfflineDealBrief(
      revise((_file, row) => {
        row.after.sourceCount = 7;
      }),
    );
    expect(output).toMatchObject({
      status: "review-required",
      reason: "insufficient-current-evidence",
    });
    expect(output).not.toHaveProperty("markdown");
  });
});
