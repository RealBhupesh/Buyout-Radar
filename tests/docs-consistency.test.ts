import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { tourFacts } from "../apps/web/lib/tour";
import type { Company } from "../packages/engine/src/index";
import type { Coverage } from "../apps/web/lib/coverage";
import type { RealEval } from "../pipeline/eval/real/evaluate";

const read = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const facts = tourFacts(
  read("apps/web/data/universe.json") as Company[],
  read("apps/web/data/universe-report.json") as Coverage,
  read("pipeline/eval/real-latest.json") as RealEval,
);
const readme = readFileSync("README.md", "utf8");

// The README is the first thing a reviewer reads; its numbers must match the published data.
describe("README numbers", () => {
  it("states the published company and figure counts", () => {
    expect(readme).toContain(
      `Radar screens ${facts.data.companies} listed companies`,
    );
    expect(readme).toContain(`${facts.data.figures} reported figures`);
  });
  it("states the funnel result", () => {
    expect(readme).toContain(
      `${facts.funnel.screened} screened → ${facts.funnel.shortlisted} shortlisted`,
    );
  });
  it("does not claim an accuracy that was not measured", () => {
    if (facts.accuracy.startsWith("Not yet measured"))
      expect(readme).toMatch(/no real-world accuracy is claimed/);
  });
});
