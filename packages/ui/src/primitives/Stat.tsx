import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { TrendDown, TrendUp } from "../icons";

export type StatProps = {
  label: string;
  /** The headline figure. A node so a <Money> element can be passed in. */
  value: ReactNode;
  /** Percentage change vs. the previous period, e.g. 0.128 for +12.8%. */
  delta?: number;
  /** Rendered next to the delta ("vs. previous period"). */
  deltaLabel?: string;
  /** For metrics where down is good (stock-outs, returns). */
  invertDelta?: boolean;
  icon?: ReactNode;
  /** Slot for a sparkline or mini chart. */
  chart?: ReactNode;
  /** Shown while data is loading. */
  loading?: boolean;
  className?: string;
};

/**
 * Stat / KPI card.
 *
 * Rules applied:
 *  - The value is the loudest thing (display-ish scale, tabular figures).
 *  - Delta colour is never the only signal: an arrow + sign carries it too.
 *  - The card is a <div> with a real heading, not a clickable div, so it does
 *    not pretend to be interactive when it isn't.
 */
export function Stat({
  label,
  value,
  delta,
  deltaLabel,
  invertDelta = false,
  icon,
  chart,
  loading = false,
  className,
}: StatProps) {
  const positive = delta !== undefined ? delta >= 0 : undefined;
  const good = positive === undefined ? undefined : invertDelta ? !positive : positive;

  return (
    <div
      className={cn(
        "flex flex-col justify-between gap-4 border border-border bg-surface p-4",
        "rounded-(--radius-ui)",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-caption font-medium tracking-label text-muted">{label}</h3>
        {icon ? (
          <span className="text-muted" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div
          className="h-9 w-28 animate-shimmer rounded-(--radius-ui-sm) bg-skeleton"
          aria-hidden="true"
        />
      ) : (
        <p className="tnum text-[clamp(1.75rem,3vw,2.5rem)] font-semibold leading-none tracking-tight text-fg">
          {value}
        </p>
      )}

      <div className="flex items-end justify-between gap-3">
        {delta !== undefined && !loading ? (
          <p className="flex flex-wrap items-center gap-1.5 text-caption">
            <span
              className={cn(
                "inline-flex items-center gap-1 font-medium",
                good ? "text-success-ink" : "text-danger-ink",
              )}
            >
              {positive ? <TrendUp className="size-3.5" /> : <TrendDown className="size-3.5" />}
              {/* dir="ltr" isolates the sign and the percent so RTL copy cannot
                  reorder "+27.0%" into "27.0%+". */}
              <span dir="ltr" className="tnum">
                {positive ? "+" : "\u2212"}
                {Math.abs(delta * 100).toFixed(1)}%
              </span>
            </span>
            {deltaLabel ? <span className="text-muted">{deltaLabel}</span> : null}
          </p>
        ) : (
          <span />
        )}
        {chart ? <div className="shrink-0">{chart}</div> : null}
      </div>
    </div>
  );
}
