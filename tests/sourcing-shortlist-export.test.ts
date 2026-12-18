import { describe, expect, it } from "vitest";
import { rankSourcingSignals } from "../packages/engine/src/sourcing.ts";
import {
  exportSourcingShortlist,
  type SourcingShortlistDecision,
  type SourcingShortlistExport,
} from "../pipeline/sourcing/shortlist-export.ts";

const past = "2026-12-10T12:00:00.000Z";
const now = "2026-12-17T12:00:00.000Z";
const publication = "2026-12-04T12:00:00.000Z";
const source = "synthetic-notice";
const digest = "a".repeat(64);

function event(companyId: string, asOf = now, locator = "Exhibit 1 · Notice") {
  const result = rankSourcingSignals(asOf, [
    {
      companyId,
      eventId: "first-event",
      kind: "divestiture",
      eventOn: "2026-12-03",
      publishedOn: publication,
      availableOn: publication,
      evidence: {
        kind: "primary",
        sourceId: source,
        sha256: digest,
        title: "Synthetic notice",
        locator,
        url: null,
      },
    },
  ]);
  return { trigger: result.candidates[0].trigger, rank: 1 };
}

function row(companyId: string, status: string, locator?: string) {
  const reasons: Record<string, string> = {
    new: "first-seen-in-snapshot",
    changed: "material-change",
    unchanged: "same-visible-evidence",
    "not-reobserved": "not-found-in-current-window",
    "not-visible-in-slice": "current-coverage-limited",
    review: "current-review",
  };
  return {
    id: `${companyId}/first-event`,
    companyId,
    eventId: "first-event",
    status,
    reason: reasons[status],
    before: status === "new" ? null : event(companyId, past),
    after: ["not-reobserved", "not-visible-in-slice"].includes(status)
      ? null
      : event(companyId, now, locator),
  };
}

function comparison(
  rows = [
    row("kestrel", "changed"),
    row("harbor", "not-reobserved"),
    row("cedar", "new"),
  ],
) {
  return {
    status: "ok",
    mode: "synthetic",
    scopeId: "selected-fixtures",
    prior: {
      snapshotId: "prior",
      asOf: past,
      lookbackDays: 90,
      coverage: "complete",
      mode: "synthetic",
    },
    current: {
      snapshotId: "now",
      asOf: now,
      lookbackDays: 90,
      coverage: "complete",
      mode: "synthetic",
    },
    rows,
  };
}

const decision = (
  companyId: string,
  value: SourcingShortlistDecision["decision"] = "watch",
  snapshotId = "now",
  scopeId = "selected-fixtures",
): SourcingShortlistDecision => ({
  dedupeKey: `${companyId}/first-event`,
  scopeId,
  snapshotId,
  decision: value,
});

function ok(output: SourcingShortlistExport) {
  expect(output.status).toBe("ok");
  if (output.status !== "ok") throw new Error(output.issue);
  return output;
}

