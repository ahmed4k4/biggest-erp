"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { X } from "../icons";
import { IconButton } from "./IconButton";

export type DrawerSide = "start" | "end" | "bottom";

export type DrawerProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** `start` = inline-start (right in Arabic, left in English). */
  side?: DrawerSide;
  closeLabel?: string;
  className?: string;
};

const SIDE = {
  start:
    "inset-y-0 start-0 h-full w-[min(24rem,88vw)] border-e data-[state=open]:animate-[slide-in-start_.25s_var(--ease-out)]",
  end: "inset-y-0 end-0 h-full w-[min(24rem,88vw)] border-s data-[state=open]:animate-[slide-in-end_.25s_var(--ease-out)]",
  bottom:
    "inset-x-0 bottom-0 max-h-[85dvh] w-full border-t data-[state=open]:animate-[slide-up_.25s_var(--ease-out)]",
} as const;

/**
 * Drawer — modal panel anchored to an inline edge.
 * Used for the admin mobile sidebar and for cart / filters on the store.
 * Because it uses logical `start`/`end`, it slides from the right in Arabic
 * and from the left in English with no per-locale code.
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  side = "start",
  closeLabel = "Close",
  className,
}: DrawerProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink-950/70 data-[state=open]:animate-[fade-in_.18s_var(--ease-out)]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed z-50 flex flex-col overflow-y-auto border-border bg-surface text-fg",
            "shadow-[0_32px_80px_-32px_rgba(0,0,0,0.5)]",
            SIDE[side],
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-border p-4">
            <div>
              <DialogPrimitive.Title className="text-h3 font-semibold text-fg">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-caption text-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label={closeLabel} variant="ghost">
                <X className="size-4" />
              </IconButton>
            </DialogPrimitive.Close>
          </div>

          <div className="flex-1 p-4">{children}</div>

          {footer ? <div className="border-t border-border p-4">{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/**
 * Sheet — the bottom-anchored variant of Drawer (mobile filters, quick actions,
 * command results). Same dialog semantics, different geometry and a grab handle.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  closeLabel = "Close",
  className,
}: Omit<DrawerProps, "side">) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink-950/70 data-[state=open]:animate-[fade-in_.18s_var(--ease-out)]" />
        <DialogPrimitive.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 flex max-h-[88dvh] flex-col",
            "border-t border-border bg-surface text-fg",
            "rounded-t-[var(--radius-ui-md)]",
            "shadow-[0_-24px_60px_-24px_rgba(0,0,0,0.45)]",
            "data-[state=open]:animate-[slide-up_.25s_var(--ease-out)]",
            className,
          )}
        >
          <div
            className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-border"
            aria-hidden="true"
          />
          <div className="flex items-start justify-between gap-4 px-4 pb-3 pt-3">
            <div>
              <DialogPrimitive.Title className="text-h3 font-semibold text-fg">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-caption text-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : (
                <VisuallyHidden>
                  <DialogPrimitive.Description>{title}</DialogPrimitive.Description>
                </VisuallyHidden>
              )}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label={closeLabel} variant="ghost">
                <X className="size-4" />
              </IconButton>
            </DialogPrimitive.Close>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-4">{children}</div>
          {footer ? <div className="border-t border-border p-4">{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
