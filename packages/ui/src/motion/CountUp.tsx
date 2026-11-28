"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";
import { useInView, useReducedMotion } from "./useMotion";

export type CountUpProps = {
  value: number;
  /** Locale formatter, e.g. (n) => formatCurrency(n, "ar"). */
  format?: (value: number) => string;
  duration?: number;
  className?: string;
  /** Prefix/suffix outside the animated digits (e.g. "+", "%"). */
  prefix?: string;
  /** Units appended after the number in both the visual and spoken forms. */
  suffix?: string;
};

/**
 * <CountUp> — animates a number once it scrolls into view.
 *
 * The final value is always in the accessible tree: the animated <span> is
 * aria-hidden and a visually hidden sibling carries the settled number, so
 * screen readers never hear a stream of intermediate values.
 * Under reduced motion the number renders final on the first paint.
 */
export function CountUp({
  value,
  format = (n) => String(Math.round(n)),
  duration = 900,
  className,
  prefix,
  suffix,
}: CountUpProps) {
  const reduced = useReducedMotion();
  const { ref, inView } = useInView<HTMLSpanElement>({ threshold: 0.4 });
  const [display, setDisplay] = useState(reduced ? value : 0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    if (!inView) return;

    let frame = 0;
    startRef.current = null;

    const tick = (now: number) => {
      if (startRef.current === null) startRef.current = now;
      const elapsed = now - startRef.current;
      const progress = Math.min(1, elapsed / duration);
      // easeOutQuint — same curve as the motion tokens
      const eased = 1 - Math.pow(1 - progress, 5);
      setDisplay(value * eased);
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [inView, value, duration, reduced]);

  return (
    <span ref={ref} className={cn("tnum", className)}>
      <span aria-hidden="true">
        {prefix}
        {format(display)}
        {suffix}
      </span>
      {/* Only emit a spoken value when the number is NOT already followed by a
          visible caption. Passing `ariaLabel` that repeats the caption produced
          "5 فرعاً: 5 فرعاً" in the reading order — the number was announced
          twice. The parent supplies the caption, so silence is correct here. */}
      <span className="sr-only">
        {prefix}
        {format(value)}
        {suffix}
      </span>
    </span>
  );
}
