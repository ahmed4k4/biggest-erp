import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";
import { cn } from "../lib/cn";

/**
 * Badge — a status pill. Text-only by design: a colour alone never carries
 * meaning (WCAG 1.4.1), so `tone` only tints the chrome while the word does
 * the work.
 *
 * Contrast note: status text uses the *-ink tints (dark on paper), never the
 * raw fill hues, which fail AA as text.
 */
const badge = cva(
  [
    "inline-flex items-center gap-1.5 whitespace-nowrap font-medium",
    "rounded-(--radius-ui-sm) border px-2 py-0.5 text-caption",
    "[&_svg]:size-3",
  ],
  {
    variants: {
      tone: {
        neutral: "border-border bg-surface-muted text-fg",
        outline: "border-border-strong bg-transparent text-fg",
        accent: "border-transparent bg-accent text-ink-950",
        signal: "border-transparent bg-signal text-on-signal",
        success: "border-transparent bg-success/12 text-success-ink",
        warning: "border-transparent bg-warning/16 text-warning-ink",
        danger: "border-transparent bg-danger/12 text-danger-ink",
        info: "border-transparent bg-info/12 text-info-ink",
      },
      size: {
        sm: "h-5 px-1.5 text-[11px]",
        md: "h-6 px-2",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

export type BadgeProps = HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badge>;

export function Badge({ className, tone, size, ...props }: BadgeProps) {
  return <span className={cn(badge({ tone, size }), className)} {...props} />;
}

export { badge as badgeVariants };
