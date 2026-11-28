"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { X } from "../icons";
import { IconButton } from "./IconButton";

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /** Hide the visible title (kept for screen readers). Use sparingly. */
  hideTitle?: boolean;
  closeLabel?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
};

const SIZE = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-3xl",
} as const;

/**
 * Dialog — modal. Radix provides the focus trap, Escape handling, scroll lock
 * and inert background; we must only supply a title (enforced by the type) so
 * the dialog is never nameless.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  hideTitle = false,
  closeLabel = "Close",
  size = "md",
  className,
}: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            "fixed inset-0 z-50 bg-ink-950/70 backdrop-blur-[2px]",
            "data-[state=open]:animate-[fade-in_.18s_var(--ease-out)]",
          )}
        />
        <DialogPrimitive.Content
          className={cn(
            "fixed start-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2",
            "rtl:translate-x-1/2",
            "border border-border bg-surface text-fg",
            "rounded-(--radius-ui) p-6",
            "max-h-[calc(100dvh-3rem)] overflow-y-auto",
            "shadow-[0_32px_80px_-32px_rgba(0,0,0,0.5)]",
            "data-[state=open]:animate-[pop_.2s_var(--ease-out)]",
            SIZE[size],
            className,
          )}
        >
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              {hideTitle ? (
                <DialogPrimitive.Title asChild>
                  <VisuallyHidden>{title}</VisuallyHidden>
                </DialogPrimitive.Title>
              ) : (
                <DialogPrimitive.Title className="text-h3 font-semibold text-fg">
                  {title}
                </DialogPrimitive.Title>
              )}
              {description ? (
                <DialogPrimitive.Description className="mt-1.5 text-small text-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            <DialogPrimitive.Close asChild>
              <IconButton label={closeLabel} variant="ghost" className="-me-2 -mt-2">
                <X className="size-4" />
              </IconButton>
            </DialogPrimitive.Close>
          </div>

          {children}

          {footer ? <div className="mt-6 flex justify-end gap-2">{footer}</div> : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export const DialogClose = DialogPrimitive.Close;
