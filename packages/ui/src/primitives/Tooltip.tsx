"use client";

import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type TooltipProps = {
  children: ReactNode;
  content: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  /** Keep the tooltip open on hover so users can select the text. */
  delayDuration?: number;
  className?: string;
};

/**
 * Tooltip — a hint, never the only source of essential information
 * (touch users and keyboard-only users may miss it). Radix wires
 * aria-describedby automatically.
 *
 * A single <TooltipProvider> should wrap the app shell.
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipPrimitive.Provider delayDuration={250} skipDelayDuration={300}>
      {children}
    </TooltipPrimitive.Provider>
  );
}

export function Tooltip({
  children,
  content,
  side = "top",
  delayDuration,
  className,
}: TooltipProps) {
  return (
    <TooltipPrimitive.Root delayDuration={delayDuration}>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          className={cn(
            "z-50 max-w-64 border border-inverse-bg bg-inverse-bg px-2.5 py-1.5",
            "text-caption font-medium text-inverse-fg",
            "rounded-(--radius-ui-sm)",
            "data-[state=delayed-open]:animate-[fade-in_.12s_var(--ease-out)]",
            className,
          )}
        >
          {content}
          <TooltipPrimitive.Arrow className="fill-inverse-bg" width={10} height={5} />
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