describe("offline sourcing shortlist export", () => {
  it("exports only explicit watch choices from this snapshot, disclosing current vs historical evidence", () => {
    const result = ok(
      exportSourcingShortlist(
        comparison([
          row("harbor", "not-reobserved"),
          row("kestrel", "changed"),
          row("cedar", "new"),
          row("quarry", "review"),
          row("reed", "not-visible-in-slice"),
          row("birch", "unchanged"),
          row("elm", "new"),
          row("birchtwo", "unchanged"),
          row("oak", "new"),
        ]),
        [
          decision("birchtwo"),
          decision("harbor"),
          decision("kestrel"),
          decision("cedar", "watch", "prior"),
          decision("quarry"),
          decision("reed"),
          decision("birch", "pass"),
          decision("elm", "review"),
          decision("not-in-scope"),
          decision("oak"),
        ],
        { format: "json" },
      ),
    );
    expect(result.rows).toBe(4);
    const file = JSON.parse(result.text);
    expect(file).toMatchObject({
      format: "buyout-radar-sourcing-shortlist",
      version: 1,
      mode: "synthetic",
      scopeId: "selected-fixtures",
      prior: { asOf: past, snapshotId: "prior", coverage: "complete" },
      current: { asOf: now, snapshotId: "now", coverage: "complete" },
    });
    expect(file.boundary).toContain("Fictional examples");
    expect(file.boundary).toContain("not independently authenticated");
    expect(file.rows.map((r: { companyId: string }) => r.companyId)).toEqual([
      "birchtwo",
      "harbor",
      "kestrel",
      "oak",
    ]);
    expect(file.rows[1]).toMatchObject({
      analystDecision: "watch",
      comparisonStatus: "not-reobserved",
      comparisonReason: "not-found-in-current-window",
      evidenceStatus: "historical-only",
      before: {
        sourceBasis: "primary-source",
        sources: [
          {
            sourceId: source,
            sha256: digest,
            locator: "Exhibit 1 · Notice",
            kind: "primary",
            publishedOn: publication,
            availableOn: publication,
          },
        ],
      },
      after: null,
    });
    expect(file.rows[2]).toMatchObject({
      comparisonStatus: "changed",
      evidenceStatus: "current-snapshot",
      before: { kind: "divestiture" },
      after: {
        kind: "divestiture",
        triageScore: expect.any(Number),
        triageRank: 1,
      },
    });
    expect(file.rows[3]).toMatchObject({
      comparisonStatus: "new",
      evidenceStatus: "current-snapshot",
      before: null,
      after: { kind: "divestiture" },
    });
  });

  it("is byte-deterministic independently of row, decision and witness order", () => {
    const base = comparison();
    const chosen = [decision("harbor"), decision("kestrel"), decision("cedar")];
    const trigger = base.rows[0].after!.trigger;
    trigger.evidenceCount = 2;
    trigger.evidence.push({
      ...trigger.evidence[0],
      sourceId: "synthetic-followup",
      sha256: "b".repeat(64),
    });
    const reorder = structuredClone(base);
    reorder.rows[0].after!.trigger.evidence.reverse();
    reorder.rows.reverse();
    for (const format of ["json", "csv"] as const) {
      const first = ok(exportSourcingShortlist(base, chosen, { format }));
      const second = ok(
        exportSourcingShortlist(reorder, [...chosen].reverse(), { format }),
      );
      expect(first.text).toBe(second.text);
    }
  });

  it("writes CSV in one line per witness and guards ordinary spreadsheet-like labels without changing JSON to escape a spreadsheet", () => {
    const base = comparison([
      row("east", "new", '+ Exhibit, "April"'),
      row("north", "new", "＝ April"),
      row("west", "new", "@ index"),
      row("south", "not-reobserved"),
    ]);
    base.rows[0].after!.trigger.evidence[0].locator = '+ Exhibit,\n "April"';
    const chosen = [
      decision("east"),
      decision("north"),
      decision("west"),
      decision("south"),
    ];
    const result = ok(exportSourcingShortlist(base, chosen, { format: "csv" }));
    const lines = result.text.trimEnd().split("\r\n");
    expect(result.rows).toBe(4);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('"source_locator"');
    expect(lines[1]).toContain(`"'+ Exhibit, ""April"""`);
    expect(lines[2]).toContain(`"'＝ April"`);
    expect(lines[3]).toContain(
      '"not-reobserved","not-found-in-current-window","historical-only","before"',
    );
    expect(lines[4]).toContain(`"'@ index"`);
    expect(lines.every((line) => !line.includes("\n"))).toBe(true);
    expect(
      JSON.parse(
        ok(exportSourcingShortlist(base, chosen, { format: "json" })).text,
      ).rows[0].after.sources[0].locator,
    ).toBe('+ Exhibit, "April"');
  });

  it("excludes fields outside the evidence whitelist even when internal reports carry them", () => {
    const base = comparison([row("cedar", "new")]);
    const exhibit = base.rows[0].after!.trigger.evidence[0];
    Object.assign(exhibit, {
      title: "internal-title",
      url: "https://public.example.test",
      excerpt: "internal-excerpt",
      note: "private-note",
    });
    for (const format of ["json", "csv"] as const) {
      const output = ok(
        exportSourcingShortlist(base, [decision("cedar")], { format }),
      );
      expect(output.text).toContain(source);
      expect(output.text).toContain(digest);
      expect(output.text).not.toMatch(
        /internal-title|public\.example|internal-excerpt|private-note/,
      );
    }
  });

  it("does not export a stale selection and does not silently resolve duplicate decisions", () => {
    const base = comparison();
    expect(
      ok(
        exportSourcingShortlist(
          base,
          [
            decision("cedar", "watch", "prior"),
            decision("cedar", "watch", "now", "other-scope"),
          ],
          { format: "json" },
        ),
      ).rows,
    ).toBe(0);
    expect(
      exportSourcingShortlist(
        base,
        [decision("cedar"), decision("cedar", "pass")],
        { format: "json" },
      ),
    ).toEqual({ status: "invalid-request", issue: "duplicate-decisions" });
    expect(
      exportSourcingShortlist(
        base,
        [{ ...decision("cedar"), note: "not accepted" }],
        { format: "json" },
      ),
    ).toEqual({ status: "invalid-request", issue: "invalid-decisions" });
  });

  it("refuses to present a future reference or historical row as current", () => {
    const wrong = comparison([row("cedar", "new")]);
    wrong.rows[0].after!.trigger.evidence[0].availableOn =
      "2026-12-18T12:00:00.000Z";
    expect(
      exportSourcingShortlist(wrong, [decision("cedar")], { format: "json" }),
    ).toEqual({
      status: "invalid-request",
      issue: "invalid-selected-evidence",
    });
    const mislabeled = comparison([row("cedar", "not-reobserved")]);
    mislabeled.rows[0].after = event("cedar");
    expect(
      exportSourcingShortlist(mislabeled, [decision("cedar")], {
        format: "json",
      }),
    ).toEqual({
      status: "invalid-request",
      issue: "invalid-selected-evidence",
    });
  });

  it("does not export a dispute as ranked evidence when prior review is resolved or not reobserved", () => {
    const resolved = {
      ...row("cedar", "changed"),
      reason: "previously-in-review",
      before: null,
      beforeReview: { evidence: "disputed" },
    };
    const absent = {
      ...row("harbor", "not-reobserved"),
      before: null,
      beforeReview: { evidence: "disputed" },
    };
    const output = ok(
      exportSourcingShortlist(
        comparison([resolved, absent]),
        [decision("cedar"), decision("harbor")],
        { format: "json" },
      ),
    );
    expect(output.rows).toBe(1);
    expect(output.text).not.toContain("disputed");
    expect(JSON.parse(output.text).rows[0]).toMatchObject({
      companyId: "cedar",
      before: null,
      comparisonReason: "previously-in-review",
      after: { sources: [{ sourceId: source }] },
    });
  });

  it("rejects unusable comparisons, sparse/malformed decisions and over-cap choices without partial export", () => {
    const base = comparison();
    expect(
      exportSourcingShortlist({ ...base, status: "not-comparable" }, [], {
        format: "json",
      }),
    ).toEqual({ status: "invalid-request", issue: "comparison-unavailable" });
    expect(
      exportSourcingShortlist(
        { ...base, current: { ...base.current, asOf: past } },
        [],
        { format: "json" },
      ),
    ).toEqual({ status: "invalid-request", issue: "invalid-comparison" });
    expect(
      exportSourcingShortlist(base, new Array(1), { format: "json" }),
    ).toEqual({ status: "invalid-request", issue: "invalid-decisions" });
    const ids = Array.from({ length: 101 }, (_, i) => `candidate-${i}`);
    const many = comparison(ids.map((id) => row(id, "new")));
    expect(
      exportSourcingShortlist(
        many,
        ids.map((id) => decision(id)),
        { format: "json" },
      ),
    ).toEqual({ status: "invalid-request", issue: "shortlist-row-limit" });
  });
});
