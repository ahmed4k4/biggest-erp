"use client";

import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type TabItem = { value: string; label: string; badge?: ReactNode; disabled?: boolean };

export type TabsProps = {
  items: readonly TabItem[];
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  children?: ReactNode;
  /** Accessible name for the tab list. */
  label: string;
  className?: string;
  variant?: "underline" | "pill";
};

/**
 * Tabs — underline (editorial) or pill (admin filter) styling.
 * Radix gives arrow-key navigation and correct aria-controls/aria-labelledby
 * wiring; the active tab is announced, and the panel is a real tabpanel.
 */
export function Tabs({
  items,
  defaultValue,
  value,
  onValueChange,
  children,
  label,
  className,
  variant = "underline",
}: TabsProps) {
  return (
    <TabsPrimitive.Root
      defaultValue={defaultValue}
      value={value}
      onValueChange={onValueChange}
      className={cn("flex flex-col gap-4", className)}
    >
      <TabsPrimitive.List
        aria-label={label}
        className={cn(
          "no-scrollbar flex items-center gap-1 overflow-x-auto",
          variant === "underline"
            ? "border-b border-border"
            : "rounded-(--radius-ui-sm) bg-surface-muted p-1",
        )}
      >
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.value}
            value={item.value}
            disabled={item.disabled}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 px-3 text-small font-medium transition-colors duration-1 ease-out-quint",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              "disabled:pointer-events-none disabled:opacity-45",
              variant === "underline"
                ? [
                    "-mb-px border-b-2 border-transparent text-muted",
                    "hover:text-fg",
                    "data-[state=active]:border-fg data-[state=active]:text-fg",
                  ]
                : [
                    "rounded-(--radius-ui-sm) text-muted",
                    "hover:text-fg",
                    "data-[state=active]:bg-surface data-[state=active]:text-fg",
                  ],
            )}
          >
            {item.label}
            {item.badge ? (
              <span className="tnum rounded-full bg-fg/10 px-1.5 text-[11px] leading-5 text-fg">
                {item.badge}
              </span>
            ) : null}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {children}
    </TabsPrimitive.Root>
  );
}

export function TabPanel({
  value,
  children,
  className,
}: {
  value: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <TabsPrimitive.Content
      value={value}
      className={cn(
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        className,
      )}
    >
      {children}
    </TabsPrimitive.Content>
  );
}
