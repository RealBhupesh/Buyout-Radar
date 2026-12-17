import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { ShanthiUnderwriting } from "../apps/web/components/shanthi-underwriting";
import { shanthiScenario } from "../apps/web/lib/shanthi-underwriting";
import {
  DEFAULT_ASSUMPTIONS,
  ebitdaHeadroom,
  exitYearReturns,
  maxEntryPrice,
  runLbo,
  stressTest,
} from "../packages/engine/src/index";
import { base } from "./fixtures";

vi.mock("../apps/web/lib/shanthi-underwriting", async (load) => {
  const actual =
    await load<typeof import("../apps/web/lib/shanthi-underwriting")>();
  return { ...actual, shanthiScenario: vi.fn(actual.shanthiScenario) };
});

it("does not diagnose a funding shortfall when a funded scenario has no breakpoint", () => {
  // Fictional no-debt scenario: all operating cash is reinvested, and a zero
  // exit multiple leaves no terminal equity. No shortfall actually occurred.
  const financial = { ...base, debt: 0, cash: 0 };
  const assumptions = {
    ...DEFAULT_ASSUMPTIONS,
    holdYears: 1,
    entryMultiple: 8,
    exitMultiple: 0,
    growthRate: 0,
    leverage: 0,
    taxRate: 0,
    feesRate: 0,
    capexRate: 0.2,
  };
  const model = runLbo(financial, [], assumptions);
  expect(model.exitEquity).toBe(0);
  expect(model.investable).toBe(true);
  expect(model.fundingGap).toBe(0);
  expect(maxEntryPrice(financial, [], assumptions)).toBeNull();

  vi.mocked(shanthiScenario).mockReturnValueOnce({
    assumptions,
    model,
    stress: stressTest(financial, [], assumptions),
    exits: exitYearReturns(financial, [], assumptions),
    headroom: ebitdaHeadroom(financial, [], assumptions),
    entrySharePrice: 93.75,
    hurdleSharePrice: null,
  });
  const html = renderToStaticMarkup(createElement(ShanthiUnderwriting));
  expect(html).toContain(
    "Illustrative per-share model breakpoint unavailable for the selected assumptions.",
  );
  // Genuine funding and modeled entry remain separate displayed values.
  expect(html).not.toContain(
    "The current funding gap prevents a hurdle-price calculation.",
  );
  expect(html).toContain("₹93.75 / share");
  expect(html).toMatch(/<dt>Funding shortfall<\/dt><dd>₹0\.00 Cr<\/dd>/u);
});

it("keeps the funded base-case breakpoint separate from modeled entry and return", () => {
  const html = renderToStaticMarkup(createElement(ShanthiUnderwriting));
  expect(html).toContain(
    "Illustrative model breakpoint: ₹161.15 per share at the 20.0% IRR hurdle, under the selected assumptions. Not an offer, valuation, or recommendation.",
  );
  expect(html).toContain("₹517.56 / share");
  expect(html).toMatch(/<dt>Five-year sponsor IRR<\/dt><dd>-8\.6%<\/dd>/u);
});
