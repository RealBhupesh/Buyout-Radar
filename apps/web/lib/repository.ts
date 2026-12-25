import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import type { Company, Adjustment, SourceRef } from "@buyout/engine";
import { DEMO_COMPANIES } from "./demo";
import { provenanceIssues } from "./provenance";
import { screeningRow, type ScreeningRow } from "./research";
const companyProjection = `
  id,name,ticker,sector,description,market_cap,promoter_pct,pledged_pct,
  entry_multiple,growth_rate,data_kind,quality_issues,
  financials:financials!financials_company_id_fkey(data),
  adjustments:adjustments!adjustments_company_id_fkey(id,period,label,amount,quote,page,filing_id,status),
  source_refs:source_refs!source_refs_company(field,period,filing_id,page,url,title,kind)
`;

export const dataMode = () =>
  process.env.DATA_MODE === "supabase" ? "supabase" : "demo";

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
  if (dataMode() === "demo") return;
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
  ids?: string[],
  timeoutMs = 8_000,
): Promise<Company[]> {
  if (ids?.length === 0) return [];
  if (dataMode() === "demo")
    return ids
      ? DEMO_COMPANIES.filter((c) => ids.includes(c.id))
      : DEMO_COMPANIES;
  let query = researchDatabase()
    .from("companies")
    .select(companyProjection)
    .eq("is_published", true)
    .order("name")
    .order("id");
  if (ids)
    query = ids.length === 1 ? query.eq("id", ids[0]) : query.in("id", ids);
  const { data, error } = await query
    .limit(ids?.length ?? 1000)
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
export const getCompanies = cache(async (ids?: string[]) => loadCompanies(ids));

// Only the bundled, immutable demo universe can be reused between requests.
// Each database result must reflect that read's evidence and publication state.
let demoRows: ScreeningRow[] | undefined;
export function screeningRows(companies: Company[]) {
  if (companies === DEMO_COMPANIES)
    return (demoRows ??= companies.map(screeningRow));
  return companies.map(screeningRow);
}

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
  async (id: string) => (await loadCompanies([id]))[0],
);
