import { afterEach, describe, expect, it, vi } from "vitest";
import {
  companyAssumptions,
  irr,
  projectCashFlows,
  runLbo,
  sensitivity,
  solveHurdle,
} from "../packages/engine/src/index";
import { num } from "../apps/web/lib/format";
import { DEMO_COMPANIES } from "../apps/web/lib/demo";
import { getCompaniesById } from "../apps/web/lib/repository";
import {
  analyze,
  DEFAULT_BUY_BOX,
  researchRow,
  screen,
} from "../apps/web/lib/research";
import { researchCsv } from "../apps/web/lib/research-export";

// Structural checks for the fast paths. No timing assertions: they are noisy.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const npv = (flows: number[], r: number) =>
  flows.reduce((sum, v, i) => sum + v / (1 + r) ** i, 0);

describe("closed-form returns", () => {
  it("discounts a single exit flow back to the outlay", () => {
    for (const flows of [
      [-100, 0, 0, 0, 0, 250],
      [-100, 40],
      [-100, 0, 0, 1],
      [-100, 0, 180, 0, 0],
    ])
      expect(npv(flows, irr(flows)!)).toBeCloseTo(0, 8);
  });
  it("still solves flows with interim distributions", () => {
    const flows = [-100, 10, 0, 30, 90];
    expect(npv(flows, irr(flows)!)).toBeCloseTo(0, 8);
  });
  it("keeps the total-loss and unbounded boundaries", () => {
    expect(irr([-100, 0, 0])).toBe(-1);
    expect(irr([-1, 1e13])).toBeNull();
    expect(irr([-1e12, 1])).toBe(-0.999999999);
  });
});

describe("solver fast paths agree with the full model", () => {
  for (const c of DEMO_COMPANIES.slice(0, 12)) {
    const base = c.financials.at(-1)!,
      a = companyAssumptions(c);
    it(`${c.id}: hurdle solutions earn the hurdle`, () => {
      for (const variable of ["growthRate", "exitMultiple"] as const) {
        const value = solveHurdle(base, c.adjustments, a, variable);
        if (value === null) continue;
        const solved = runLbo(base, c.adjustments, { ...a, [variable]: value });
        expect(solved.irr).toBeCloseTo(a.hurdleRate, 9);
      }
    });
    it(`${c.id}: every grid cell is the model's own IRR`, () => {
      for (const kind of ["multiples", "operating"] as const) {
        const grid = sensitivity(base, c.adjustments, a, kind);
        grid.rows.forEach((row, i) =>
          grid.columns.forEach((col, j) => {
            const m = runLbo(base, c.adjustments, {
              ...a,
              ...(kind === "multiples"
                ? { entryMultiple: row, exitMultiple: col }
                : { leverage: row, growthRate: col }),
            });
            expect(grid.cells[i][j]).toBe(m.investable ? m.irr : null);
          }),
        );
      }
    });
  }
  it("returns the same schedule from the model and the projection helper", () => {
    const c = DEMO_COMPANIES[0],
      base = c.financials.at(-1)!,
      a = companyAssumptions(c),
      m = runLbo(base, c.adjustments, a);
    expect(projectCashFlows(base, m.entryEbitda, m.initialDebt, a)).toEqual(
      m.projections,
    );
  });
});

describe("list payload", () => {
  it("screens and exports identically from the browser rows", () => {
    const full = screen(DEMO_COMPANIES.map(analyze), DEFAULT_BUY_BOX),
      rows = screen(DEMO_COMPANIES.map(researchRow), DEFAULT_BUY_BOX);
    expect(rows.map((r) => r.company.id)).toEqual(
      full.map((r) => r.company.id),
    );
    expect(researchCsv(rows)).toBe(researchCsv(full.map((r) => ({ ...r }))));
  });
  it("does not carry evidence ledgers or statements", () => {
    const rows = DEMO_COMPANIES.map(researchRow);
    expect(JSON.stringify(rows)).not.toMatch(/filingId|projections|sources/);
    expect(JSON.stringify(rows).length / rows.length).toBeLessThan(600);
  });
});

it("reads only the compared companies from the database", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://research.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  const fetch = vi.fn(async (_url: string | URL) => Response.json([]));
  vi.stubGlobal("fetch", fetch);
  expect(await getCompaniesById([])).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  await getCompaniesById(["one", "two"]);
  const url = new URL(String(fetch.mock.calls[0][0]));
  expect(url.searchParams.get("id")).toBe("in.(one,two)");
  expect(url.searchParams.get("is_published")).toBe("eq.true");
  expect(url.searchParams.get("limit")).toBe("2");
  expect(url.searchParams.get("select")).not.toContain("*");
});

it("reads every column the page model needs from a projected row", async () => {
  // Serve only the selected columns, as PostgREST would, and require a full
  // round trip. A column missing from the projection fails here.
  const source = DEMO_COMPANIES[0];
  const pick = (row: Record<string, unknown>, columns: string) =>
    Object.fromEntries(columns.split(",").map((k) => [k, row[k]]));
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://projection.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: string | URL) => {
    const select = new URL(String(input)).searchParams.get("select")!;
    const nested = (name: string) =>
      new RegExp(`${name}![a-z_]+\\(([^)]*)\\)`).exec(select)![1];
    const row = {
      ...source,
      market_cap: source.marketCap,
      promoter_pct: source.promoterPct,
      pledged_pct: source.pledgedPct,
      entry_multiple: source.entryMultiple,
      growth_rate: source.growthRate,
      data_kind: source.dataKind,
      quality_issues: source.qualityIssues,
    };
    return Response.json([
      {
        ...pick(row, select.split(",financials:")[0]),
        financials: source.financials.map((data) =>
          pick({ data }, nested("financials")),
        ),
        adjustments: source.adjustments.map((a) =>
          pick(
            { ...a, period: a.year, filing_id: a.filingId },
            nested("adjustments"),
          ),
        ),
        source_refs: source.sources.map((s) =>
          pick(
            { ...s, period: s.year, filing_id: s.filingId },
            nested("source_refs"),
          ),
        ),
      },
    ]);
  });
  expect(await getCompaniesById([source.id])).toEqual([source]);
});

it("formats Indian digit groups for each precision", () => {
  expect(num(1234567.891)).toBe("12,34,568");
  expect(num(1234567.891, 2)).toBe("12,34,567.89");
  expect(num(1234567.891)).toBe("12,34,568");
});
