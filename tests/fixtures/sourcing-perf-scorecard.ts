/** Run directly with node --expose-gc. No live or real-company data. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpus, arch, platform } from "node:os";
import { join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import type {
  SourcingKind,
  SourcingOptions,
  SourcingSignal,
} from "../../packages/engine/src/sourcing.ts";

const cutoff = "2026-12-15T00:00:00.000Z";
const day = 86_400_000;
const date = (days: number, milliseconds = 0) =>
  new Date(Date.parse(cutoff) + days * day + milliseconds).toISOString();
const hash = (s: string) =>
  createHash("sha256").update(s, "utf8").digest("hex");
const kinds: SourcingKind[] = [
  "strategic-review",
  "divestiture",
  "ownership-change",
  "refinancing",
  "management-transition",
];

function freeze<T>(v: T): T {
  if (v !== null && typeof v === "object") {
    for (const child of Object.values(v)) freeze(child);
    Object.freeze(v);
  }
  return v;
}

function prng(seed: number) {
  return (max: number) => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) % max;
  };
}

function permute<T>(input: T[], seed: number): T[] {
  const out = [...input];
  const random = prng(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function signal(
  key: string,
  patch: Partial<SourcingSignal> = {},
): SourcingSignal {
  return {
    companyId: "fictional-issuer",
    eventId: "event-" + key,
    kind: "strategic-review",
    eventOn: date(-4),
    publishedOn: date(-3),
    availableOn: date(-2),
    evidence: {
      kind: "primary",
      sourceId: "fictional-" + key,
      title: 'Invented notice "A" \\ A',
      locator: 'Appendix "A" \\ sec. 3',
      sha256: hash("invented evidence " + key),
      url: null,
    },
    ...patch,
  };
}

function inventedSignals(
  size: number,
  profile: "mixed" | "unique" | "review-heavy",
  seed = 0x73706c69,
) {
  const random = prng(seed);
  const out: unknown[] = [];
  const byGroup = new Map<number, SourcingSignal>();
  for (let i = 0; i < size; i++) {
    const group = Math.floor(i / 5);
    const pos = i % 5;
    const age = 1 + random(96);
    const template = signal(i.toString(), {
      companyId:
        "fictional-issuer-" +
        (profile === "unique"
          ? i % 650
          : group %
            (profile === "review-heavy"
              ? 21
              : Math.max(1, Math.ceil(size / 9)))),
      eventId: "event-" + (profile === "unique" ? i : group),
      kind: kinds[group % kinds.length],
      ...(profile === "unique" && {
        eventOn: date(-age, i),
        publishedOn: date(-age, 15_000 + i),
        availableOn: date(-age, 30_000 + i),
      }),
    });
    if (profile === "unique") {
      out.push(template);
      continue;
    }
    if (pos === 0) {
      const exactAge = group % 9 === 0 ? 111 : 3 + random(48);
      const first = {
        ...template,
        eventOn: date(-exactAge),
        publishedOn: date(-exactAge + 1),
        availableOn: date(-exactAge + 2),
      };
      byGroup.set(group, first);
      out.push(first);
      continue;
    }
    const first = byGroup.get(group)!;
    const flag = group % 17;
    if (pos === 1) {
      const evidence = {
        ...first.evidence,
        title: 'Invented "B" \\ Citation',
        locator: first.evidence.locator.toUpperCase(),
        kind: flag % 2 === 0 ? ("primary" as const) : ("secondary" as const),
      };
      out.push({ ...first, evidence });
    } else if (pos === 2 && (profile === "review-heavy" || flag === 2)) {
      out.push({
        ...first,
        eventId: first.eventId + "-alias",
        kind: kinds[(group + 1) % kinds.length],
      });
    } else if (pos === 3 && (profile === "review-heavy" || flag === 5)) {
      out.push({
        ...first,
        kind: kinds[(group + 2) % kinds.length],
        evidence: template.evidence,
      });
    } else if (pos === 4 && flag === 1) {
      out.push({
        ...first,
        availableOn: date(0, 1),
        evidence: template.evidence,
      });
    } else if (pos === 4 && flag === 11) {
      out.push({ ...first, publishedOn: "2026-02-29" });
    } else {
      out.push({
        ...first,
        availableOn: date(-1, pos),
        evidence: template.evidence,
      });
    }
  }
  return freeze(permute(out, seed ^ 0xf0efdfcf));
}

function inventedPacket() {
  const sources = Array.from({ length: 100 }, (_, i) => {
    const excerpt = "Invented notice " + i + " • test-only\r\n";
    return {
      sourceId: "packet-" + i,
      kind: i % 13 === 0 ? "secondary" : "primary",
      title: "Synthetic packet " + i,
      url: null,
      excerpt,
      sha256: i === 99 ? hash(excerpt + "altered") : hash(excerpt),
      publishedOn: date(-5),
    };
  });
  const observations = Array.from({ length: 1_000 }, (_, i) => ({
    companyId: "fictional-packet-" + (i % 100),
    eventId: "press-notice-" + (i % 100),
    kind: i % 31 === 0 ? "refinancing" : "strategic-review",
    eventOn: date(-7),
    availableOn: i % 19 === 0 ? date(0, 1) : date(-i % 5),
    sourceId: "packet-" + (i % 100),
    locator: ["Exhibit A", "Exhibit A", "Exhibit B \u2022 2"][i % 3],
  }));
  return freeze({
    schemaVersion: 1,
    mode: "synthetic",
    asOf: cutoff,
    lookbackDays: 90,
    sources,
    observations,
  });
}

type Jobs = {
  rank: typeof import("../../packages/engine/src/sourcing.ts").rankSourcingSignals;
  packet: typeof import("../../pipeline/sourcing/intake.ts").intakeSourcingPacket;
};
function url(root: string, relative: string) {
  return pathToFileURL(join(resolve(root), relative)).href;
}
async function jobs(root: string): Promise<Jobs> {
  const [engine, pipeline] = await Promise.all([
    import(url(root, "packages/engine/src/sourcing.ts")),
    import(url(root, "pipeline/sourcing/intake.ts")),
  ]);
  return {
    rank: engine.rankSourcingSignals,
    packet: pipeline.intakeSourcingPacket,
  };
}

const stringify = (x: unknown) => JSON.stringify(x);
let parity = 0;
function exact(name: string, before: unknown, after: unknown) {
  const a = stringify(before);
  const b = stringify(after);
  if (a !== b) assert.deepStrictEqual(after, before, name);
  assert.equal(b, a, name + " serialized bytes");
  parity++;
}

function checkParity(before: Jobs, after: Jobs) {
  const a = signal("cutoff");
  const b = { ...a, kind: "refinancing" as const, availableOn: date(0, 1) };
  const rows = freeze([a, b, a]);
  for (const cutoffIt of [cutoff, date(0, 1)]) {
    exact(
      "one-millisecond cutoff",
      before.rank(cutoffIt, rows),
      after.rank(cutoffIt, rows),
    );
  }
  const visible = after.rank(cutoff, rows);
  assert.equal(visible.candidates.length, 1);
  assert.equal(visible.counts.future, 1);
  assert.equal(visible.counts.duplicate, 1);
  const conflicted = after.rank(date(0, 1), rows);
  assert.equal(conflicted.candidates.length, 0);
  assert.equal(conflicted.review[0].reason, "conflicting-event-identity");

  const archived = signal("alias", {
    eventOn: date(-100),
    publishedOn: date(-99),
    availableOn: date(-98),
  });
  const renamed = {
    ...archived,
    eventId: "new-spelling",
    eventOn: date(-1),
    publishedOn: date(-1),
    availableOn: date(0),
  };
  const aliasRows = freeze([archived, renamed]);
  exact(
    "stale witness reassigned to a newer event",
    before.rank(cutoff, aliasRows),
    after.rank(cutoff, aliasRows),
  );
  const aliases = after.rank(cutoff, aliasRows);
  assert.equal(aliases.candidates.length, 0);
  assert.equal(aliases.review.length, 2);
  assert.ok(
    aliases.review.every(
      (event) => event.reason === "conflicting-evidence-alias",
    ),
  );

  for (const [rawDate, input, options] of [
    ["2026-02-29", rows, undefined],
    [cutoff, null, undefined],
    [cutoff, Array(10_001).fill(null), undefined],
    [cutoff, rows, { companyIds: ["fictional-issuer", "FICTIONAL-ISSUER"] }],
    [cutoff, rows, { lookbackDays: 0 }],
    [cutoff, rows, { limit: 101 }],
  ] as [string, unknown, SourcingOptions | undefined][]) {
    exact(
      "malformed request",
      before.rank(rawDate, input, options),
      after.rank(rawDate, input, options),
    );
  }
  const years = freeze(
    [
      "1900-02-29",
      "2000-02-29",
      "2100-02-29",
      "2099-12-31",
      "2026-12-10T00:00:00.99Z",
      "2026-12-10T00:00:00.9Z",
      " 2026-12-10",
      "2026-12-10T24:00:00Z",
      "2026-12-10T23:59:60Z",
      "2026-12-10T00:00:00+00:00",
    ].map((eventOn, index) => signal("date-" + index, { eventOn })),
  );
  exact(
    "date validation variants",
    before.rank(cutoff, years),
    after.rank(cutoff, years),
  );
  const filingRows = freeze([
    signal("filing-example", {
      evidence: {
        ...a.evidence,
        url: "https://issuer.example.invalid/fictional#page=4",
      },
    }),
    signal("bare-date", {
      publishedOn: "2026-12-13",
      evidence: {
        ...a.evidence,
        url: "https://issuer.example.invalid/fictional",
      },
    }),
    signal("query", {
      evidence: {
        ...a.evidence,
        url: "https://issuer.example.invalid/fictional?x=y",
      },
    }),
  ]);
  exact(
    "filing mode only on reserved fictional host",
    before.rank(cutoff, filingRows, { mode: "filing" }),
    after.rank(cutoff, filingRows, { mode: "filing" }),
  );

  const escaped = [
    'Page "F"',
    "Page \u2028F",
    "Page é",
    "Page e\u0301",
    "Page /F",
    "Page \\F",
    "Page [F]",
    "Page :F",
    "Page F",
    "PAGE F",
    "Page 😀",
    "Page Ω",
  ];
  const manyWitnesses = freeze(
    escaped.map((locator, index) => ({
      ...a,
      evidence: {
        ...a.evidence,
        sourceId: "book-" + index,
        locator,
        title: "Invented " + locator,
      },
    })),
  );
  exact(
    "escaped locators, canonical duplicates and six witness cap",
    before.rank(cutoff, manyWitnesses),
    after.rank(cutoff, manyWitnesses),
  );
  assert.equal(
    after.rank(cutoff, manyWitnesses).candidates[0].trigger.evidence.length,
    6,
  );
  const manyObservations = freeze([
    ...Array.from({ length: 41 }, (_, index) => ({
      ...a,
      evidence: {
        ...a.evidence,
        locator: "Page " + index,
        sourceId: "book-" + index,
      },
    })),
    ...Array.from({ length: 41 }, (_, index) => ({
      ...a,
      kind: "divestiture" as const,
      evidence: {
        ...a.evidence,
        locator: "Page " + index,
        sourceId: "book-" + index,
      },
    })),
  ]);
  exact(
    "bounded conflict evidence with escaped ordering",
    before.rank(cutoff, manyObservations),
    after.rank(cutoff, manyObservations),
  );
  assert.equal(
    after.rank(cutoff, manyObservations).review[0].observations.length,
    12,
  );
  const manyEvents = freeze(
    Array.from({ length: 14 }, (_, index) => signal("many-" + index)),
  );
  exact(
    "per issuer trigger cap and ties",
    before.rank(cutoff, manyEvents),
    after.rank(cutoff, manyEvents),
  );
  assert.equal(after.rank(cutoff, manyEvents).candidates[0].triggers.length, 5);
  assert.equal(after.rank(cutoff, manyEvents).candidates[0].triggerCount, 14);

  for (let seed = 1; seed <= 30; seed++) {
    const synthetic = inventedSignals(
      113 + seed * 29,
      seed % 3 === 0 ? "review-heavy" : "mixed",
      seed + 0xddacb19,
    );
    for (const scope of [
      undefined,
      [" FICTIONAL-ISSUER-1 ", "fictional-issuer-2"],
    ]) {
      const options = {
        companyIds: scope,
        limit: 7 + seed,
        lookbackDays: 18 + seed,
      };
      const asOf = date(-seed % 6);
      exact(
        "seed " + seed,
        before.rank(asOf, synthetic, options),
        after.rank(asOf, synthetic, options),
      );
    }
  }
}

function percentile(samples: number[], pct: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  return Number(sorted[Math.ceil(sorted.length * pct) - 1].toFixed(3));
}
const stats = (samples: number[]) => ({
  p50ms: percentile(samples, 0.5),
  p95ms: percentile(samples, 0.95),
  minMs: percentile(samples, Number.EPSILON),
  maxMs: percentile(samples, 1),
});

let sink = 0;
type TimedResult = {
  status: string;
  counts: { input?: number; observations?: number };
};
function timed(call: () => TimedResult, batch: number) {
  const start = performance.now();
  let result: TimedResult | undefined;
  for (let i = 0; i < batch; i++) result = call();
  const ms = (performance.now() - start) / batch;
  // Consume a result field after timing without allocating a JSON copy.
  sink += result!.counts.input ?? result!.counts.observations ?? 0;
  return ms;
}

function bench(
  before: () => TimedResult,
  after: () => TimedResult,
  batch: number,
  pairs: number,
) {
  const baseline: number[] = [];
  const candidate: number[] = [];
  for (let i = 0; i < 12; i++) {
    before();
    after();
  }
  for (let i = 0; i < pairs; i++) {
    if (i === 0) globalThis.gc?.();
    if (i % 2 === 0) {
      baseline.push(timed(before, batch));
      candidate.push(timed(after, batch));
    } else {
      candidate.push(timed(after, batch));
      baseline.push(timed(before, batch));
    }
  }
  return {
    baseline: stats(baseline),
    candidate: stats(candidate),
    pairs,
    callsPerSample: batch,
  };
}

async function main() {
  const [oldRoot, newRoot, rawPairs = "30", option] = process.argv.slice(2);
  const pairs = Number(rawPairs);
  if (
    !oldRoot ||
    !newRoot ||
    !Number.isInteger(pairs) ||
    pairs < 10 ||
    pairs > 100 ||
    (option && option !== "--parity-only")
  ) {
    throw new Error(
      "Usage: node --expose-gc tests/fixtures/sourcing-perf-scorecard.ts OLD_CHECKOUT NEW_CHECKOUT [PAIRS=30] [--parity-only]",
    );
  }
  const [before, after] = await Promise.all([jobs(oldRoot), jobs(newRoot)]);
  checkParity(before, after);
  const scenarios = [
    { name: "mixed-100", rows: inventedSignals(100, "mixed"), batch: 11 },
    { name: "mixed-1000", rows: inventedSignals(1_000, "mixed"), batch: 3 },
    { name: "mixed-10000", rows: inventedSignals(10_000, "mixed"), batch: 1 },
    {
      name: "unique-instants-10000",
      rows: inventedSignals(10_000, "unique"),
      batch: 1,
    },
    {
      name: "review-heavy-10000",
      rows: inventedSignals(10_000, "review-heavy"),
      batch: 1,
    },
  ];
  const workload = scenarios.map(({ name, rows, batch }) => {
    const a = () => before.rank(cutoff, rows);
    const b = () => after.rank(cutoff, rows);
    const result = b();
    exact(name, a(), result);
    return {
      name,
      rows: rows.length,
      resultCounts: result.counts,
      ...(option ? {} : bench(a, b, batch, pairs)),
    };
  });
  const trialPacket = inventedPacket();
  const x = () => before.packet(trialPacket);
  const y = () => after.packet(trialPacket);
  const intake = y();
  exact("1,000 fictional packet observations", x(), intake);
  assert.equal(intake.status, "partial");
  assert.ok((intake.report?.counts.eligibleEvents ?? 0) > 0);
  assert.equal(intake.counts.sourceAccepted, 99);
  workload.push({
    name: "packet-1000",
    rows: 1_000,
    resultCounts: intake.report!.counts,
    ...(option ? {} : bench(x, y, 3, pairs)),
  });
  console.log(
    JSON.stringify(
      {
        node: process.version,
        platform: platform(),
        arch: arch(),
        cpu: cpus()[0]?.model,
        parity,
        workload,
        checksum: sink,
      },
      null,
      2,
    ),
  );
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
