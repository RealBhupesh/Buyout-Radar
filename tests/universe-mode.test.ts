import { afterEach, describe, expect, it } from "vitest";
import { dataMode, getCompanies, getCompany } from "../apps/web/lib/repository";
import universe from "../apps/web/data/universe.json";

const original = process.env.DATA_MODE;
afterEach(() => {
  if (original === undefined) delete process.env.DATA_MODE;
  else process.env.DATA_MODE = original;
});

describe("data mode", () => {
  it("defaults to the real universe", () => {
    delete process.env.DATA_MODE;
    expect(dataMode()).toBe("universe");
  });
  it("keeps the fictional universe behind DATA_MODE=demo", () => {
    process.env.DATA_MODE = "demo";
    expect(dataMode()).toBe("demo");
  });
  it("default mode serves only the published real companies", async () => {
    delete process.env.DATA_MODE;
    const companies = await getCompanies();
    expect(companies.map((c) => c.id)).toEqual(
      (universe as { id: string }[]).map((c) => c.id),
    );
    expect(companies.every((c) => c.dataKind === "verified")).toBe(true);
  });
  it("still opens a fictional company for the /demo pages", async () => {
    delete process.env.DATA_MODE;
    expect((await getCompany("demo-01"))?.dataKind).toBe("demo");
  });
});

describe("data mode validation", () => {
  it("rejects an unknown DATA_MODE instead of guessing", () => {
    process.env.DATA_MODE = "Supabase";
    expect(() => dataMode()).toThrow(/DATA_MODE/);
  });
  it("treats an empty DATA_MODE as the default universe", () => {
    process.env.DATA_MODE = "";
    expect(dataMode()).toBe("universe");
  });
});
