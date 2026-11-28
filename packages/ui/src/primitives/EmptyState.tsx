import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type EmptyStateProps = {
  /** Short, human heading — never "No data". */
  title: string;
  description?: string;
  /** Icon or illustration (decorative, aria-hidden). */
  icon?: ReactNode;
  /** Primary recovery action. */
  action?: ReactNode;
  /** Secondary action / link. */
  secondaryAction?: ReactNode;
  className?: string;
  /** `inline` for inside cards, `page` for a full route. */
  size?: "inline" | "page";
};

/**
 * EmptyState — the screen a user sees before there is data.
 * It always answers three questions: what happened, why, and what to do now.
 * The dashed frame is a deliberate "slot" metaphor, not decoration.
 */
export function EmptyState({
  title,
  description,
  icon,
  action,
  secondaryAction,
  className,
  size = "inline",
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 border border-dashed border-border bg-surface-muted/30 text-center",
        "rounded-(--radius-ui)",
        size === "page" ? "min-h-80 px-6 py-16" : "px-6 py-12",
        className,
      )}
    >
      {icon ? (
        <span
          className="mb-1 grid size-12 place-items-center rounded-full border border-border text-muted"
          aria-hidden="true"
        >
          {icon}
        </span>
      ) : null}
      <h3 className="text-h3 font-semibold text-fg">{title}</h3>
      {description ? <p className="max-w-md text-small text-muted">{description}</p> : null}
      {action || secondaryAction ? (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
          {action}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
}
