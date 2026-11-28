"use client";

import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { cn } from "../lib/cn";

export type RadioOption = {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
};

export type RadioGroupProps = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  options: readonly RadioOption[];
  label?: string;
  hint?: string;
  orientation?: "vertical" | "horizontal";
  name?: string;
  className?: string;
};

/**
 * RadioGroup — roving tabindex + arrow-key navigation come from Radix.
 * The group is a real <fieldset> with a <legend>, so the label is announced
 * once per group instead of once per option.
 */
export function RadioGroup({
  value,
  defaultValue,
  onValueChange,
  options,
  label,
  hint,
  orientation = "vertical",
  name,
  className,
}: RadioGroupProps) {
  return (
    <fieldset className={cn("flex flex-col gap-2 border-0 p-0", className)}>
      {label ? <legend className="mb-1 text-small font-medium text-fg">{label}</legend> : null}
      <RadioGroupPrimitive.Root
        value={value}
        defaultValue={defaultValue}
        onValueChange={onValueChange}
        orientation={orientation}
        name={name}
        className={cn("flex gap-3", orientation === "vertical" ? "flex-col" : "flex-row flex-wrap")}
      >
        {options.map((opt) => {
          const id = `${name ?? "radio"}-${opt.value}`;
          return (
            <div key={opt.value} className="flex items-start gap-3">
              <RadioGroupPrimitive.Item
                id={id}
                value={opt.value}
                disabled={opt.disabled}
                className={cn(
                  "relative mt-0.5 grid size-5 shrink-0 place-items-center rounded-full",
                  // 44px hit area around a 20px visual control.
                  "before:absolute before:-inset-3 before:content-['']",
                  "border border-border-strong bg-surface transition-colors duration-1",
                  "hover:border-fg",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  "data-[state=checked]:border-fg",
                  "disabled:cursor-not-allowed disabled:opacity-45",
                )}
              >
                <RadioGroupPrimitive.Indicator className="block size-2.5 rounded-full bg-fg" />
              </RadioGroupPrimitive.Item>
              <label htmlFor={id} className="cursor-pointer select-none py-1.5">
                <span className="block text-small leading-6 text-fg">{opt.label}</span>
                {opt.description ? (
                  <span className="mt-0.5 block text-caption text-muted">{opt.description}</span>
                ) : null}
              </label>
            </div>
          );
        })}
      </RadioGroupPrimitive.Root>
      {hint ? <p className="text-caption text-muted">{hint}</p> : null}
    </fieldset>
  );
}
