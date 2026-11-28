import { cn } from "../lib/cn";

export type ProgressProps = {
  /** 0–100. Omit for indeterminate. */
  value?: number;
  max?: number;
  label: string;
  /** Show the percentage as a number next to the bar. */
  showValue?: boolean;
  size?: "sm" | "md";
  tone?: "fg" | "accent" | "success" | "danger";
  className?: string;
};

const TONE = {
  fg: "bg-fg",
  accent: "bg-accent",
  success: "bg-success",
  danger: "bg-danger",
} as const;

/**
 * Progress — determinate bar with a proper `role="progressbar"` and
 * `aria-valuenow`. The track has a visible border so it reads on paper *and*
 * on ink without a colour change.
 */
export function Progress({
  value,
  max = 100,
  label,
  showValue = false,
  size = "md",
  tone = "fg",
  className,
}: ProgressProps) {
  const indeterminate = value === undefined;
  const clamped = indeterminate ? 0 : Math.min(Math.max(value, 0), max);
  const pct = Math.round((clamped / max) * 100);

  return (
    <div className={cn("w-full", className)}>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-caption text-muted">{label}</span>
        {showValue && !indeterminate ? (
          <span className="tnum text-caption font-medium text-fg">{pct}%</span>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={indeterminate ? undefined : clamped}
        className={cn(
          "relative w-full overflow-hidden rounded-full border border-border bg-surface-muted",
          size === "sm" ? "h-1.5" : "h-2.5",
        )}
      >
        {indeterminate ? (
          <span
            className={cn(
              "absolute inset-y-0 w-1/3 animate-[marquee-in_1.4s_ease-in-out_infinite] bg-fg/40",
            )}
          />
        ) : (
          <span
            className={cn(
              "block h-full rounded-full transition-[width] duration-3 ease-out-quint",
              TONE[tone],
            )}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}
