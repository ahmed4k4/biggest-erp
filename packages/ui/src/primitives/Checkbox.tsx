"use client";

import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { useId } from "react";
import { cn } from "../lib/cn";
import { Check, Minus } from "../icons";

export type CheckboxProps = {
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean | "indeterminate") => void;
  label: string;
  description?: string;
  disabled?: boolean;
  name?: string;
  value?: string;
  className?: string;
  id?: string;
};

/**
 * Checkbox — 20px box inside a 44px hit area (the label is part of the
 * target, so the whole row is clickable). Indeterminate state is a first-class
 * visual (a dash), not a different component.
 */
export function Checkbox({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  description,
  disabled,
  name,
  value,
  className,
  id,
}: CheckboxProps) {
  const autoId = useId();
  const boxId = id ?? autoId;

  return (
    <div className={cn("flex items-start gap-3", className)}>
      <CheckboxPrimitive.Root
        id={boxId}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        name={name}
        value={value}
        className={cn(
          // The 20px box is the visual; the ::before pseudo-element below
          // extends the *hit area* to 44px without changing the layout, which
          // is what WCAG 2.5.8 measures.
          "relative mt-0.5 grid size-5 shrink-0 place-items-center",
          "before:absolute before:-inset-3 before:content-['']",
          "rounded-(--radius-ui-sm) border border-border-strong bg-surface",
          "transition-colors duration-1 ease-out-quint",
          "hover:border-fg",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          "data-[state=checked]:bg-fg data-[state=checked]:text-bg",
          "data-[state=indeterminate]:bg-fg data-[state=indeterminate]:text-bg",
          "disabled:cursor-not-allowed disabled:opacity-45",
        )}
      >
        <CheckboxPrimitive.Indicator className="grid place-items-center">
          {checked === "indeterminate" ? (
            <Minus className="size-3.5" strokeWidth={3} />
          ) : (
            <Check className="size-3.5" strokeWidth={3} />
          )}
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>

      <label htmlFor={boxId} className="cursor-pointer select-none py-1.5">
        <span className="block text-small leading-6 text-fg">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-caption text-muted">{description}</span>
        ) : null}
      </label>
    </div>
  );
}
