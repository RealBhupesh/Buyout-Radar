import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  checkResearchDatabase,
  getCompanies,
  getCompaniesById,
  getCompany,
  getScreeningUniverse,
} from "../apps/web/lib/repository";

const row = (id: string) => ({ id, name: id, data_kind: "demo" });
let now = 0,
  test = 0;
let reply: (url: URL) => Response | Promise<Response>;
const fetch = vi.fn(async (url: string | URL) => reply(new URL(String(url))));

beforeEach(() => {
  now = 1_000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubEnv("DATA_MODE", "supabase");
  // A distinct project per test also proves settings are part of the key.
  vi.stubEnv("SUPABASE_URL", `https://research-${test++}.example`);
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  vi.stubEnv("RESEARCH_CACHE_SECONDS", "10");
  vi.stubGlobal("fetch", fetch);
  fetch.mockClear();
  reply = () => Response.json([row("one"), row("two")]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reuses a read until it expires, then reads again", async () => {
  await getCompanies();
  now += 9_999;
  expect((await getCompanies()).map((c) => c.id)).toEqual(["one", "two"]);
  expect(fetch).toHaveBeenCalledTimes(1);
  now += 1;
  reply = () => Response.json([row("two")]);
  expect((await getCompanies()).map((c) => c.id)).toEqual(["two"]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("reports an outage once the entry expires instead of serving old data", async () => {
  expect((await getScreeningUniverse()).available).toBe(true);
  now += 10_000;
  reply = () => Response.json({ message: "down" }, { status: 503 });
  expect((await getScreeningUniverse()).available).toBe(false);
});
it("does not remember failures or missing companies", async () => {
  reply = () => Response.json({ message: "down" }, { status: 503 });
  await expect(getCompanies()).rejects.toThrow();
  reply = () => Response.json([]);
  expect(await getCompany("new")).toBeUndefined();
  reply = () => Response.json([row("new")]);
  expect((await getCompany("new"))?.id).toBe("new");
  expect(fetch).toHaveBeenCalledTimes(3);
});
it("answers company reads from a fresh universe", async () => {
  await getCompanies();
  expect((await getCompany("two"))?.id).toBe("two");
  expect(await getCompaniesById(["two", "one"])).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("shares simultaneous reads only within the same time budget", async () => {
  await Promise.all([getCompanies(), getCompanies(), getScreeningUniverse()]);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("does not share data between credentials", async () => {
  await getCompanies();
  vi.stubEnv("SUPABASE_ANON_KEY", "other-key");
  await getCompanies();
  expect(fetch).toHaveBeenCalledTimes(2);
});
it("can be disabled, and a malformed setting disables it", async () => {
  for (const value of ["0", "-5", "ten"]) {
    vi.stubEnv("RESEARCH_CACHE_SECONDS", value);
    fetch.mockClear();
    await getCompanies();
    await getCompanies();
    expect(fetch).toHaveBeenCalledTimes(2);
  }
});
it("keeps the health check live", async () => {
  await getCompanies();
  await checkResearchDatabase();
  await checkResearchDatabase();
  expect(fetch).toHaveBeenCalledTimes(3);
});
