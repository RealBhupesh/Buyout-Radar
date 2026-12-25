import { afterEach, expect, it, vi } from "vitest";
import * as excel from "@buyout/excel";
import ExcelJS from "exceljs";
import { POST } from "../apps/web/app/api/companies/[id]/model/route";
import { GET as exportModel } from "../apps/web/app/api/companies/[id]/export/route";
import { GET as listCompanies } from "../apps/web/app/api/companies/route";
import { GET as health } from "../apps/web/app/api/health/route";
import { GET as source } from "../apps/web/app/api/sources/[id]/route";
import { readJson } from "../apps/web/lib/api";
import { getCompanies, getScreeningUniverse } from "../apps/web/lib/repository";
import { parseScenario, scenarioFromQuery } from "../apps/web/lib/scenario";
import { DEFAULT_ASSUMPTIONS } from "../packages/engine/src/index";
const context = (id: string) => ({ params: Promise.resolve({ id }) });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("reports database outages consistently and recovers on a fresh read", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://research.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  let available = false;
  const fetch = vi.fn(async () =>
    available
      ? new Response(null, { status: 200 })
      : Response.json(
          { message: "Internal upstream error details" },
          { status: 403 },
        ),
  );
  vi.stubGlobal("fetch", fetch);
  const request = new Request("http://localhost/api", {
    method: "POST",
    body: "{}",
  });
  const id = context("demo-01");
  for (const read of [
    listCompanies,
    () => POST(request, id),
    () => exportModel(request, id),
    () => source(request, id),
  ]) {
    const response = await read();
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Research data unavailable",
    });
  }
  const unavailable = await health();
  expect(unavailable.status).toBe(503);
  expect(await unavailable.json()).toMatchObject({
    status: "unavailable",
    dataMode: "supabase",
  });
  available = true;
  expect((await health()).status).toBe(200);
  expect(fetch.mock.calls.at(-1)).toEqual([
    expect.stringContaining("/rest/v1/companies"),
    expect.objectContaining({
      method: "HEAD",
      signal: expect.any(AbortSignal),
    }),
  ]);
});
it("distinguishes rejected screening reads from an empty published universe", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://research.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  const fetch = vi.fn(async () => Response.json([], { status: 200 }));
  fetch.mockImplementationOnce(async () =>
    Response.json({ message: "Unavailable" }, { status: 503 }),
  );
  vi.stubGlobal("fetch", fetch);
  expect(await getScreeningUniverse()).toEqual({
    available: false,
    companies: [],
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await getScreeningUniverse()).toEqual({
    available: true,
    companies: [],
  });
});
it("limits comparison reads to the selected published IDs and retains source evidence", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://research.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  const fetch = vi.fn(async (_url: string) => Response.json([]));
  vi.stubGlobal("fetch", fetch);
  expect(await getCompanies([])).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  await getCompanies(["one", "two"]);
  expect(fetch).toHaveBeenCalledTimes(1);
  const { searchParams } = new URL(fetch.mock.calls[0][0]);
  expect(searchParams.get("id")).toBe("in.(one,two)");
  expect(searchParams.get("limit")).toBe("2");
  expect(searchParams.get("is_published")).toBe("eq.true");
  expect(searchParams.get("select")).toContain(
    "financials_company_id_fkey(data)",
  );
  expect(searchParams.get("select")).toContain(
    "source_refs_company(field,period,filing_id,page,url,title,kind)",
  );
});

