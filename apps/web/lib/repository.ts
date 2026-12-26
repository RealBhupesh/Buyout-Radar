import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import type { Company, Adjustment, SourceRef } from "@buyout/engine";
import { DEMO_COMPANIES } from "./demo";
import universe from "../data/universe.json";
import { provenanceIssues } from "./provenance";
// Only the columns mapped below; a universe read repeats them per source row.
// A single literal so the client can infer row types.
const companyProjection =
  "id,name,ticker,sector,description,market_cap,promoter_pct,pledged_pct,entry_multiple,growth_rate,data_kind,quality_issues,financials:financials!financials_company_id_fkey(data),adjustments:adjustments!adjustments_company_id_fkey(id,period,label,amount,quote,page,filing_id,status),source_refs:source_refs!source_refs_company(field,period,filing_id,page,url,title,kind)";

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

async function readCompanies(
  ids?: string[],
  timeoutMs = 8_000,
): Promise<Company[]> {
  if (dataMode() === "demo")
    return ids
      ? DEMO_COMPANIES.filter((c) => ids.includes(c.id))
      : DEMO_COMPANIES;
  if (ids?.length === 0) return [];
  if (dataMode() === "universe") {
    if (!ids) return UNIVERSE_COMPANIES;
    // Fictional companies stay reachable from the labelled /demo screen.
    return [...UNIVERSE_COMPANIES, ...DEMO_COMPANIES].filter((c) =>
      ids.includes(c.id),
    );
  }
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

/** Longest configurable reuse, so a typo cannot pin old research for hours. */
const MAX_CACHE_SECONDS = 300;
const DEFAULT_CACHE_SECONDS = 10;
const MAX_CACHE_ENTRIES = 200;

function cacheMs() {
  const raw = process.env.RESEARCH_CACHE_SECONDS?.trim();
  const seconds = raw ? Number(raw) : DEFAULT_CACHE_SECONDS;
  // A malformed setting falls back to always reading the database.
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(seconds, MAX_CACHE_SECONDS) * 1000
    : 0;
}

const cached = new Map<string, { readAt: number; companies: Company[] }>();
const inFlight = new Map<string, Promise<Company[]>>();

/**
 * Reuses a successful database read within this server process for a few
 * seconds. Entries expire outright and are never served stale. Failures and
 * missing records are not stored, so recovery and new companies show at once.
 */
async function loadCompanies(
  ids?: string[],
  timeoutMs = 8_000,
): Promise<Company[]> {
  const ttl = cacheMs();
  if (dataMode() === "demo" || ids?.length === 0 || !ttl)
    return readCompanies(ids, timeoutMs);
  // Settings are part of the key: another project or role never shares data.
  const scope = JSON.stringify([
    process.env.SUPABASE_URL,
    process.env.SUPABASE_ANON_KEY,
  ]);
  const wanted = ids && [...new Set(ids)].sort();
  const key = scope + (wanted ? JSON.stringify(wanted) : "");
  const now = performance.now();
  const fresh = (k: string) => {
    const entry = cached.get(k);
    if (entry && now - entry.readAt < ttl) return entry.companies;
    cached.delete(k);
    return undefined;
  };
  const universe = fresh(scope);
  if (!wanted && universe) return universe;
  if (wanted) {
    const known = universe?.filter((c) => wanted.includes(c.id));
    if (known?.length === wanted.length) return known;
    const exact = fresh(key);
    if (exact) return exact;
  }
  // Callers with different time budgets must not inherit each other's abort.
  const flight = `${timeoutMs}:${key}`;
  const pending = inFlight.get(flight);
  if (pending) return pending;
  const read = readCompanies(wanted, timeoutMs)
    .then((companies) => {
      if (companies.length && (!wanted || companies.length === wanted.length)) {
        // Age counts from the request, so data is never older than the limit.
        cached.delete(key);
        cached.set(key, { readAt: now, companies });
        if (cached.size > MAX_CACHE_ENTRIES)
          cached.delete(cached.keys().next().value!);
      }
      return companies;
    })
    .finally(() => inFlight.delete(flight));
  inFlight.set(flight, read);
  return read;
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
  async (id: string) => (await loadCompanies([id]))[0],
);
/** Reads only the requested records; order follows the database, not `ids`. */
export const getCompaniesById = (ids: string[]) => loadCompanies(ids);
