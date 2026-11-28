"use client";

import { useEffect, useState, type ReactNode } from "react";
import { cn } from "../lib/cn";

export type MarqueeProps = {
  children: ReactNode;
  /** Seconds for one full loop. */
  speed?: number;
  direction?: "start" | "end";
  /** Pause when the pointer is over the strip. */
  pauseOnHover?: boolean;
  className?: string;
  /** Announced label for the whole strip (it is often important copy). */
  label?: string;
  /**
   * Hold the animation until after the page has loaded. Use this when the
   * marquee is above the fold: a running transform animation keeps Chrome from
   * finalising the largest-contentful-paint entry, which showed up as a ~3s LCP
   * on a page whose first paint was 114ms.
   */
  deferAnimation?: boolean;
};

/**
 * <Marquee> — infinite ticker (announcement bar, lookbook ribbon).
 *
 * The content is duplicated once and translated by exactly -50%, so the loop is
 * seamless with no measurement. The clone is `aria-hidden`, so a screen reader
 * reads the announcement once, not twice.
 *
 * Motion policy:
 *  - CSS-only animation, so it composites off the main thread.
 *  - Switched off entirely under `prefers-reduced-motion`, leaving a static,
 *    horizontally scrollable strip.
 *  - `deferAnimation` keeps the strip still until `load`, which is what lets the
 *    first meaningful line count as painted immediately.
 */
export function Marquee({
  children,
  speed = 32,
  direction = "start",
  pauseOnHover = true,
  className,
  label,
  deferAnimation = false,
}: MarqueeProps) {
  const [ready, setReady] = useState(!deferAnimation);

  useEffect(() => {
    if (!deferAnimation) return;
    // `load` fires after all sub-resources; if the page is already complete
    // (bfcache restore, fast static export) start on the next frame instead.
    const start = () => setReady(true);
    if (document.readyState === "complete") {
      const frame = requestAnimationFrame(start);
      return () => cancelAnimationFrame(frame);
    }
    window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, [deferAnimation]);

  return (
    <div
      role="marquee"
      aria-label={label}
      className={cn("group relative flex overflow-hidden", className)}
    >
      <div
        className={cn(
          "flex w-max shrink-0 items-center",
          ready && (direction === "start" ? "animate-marquee" : "animate-marquee-reverse"),
          "motion-reduce:animate-none motion-reduce:overflow-x-auto",
          pauseOnHover && "group-hover:[animation-play-state:paused]",
        )}
        style={ready ? { animationDuration: `${speed}s` } : undefined}
      >
        <div className="flex shrink-0 items-center">{children}</div>
        <div className="flex shrink-0 items-center" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}
