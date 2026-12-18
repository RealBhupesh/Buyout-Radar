import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import type { Company, Adjustment, SourceRef } from "@buyout/engine";
import { DEMO_COMPANIES } from "./demo";
import universe from "../data/universe.json";
import { provenanceIssues } from "./provenance";
const companyProjection =
  "*,financials:financials!financials_company_id_fkey(*),adjustments:adjustments!adjustments_company_id_fkey(*),source_refs:source_refs!source_refs_company(*)";

/** Real filing-backed companies by default; fictional ones only on request. */
export function dataMode(): "supabase" | "demo" | "universe" {
  const mode = process.env.DATA_MODE ?? "";
  if (mode === "") return "universe";
  if (mode === "supabase" || mode === "demo") return mode;
  // A typo must not silently serve a different dataset.
  throw new Error(
    `Unknown DATA_MODE "${mode}": use demo, supabase or leave it unset`,
  );
}
export const UNIVERSE_COMPANIES = universe as unknown as Company[];

class ResearchDatabaseUnavailable extends Error {}

function researchDatabase() {
  const url = process.env.SUPABASE_URL,
    key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new ResearchDatabaseUnavailable();
  try {
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch {
    // Invalid or unsupported environment configuration; never surface its values.
    throw new ResearchDatabaseUnavailable();
  }
}

export async function checkResearchDatabase() {
  if (dataMode() !== "supabase") return;
  const { error } = await researchDatabase()
    .from("companies")
    .select(companyProjection, { head: true })
    .eq("is_published", true)
    .limit(1)
    .retry(false)
    .abortSignal(AbortSignal.timeout(3000));
  if (error) throw new Error("Research database health check failed");
}

async function loadCompanies(
  id?: string,
  timeoutMs = 8_000,
): Promise<Company[]> {
  if (dataMode() === "demo")
    return id ? DEMO_COMPANIES.filter((c) => c.id === id) : DEMO_COMPANIES;
  if (dataMode() === "universe") {
    if (!id) return UNIVERSE_COMPANIES;
    // Fictional companies stay reachable from the labelled /demo screen.
    return [...UNIVERSE_COMPANIES, ...DEMO_COMPANIES].filter(
      (c) => c.id === id,
    );
  }
  let query = researchDatabase()
    .from("companies")
    .select(companyProjection)
    .eq("is_published", true)
    .order("name")
    .order("id");
  if (id) query = query.eq("id", id);
  const { data, error } = await query
    .limit(id ? 1 : 1000)
    .retry(false)
    .abortSignal(AbortSignal.timeout(timeoutMs));
  if (error) throw new ResearchDatabaseUnavailable();
  return (data ?? []).map((row) => {
    const c: Company = {
      id: row.id,
      name: row.name,
      ticker: row.ticker,
      sector: row.sector,
      description: row.description,
      marketCap: Number(row.market_cap),
      promoterPct: Number(row.promoter_pct),
      pledgedPct: Number(row.pledged_pct),
      entryMultiple: Number(row.entry_multiple),
      growthRate: Number(row.growth_rate),
      dataKind: row.data_kind,
      qualityIssues: row.quality_issues ?? [],
      financials: (row.financials ?? [])
        .map((f: { data: Company["financials"][number] }) => f.data)
        .sort(
          (
            a: Company["financials"][number],
            b: Company["financials"][number],
          ) => a.year - b.year,
        ),
      adjustments: (row.adjustments ?? []).map(
        (a: Record<string, unknown>): Adjustment => ({
          id: String(a.id),
          year: Number(a.period),
          label: String(a.label),
          amount: Number(a.amount),
          quote: String(a.quote),
          page: Number(a.page),
          filingId: String(a.filing_id),
          status: a.status as Adjustment["status"],
        }),
      ),
      sources: (row.source_refs ?? []).map(
        (s: Record<string, unknown>): SourceRef => ({
          field: s.field as SourceRef["field"],
          year: Number(s.period),
          filingId: String(s.filing_id),
          page: Number(s.page),
          url: String(s.url),
          title: String(s.title),
          kind: s.kind as SourceRef["kind"],
        }),
      ),
    };
    c.qualityIssues = [...c.qualityIssues, ...provenanceIssues(c)];
    return c;
  });
}
export const getCompanies = cache(async () => loadCompanies());

// A failed read differs from a successful read of an empty universe. Only pages
// with their own limited-state UI opt in; the APIs still report HTTP 503.
export const getScreeningUniverse = cache(async () => {
  try {
    // Do not make a visitor wait the full API budget for the independently
    // available filing dossier. A slow query is still an unavailable read here.
    return {
      available: true as const,
      companies: await loadCompanies(undefined, 2_500),
    };
  } catch (error) {
    if (error instanceof ResearchDatabaseUnavailable)
      return { available: false as const, companies: [] };
    throw error;
  }
});
export const getCompany = cache(
  async (id: string) => (await loadCompanies(id))[0],
);
