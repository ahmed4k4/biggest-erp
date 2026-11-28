import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn";

export type SurfaceProps = HTMLAttributes<HTMLDivElement> & {
  /** Elevation is expressed with hairlines and tone, never a soft shadow. */
  tone?: "base" | "muted" | "inverse" | "accent";
  /** Adds a hairline border. Default true. */
  bordered?: boolean;
};

const TONE = {
  base: "bg-surface text-fg",
  muted: "bg-surface-muted text-fg",
  inverse: "bg-inverse-bg text-inverse-fg",
  accent: "bg-accent text-ink-950",
} as const;

/**
 * Surface — the flat panel every Card, Table and Drawer sits on.
 * No box-shadow anywhere in this system: separation comes from tone
 * (paper vs bone vs ink) and 1px hairlines.
 */
export function Surface({ tone = "base", bordered = true, className, ...props }: SurfaceProps) {
  return (
    <div
      className={cn(
        TONE[tone],
        bordered && "border border-border",
        "rounded-(--radius-ui)",
        className,
      )}
      {...props}
    />
  );
}
