"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { usePointerFine, useReducedMotion } from "./useMotion";

export type ParallaxProps = {
  children: ReactNode;
  /** Total travel in px across the full scroll range of the element. */
  distance?: number;
  /** Positive = moves slower than the page (background), negative = faster. */
  speed?: number;
  className?: string;
};

/**
 * <Parallax> — scroll-linked depth for hero imagery.
 *
 * Uses a single rAF-throttled scroll listener and writes a `translate3d`
 * custom property, so the browser composites on the GPU and never lays out.
 * Disabled on touch (no scroll budget to spare) and under reduced motion,
 * where the element simply sits still.
 */
export function Parallax({ children, distance = 60, speed = 1, className }: ParallaxProps) {
  const enabled = usePointerFine();
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!enabled || reduced) return;
    const el = ref.current;
    if (!el) return;

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const rect = el.getBoundingClientRect();
        const viewport = window.innerHeight || 1;
        // -1 (below fold) .. 0 (centred) .. 1 (above fold)
        const progress = (rect.top + rect.height / 2 - viewport / 2) / viewport;
        const clamped = Math.max(-1, Math.min(1, progress));
        setOffset(clamped * distance * speed);
      });
    };

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [enabled, reduced, distance, speed]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      <div style={{ transform: `translate3d(0, ${offset.toFixed(2)}px, 0)` }}>{children}</div>
    </div>
  );
}
