"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn";
import { X } from "../icons";

export type ChipProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  children: ReactNode;
  selected?: boolean;
  /** Renders a small ✕ affordance and an onRemove handler. */
  onRemove?: () => void;
  /** Label for the remove button (localised). */
  removeLabel?: string;
  onClick?: ButtonHTMLAttributes<HTMLButtonElement>["onClick"];
};

/**
 * Chip — a filter token. Selectable chips are real <button aria-pressed>
 * elements so keyboard and screen-reader users get the toggle semantics.
 * A removable chip nests a second button, which is fine because the chip
 * itself is not a button in that case (it is a static token with an action).
 */
export function Chip({
  children,
  selected = false,
  onRemove,
  removeLabel = "Remove",
  className,
  onClick,
  ...props
}: ChipProps) {
  const shell = cn(
    "relative inline-flex h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-small",
    "rounded-(--radius-ui-sm) border transition-colors duration-1 ease-out-quint",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    selected
      ? "border-fg bg-fg text-bg"
      : "border-border bg-transparent text-fg hover:border-fg hover:bg-fg/5",
    className,
  );

  if (onRemove) {
    return (
      <span className={cn(shell, "pe-1.5")}>
        {children}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${removeLabel}: ${typeof children === "string" ? children : ""}`.trim()}
          className="relative grid size-8 place-items-center rounded-(--radius-ui-sm) before:absolute before:-inset-1.5 before:content-[''] hover:bg-current/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        >
          <X className="size-3.5" />
        </button>
      </span>
    );
  }

  return (
    <button type="button" aria-pressed={selected} onClick={onClick} className={shell} {...props}>
      {children}
    </button>
  );
}
