"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ComponentProps } from "react";

/** Long enough that sweeping across a table or chart requests nothing. */
const DWELL_MS = 80;

/**
 * Research pages render per request, so Next's viewport prefetch fetches only
 * their route outline and a click still waits for the server. This also loads
 * the page itself once a visitor points at, focuses or touches the link. Keep
 * the outline (null, not false): without it, starting on hover needs two round
 * trips and a quick click becomes slower than no prefetch at all.
 */
export function IntentLink({
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
  onTouchStart,
  ...props
}: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [intent, setIntent] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const cancel = () => {
    clearTimeout(timer.current);
    setIntent(false);
  };
  const dwell = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setIntent(true), DWELL_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Link
      {...props}
      prefetch={intent ? true : null}
      onMouseEnter={(e) => {
        onMouseEnter?.(e);
        dwell();
      }}
      onMouseLeave={(e) => {
        onMouseLeave?.(e);
        cancel();
      }}
      onFocus={(e) => {
        onFocus?.(e);
        dwell();
      }}
      onBlur={(e) => {
        onBlur?.(e);
        cancel();
      }}
      onTouchStart={(e) => {
        onTouchStart?.(e);
        setIntent(true);
      }}
    />
  );
}
