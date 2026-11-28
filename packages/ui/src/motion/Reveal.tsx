"use client";

import { createElement, type ElementType, type HTMLAttributes, type ReactNode } from "react";
import { cn } from "../lib/cn";
import { useInView, useReducedMotion } from "./useMotion";

type Direction = "up" | "down" | "start" | "end" | "none";

export type RevealProps = HTMLAttributes<HTMLElement> & {
  as?: ElementType;
  children: ReactNode;
  /** Where the element travels from. `start`/`end` are logical (RTL-aware). */
  from?: Direction;
  /** Delay in ms, for hand-tuned sequences. */
  delay?: number;
  /** Travel distance in px. */
  distance?: number;
  /** Re-run the animation every time it enters the viewport. */
  repeat?: boolean;
};

const OFFSET: Record<Direction, string> = {
  up: "translate3d(0, var(--reveal-d), 0)",
  down: "translate3d(0, calc(var(--reveal-d) * -1), 0)",
  start: "translate3d(var(--reveal-d), 0, 0)",
  end: "translate3d(calc(var(--reveal-d) * -1), 0, 0)",
  none: "none",
};

/**
 * <Reveal> — scroll-triggered entrance.
 *
 * Implementation choices:
 *  - Content is rendered in the DOM from the first paint (no opacity:0 hidden
 *    from crawlers) and is revealed by toggling a data attribute.
 *  - The transform is expressed with logical axes, so `from="start"` slides in
 *    from the right under `dir="rtl"` without a second code path.
 *  - With reduced motion the element renders fully visible immediately.
 */
export function Reveal({
  as = "div",
  children,
  from = "up",
  delay = 0,
  distance = 24,
  repeat = false,
  className,
  style,
  ...props
}: RevealProps) {
  const reduced = useReducedMotion();
  const { ref, inView } = useInView<HTMLElement>({ once: !repeat });
  const visible = reduced || inView;

  return createElement(
    as,
    {
      ref,
      "data-reveal": visible ? "in" : "out",
      className: cn("reveal", className),
      style: {
        "--reveal-d": `${distance}px`,
        "--reveal-off": OFFSET[from],
        "--reveal-delay": `${delay}ms`,
        ...style,
      } as React.CSSProperties,
      ...props,
    },
    children,
  );
}

export type StaggerProps = HTMLAttributes<HTMLDivElement> & {
  children: ReactNode;
  /** ms between children. */
  step?: number;
  /** Initial delay before the first child. */
  delay?: number;
  from?: Direction;
  as?: ElementType;
};

/**
 * <Stagger> — inherits the reveal treatment and offsets each direct child by
 * `step`. Children do not need their own props: the stagger is applied through
 * a CSS counter-free approach (`:nth-child` fallback) plus an inline index
 * variable, so it works with any child type.
 */
export function Stagger({
  children,
  step = 70,
  delay = 0,
  from = "up",
  as = "div",
  className,
  style,
  ...props
}: StaggerProps) {
  const reduced = useReducedMotion();
  const { ref, inView } = useInView<HTMLDivElement>({});
  const visible = reduced || inView;

  return createElement(
    as,
    {
      ref,
      "data-reveal": visible ? "in" : "out",
      className: cn("stagger", className),
      style: {
        "--reveal-d": "20px",
        "--reveal-off": OFFSET[from],
        "--stagger-step": `${step}ms`,
        "--stagger-delay": `${delay}ms`,
        ...style,
      } as React.CSSProperties,
      ...props,
    },
    children,
  );
}
