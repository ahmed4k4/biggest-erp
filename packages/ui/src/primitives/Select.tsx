"use client";

import * as SelectPrimitive from "@radix-ui/react-select";
import { useId } from "react";
import { cn } from "../lib/cn";
import { Check, ChevronDown } from "../icons";

export type SelectOption = { value: string; label: string; disabled?: boolean };

export type SelectProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: readonly SelectOption[];
  placeholder?: string;
  label?: string;
  hint?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
  /** Accessible name when no visible label is rendered. */
  ariaLabel?: string;
};

/**
 * Select — Radix-backed listbox.
 *
 * Radix handles the hard parts (typeahead, Home/End, arrow keys, Escape,
 * portalled positioning, `dir` inheritance for RTL). We only own the skin.
 * The trigger is 48px tall and the content is portalled so it never clips
 * inside a scrolled table or drawer.
 */
export function Select({
  value,
  defaultValue,
  onValueChange,
  options,
  placeholder = "—",
  label,
  hint,
  disabled,
  name,
  className,
  ariaLabel,
}: SelectProps) {
  const id = useId();

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label ? (
        <label htmlFor={id} className="text-small font-medium text-fg">
          {label}
        </label>
      ) : null}
      <SelectPrimitive.Root
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        disabled={disabled}
        name={name}
      >
        <SelectPrimitive.Trigger
          id={id}
          aria-label={label ? undefined : ariaLabel}
          className={cn(
            "group flex h-12 w-full items-center justify-between gap-2 bg-surface px-3 text-start",
            "rounded-(--radius-ui-sm) border border-border text-body text-fg",
            "transition-colors duration-1 ease-out-quint hover:border-border-strong",
            "focus-visible:border-border-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
            "data-[placeholder]:text-faint",
            "disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
        >
          <SelectPrimitive.Value placeholder={placeholder} />
          <SelectPrimitive.Icon asChild>
            <ChevronDown className="size-4 text-muted transition-transform duration-2 group-data-[state=open]:rotate-180" />
          </SelectPrimitive.Icon>
        </SelectPrimitive.Trigger>

        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            position="popper"
            sideOffset={6}
            className={cn(
              "z-50 max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden",
              "rounded-(--radius-ui) border border-border bg-surface text-fg",
              "shadow-[0_16px_48px_-16px_rgba(0,0,0,0.35)]",
              "data-[state=open]:animate-[fade-in_.15s_var(--ease-out)]",
            )}
          >
            <SelectPrimitive.Viewport className="p-1">
              {options.map((opt) => (
                <SelectPrimitive.Item
                  key={opt.value}
                  value={opt.value}
                  disabled={opt.disabled}
                  className={cn(
                    "relative flex h-10 cursor-pointer select-none items-center rounded-(--radius-ui-sm) ps-8 pe-3 text-small outline-none",
                    "data-[highlighted]:bg-fg data-[highlighted]:text-bg",
                    "data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
                  )}
                >
                  <SelectPrimitive.ItemIndicator className="absolute start-2.5 inline-flex">
                    <Check className="size-4" />
                  </SelectPrimitive.ItemIndicator>
                  <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.Viewport>
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      </SelectPrimitive.Root>
      {hint ? <p className="text-caption text-muted">{hint}</p> : null}
    </div>
  );
}
