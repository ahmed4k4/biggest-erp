import { cn } from "../lib/cn";

export type DividerProps = {
  orientation?: "horizontal" | "vertical";
  /** Optional centred label (becomes a real separator for AT). */
  label?: string;
  className?: string;
};

/**
 * Divider — uses logical borders so it renders identically in RTL.
 * With a label it is announced as a separator with a name; without one it is
 * purely decorative (role="none").
 */
export function Divider({ orientation = "horizontal", label, className }: DividerProps) {
  if (label) {
    return (
      <div
        role="separator"
        aria-label={label}
        className={cn("flex items-center gap-3 text-caption text-muted", className)}
      >
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
        <span>{label}</span>
        <span className="h-px flex-1 bg-border" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      role="none"
      aria-hidden="true"
      className={cn(
        "shrink-0 bg-border",
        orientation === "horizontal" ? "h-px w-full" : "h-full w-px self-stretch",
        className,
      )}
    />
  );
}
