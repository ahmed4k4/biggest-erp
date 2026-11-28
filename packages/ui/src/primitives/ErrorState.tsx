import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Alert } from "../icons";

export type ErrorStateProps = {
  title: string;
  description?: string;
  /** Raw error detail — shown only in dev builds by the caller. */
  detail?: string;
  action?: ReactNode;
  className?: string;
  /** `page` centres it in the viewport, `inline` fits inside a card. */
  size?: "inline" | "page";
};

/**
 * ErrorState — failures are stated plainly, with the next step.
 * role="alert" is used only on the inline heading, not on the whole block, so
 * screen readers don't re-announce static copy on every render.
 */
export function ErrorState({
  title,
  description,
  detail,
  action,
  className,
  size = "inline",
}: ErrorStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 border border-danger-ink/40 bg-danger/5 p-6",
        "rounded-(--radius-ui)",
        size === "page" && "mx-auto max-w-xl",
        className,
      )}
    >
      <span className="flex items-center gap-2 text-danger-ink">
        <Alert className="size-5" />
        <span role="alert" className="text-body font-semibold">
          {title}
        </span>
      </span>
      {description ? <p className="text-small text-muted">{description}</p> : null}
      {detail ? (
        <code className="tnum w-full overflow-x-auto rounded-(--radius-ui-sm) bg-surface-muted p-2 font-mono text-caption text-muted">
          {detail}
        </code>
      ) : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
