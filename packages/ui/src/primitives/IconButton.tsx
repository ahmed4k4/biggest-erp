import type { ButtonHTMLAttributes } from "react";
import { cn } from "../lib/cn";

export type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> & {
  /** Required: an icon-only control has no visible text to name it. */
  label: string;
  variant?: "ghost" | "outline" | "solid" | "quiet";
  size?: "sm" | "md";
};

const VARIANT = {
  ghost: "bg-transparent text-fg hover:bg-fg/8",
  outline: "border border-border-strong text-fg hover:bg-fg hover:text-bg",
  solid: "bg-fg text-bg hover:bg-fg/88",
  quiet: "bg-surface-muted text-fg hover:bg-surface-muted/70",
} as const;

/**
 * IconButton — a 44×44 target with an accessible name.
 * `label` is mandatory by type, so it is impossible to ship an unlabelled
 * icon control (the most common a11y failure in admin consoles).
 */
export function IconButton({
  label,
  variant = "ghost",
  size = "md",
  className,
  type,
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type ?? "button"}
      aria-label={label}
      title={label}
      className={cn(
        "inline-grid place-items-center transition-colors duration-1 ease-out-quint",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        "disabled:pointer-events-none disabled:opacity-45",
        size === "md" ? "size-11 rounded-(--radius-ui)" : "size-11 rounded-(--radius-ui-sm)",
        VARIANT[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
