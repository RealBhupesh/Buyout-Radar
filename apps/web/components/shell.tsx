"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Glyph, Mark } from "./icons";
import { PanelDialog } from "./dialog";

const destinations = [
  { href: "/tour", label: "Start here" },
  { href: "/", label: "Opportunity radar" },
  { href: "/signals", label: "Sourcing signals" },
  { href: "/signals/inbox", label: "Sourcing inbox" },
  { href: "/precedents", label: "Precedent deals" },
  { href: "/pilot", label: "Filing pilot" },
  { href: "/watchlist", label: "Saved research" },
  { href: "/methodology", label: "Methodology" },
];

function activeDestination(path: string) {
  if (path.startsWith("/company/") || path === "/compare") return "/";
  if (path === "/pilot" || path.startsWith("/pilot/")) return "/pilot";
  if (path === "/signals/inbox") return path;
  if (path.startsWith("/signals/")) return "/signals";
  return path;
}

export function Shell({
  children,
  coverageLine = null,
}: {
  children: React.ReactNode;
  /** Shown only when the real universe is being served. */
  coverageLine?: string | null;
}) {
  const active = activeDestination(usePathname());
  const [menu, setMenu] = useState(false);
  const nav = (label: string, className: string) => (
    <nav aria-label={label} className={className}>
      {destinations.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          className="editorial-nav-link"
          aria-current={active === href ? "page" : undefined}
          prefetch={false}
          onClick={() => setMenu(false)}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
  return (
    <div className="editorial-shell">
      <a className="editorial-skip" href="#main">
        Skip to research
      </a>
      <header className="editorial-header">
        <div className="editorial-header-inner">
          <Link
            href="/"
            className="editorial-brand"
            aria-label="Buyout Radar home"
            prefetch={false}
          >
            <Mark size={24} />
            <span>Buyout Radar</span>
          </Link>
          {nav("Primary navigation", "editorial-primary-nav")}
          <div className="editorial-mobile-nav">
            <PanelDialog
              title="Workspace navigation"
              description="Buyout Radar acquisition research. India, INR crore."
              open={menu}
              onOpenChange={setMenu}
              trigger={
                <button className="editorial-menu-button" type="button">
                  Menu
                </button>
              }
            >
              {nav("Mobile navigation", "editorial-nav-panel")}
            </PanelDialog>
          </div>
        </div>
      </header>
      <main id="main" className="editorial-workspace" tabIndex={-1}>
        {children}
      </main>
      <footer className="editorial-footer">
        <div className="editorial-footer-inner">
          <div>
            <span className="editorial-kicker">Buyout Radar</span>
            <p>Acquisition research · India · INR crore</p>
          </div>
          <div className="editorial-footer-links">
            {coverageLine && (
              <Link href="/methodology#coverage" prefetch={false}>
                {coverageLine}
              </Link>
            )}
            <Link href="/methodology" prefetch={false}>
              Assumptions & provenance <Glyph name="arrow" size={13} />
            </Link>
            <a
              href="https://github.com/RealBhupesh/Buyout-Radar"
              target="_blank"
              rel="noreferrer"
            >
              Source repository <Glyph name="arrow" size={13} />
            </a>
          </div>
        </div>
        <noscript>
          {nav("Workspace links without JavaScript", "editorial-no-js-nav")}
        </noscript>
      </footer>
    </div>
  );
}
