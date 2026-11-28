"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { useReducedMotion } from "./useMotion";

export type PageTransitionProps = {
  children: ReactNode;
  className?: string;
  /** Re-run the entrance when this key changes (usually a pathname). */
  routeKey?: string;
};

/**
 * <PageTransition> — the calm, decisive page entrance: 450ms, 12px rise,
 * opacity. No exit animation (remounting on route change would need a router
 * hook and costs a frame); entrance is enough to make navigation feel intentional.
 */
export function PageTransition({ children, className, routeKey }: PageTransitionProps) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<"enter" | "idle">("enter");
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
    }
    setPhase("enter");
    const timer = window.setTimeout(() => setPhase("idle"), reduced ? 0 : 450);
    return () => window.clearTimeout(timer);
  }, [routeKey, reduced]);

  return (
    <div
      data-phase={reduced ? "idle" : phase}
      className={cn(
        "transition-[opacity,transform] duration-[450ms] ease-out-quint",
        "motion-reduce:transition-none",
        phase === "enter" && !reduced ? "translate-y-3 opacity-0" : "translate-y-0 opacity-100",
        className,
      )}
    >
      {children}
    </div>
  );
}
