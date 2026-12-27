"use client";
import { useState } from "react";
import type { Assumptions, Company } from "@buyout/engine";
import type { DealTerms } from "../lib/diligence";
import { scenarioQuery } from "../lib/scenario";
import { Glyph } from "./icons";
export function OnePagerButton({
  company,
  assumptions,
  terms,
  disabled,
  onMessage,
}: {
  company: Company;
  assumptions: Assumptions;
  terms: DealTerms;
  disabled: boolean;
  onMessage: (message: string) => void;
}) {
  const [building, setBuilding] = useState(false);
  const download = async () => {
    setBuilding(true);
    onMessage("");
    try {
      const query = new URLSearchParams(scenarioQuery(assumptions));
      for (const [key, value] of Object.entries(terms))
        query.set(key, String(value));
      const response = await fetch(
        `/api/companies/${company.id}/one-pager?${query}`,
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || "PDF failed");
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = `${company.ticker}-one-pager.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      onMessage(
        "One-page PDF downloaded with your current assumptions and deal terms.",
      );
    } catch (e) {
      onMessage((e as Error).message);
    } finally {
      setBuilding(false);
    }
  };
  return (
    <button
      className="button tonal"
      onClick={download}
      disabled={disabled || building}
    >
      <Glyph name="download" size={15} />
      {building ? "Building PDF…" : "One-page PDF"}
    </button>
  );
}
