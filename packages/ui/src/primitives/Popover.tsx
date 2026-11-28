"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type PopoverProps = {
  trigger: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
  /** Optional accessible name when the panel has no heading. */
  ariaLabel?: string;
};

/**
 * Popover — non-modal floating panel (filters, quick views, nav flyouts).
 * Radix handles focus return, Escape, outside-click and RTL `align` mapping
 * (`start` means inline-start, so it flips automatically in Arabic).
 */
export function Popover({
  trigger,
  children,
  open,
  onOpenChange,
  align = "start",
  side = "bottom",
  className,
  ariaLabel,
}: PopoverProps) {
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <PopoverPrimitive.Trigger asChild>{trigger}</PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          aria-label={ariaLabel}
          align={align}
          side={side}
          sideOffset={8}
          className={cn(
            "z-50 w-72 border border-border bg-surface p-4 text-fg",
            "rounded-(--radius-ui)",
            "shadow-[0_20px_60px_-24px_rgba(0,0,0,0.4)]",
            "origin-[var(--radix-popover-content-transform-origin)]",
            "data-[state=open]:animate-[pop_.18s_var(--ease-out)]",
            className,
          )}
        >
          {children}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