it("aborts a slow homepage read without shortening the full screening API budget", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_URL", "https://research.example");
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  const controller = new AbortController();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValueOnce(controller.signal);
  let received: AbortSignal | null | undefined;
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    received = init.signal;
    return new Promise<Response>((_, reject) =>
      init.signal?.addEventListener(
        "abort",
        () => reject(init.signal?.reason),
        { once: true },
      ),
    );
  });
  vi.stubGlobal("fetch", fetch);
  const screen = getScreeningUniverse();
  await vi.waitFor(() => expect(received).toBe(controller.signal));
  controller.abort(
    new DOMException("Screening read timed out", "TimeoutError"),
  );
  expect(await screen).toEqual({ available: false, companies: [] });
  expect(timeout).toHaveBeenCalledWith(2_500);
  expect(fetch).toHaveBeenCalledTimes(1);

  fetch.mockResolvedValueOnce(Response.json([]));
  expect(await getCompanies()).toEqual([]);
  expect(timeout).toHaveBeenLastCalledWith(8_000);
});

it("does not use fictional data if the configured database settings are missing or malformed", async () => {
  vi.stubEnv("DATA_MODE", "supabase");
  vi.stubEnv("SUPABASE_ANON_KEY", "");
  expect(await getScreeningUniverse()).toEqual({
    available: false,
    companies: [],
  });
  vi.stubEnv("SUPABASE_ANON_KEY", "test-key");
  vi.stubEnv("SUPABASE_URL", "not a valid origin");
  expect(await getScreeningUniverse()).toEqual({
    available: false,
    companies: [],
  });
});

it("models a valid company without credentials and tags the data kind", async () => {
  const r = await POST(
    new Request("http://localhost/api/model", {
      method: "POST",
      body: JSON.stringify({ growthRate: 0.1 }),
    }),
    context("demo-01"),
  );
  expect(r.status).toBe(200);
  const body = await r.json();
  expect(body.dataKind).toBe("demo");
  expect(body.model.investable).toBe(true);
  expect(body.assumptions.growthRate).toBe(0.1);
});

it("shares only successful demo base exports and recalculates edited scenarios", async () => {
  vi.stubEnv("DATA_MODE", "demo");
  const build = vi.spyOn(excel, "buildWorkbook");
  const download = (growthRate?: number) => {
    const url = new URL("http://localhost/api/companies/demo-01/export");
    if (growthRate !== undefined)
      url.searchParams.set("scenario", JSON.stringify({ growthRate }));
    return exportModel(new Request(url), context("demo-01"));
  };
  build.mockRejectedValueOnce(new Error("Transient workbook failure"));
  expect((await download()).status).toBe(400);
  const [first, second] = await Promise.all([download(), download(0.055)]);
  expect(build).toHaveBeenCalledTimes(2);
  expect(first.status).toBe(200);
  expect(first.headers.get("Cache-Control")).toBe("no-store");
  const bytes = await first.arrayBuffer();
  expect(await second.arrayBuffer()).toEqual(bytes);
  const edited = await download(0.15);
  expect(build).toHaveBeenCalledTimes(3);
  const result = async (buffer: ArrayBuffer) => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(buffer as never);
    return book.getWorksheet("Returns")!.getCell("B8").result;
  };
  expect(await result(await edited.arrayBuffer())).toBeGreaterThan(
    Number(await result(bytes)),
  );
});
it("rejects inherited property names and malformed assumptions", () => {
  expect(() => parseScenario({ toString: 1 }, DEFAULT_ASSUMPTIONS)).toThrow(
    /unknown/i,
  );
  expect(
    scenarioFromQuery('{"growthRate":"20%"}', { ...DEFAULT_ASSUMPTIONS }).error,
  ).not.toBeNull();
});
it("caps streamed bodies even when content-length is absent", async () => {
  await expect(
    readJson(
      new Request("http://localhost", {
        method: "POST",
        body: '{"large":"' + "x".repeat(10000) + '"}',
      }),
    ),
  ).rejects.toThrow(/large/i);
});
it("returns honest not-found and incomplete-data responses", async () => {
  expect(
    (
      await POST(
        new Request("http://localhost", { method: "POST", body: "{}" }),
        context("missing"),
      )
    ).status,
  ).toBe(404);
  expect(
    (
      await exportModel(
        new Request("http://localhost/export"),
        context("demo-18"),
      )
    ).status,
  ).toBe(422);
});
