"use client";

import * as SwitchPrimitive from "@radix-ui/react-switch";
import { useId } from "react";
import { cn } from "../lib/cn";

export type SwitchProps = {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  name?: string;
  className?: string;
};

/**
 * Switch — for an immediate on/off effect (theme, "sync now").
 * For a choice that needs a Save button, use Checkbox instead.
 * The track is 44×24 and the whole row is the label → 44px target height.
 */
export function Switch({
  checked,
  defaultChecked,
  onCheckedChange,
  label,
  description,
  disabled,
  name,
  className,
}: SwitchProps) {
  const id = useId();

  return (
    <div className={cn("flex min-h-11 items-center justify-between gap-4", className)}>
      <label htmlFor={id} className="cursor-pointer select-none">
        <span className="block text-small leading-6 text-fg">{label}</span>
        {description ? (
          <span className="mt-0.5 block text-caption text-muted">{description}</span>
        ) : null}
      </label>
      <SwitchPrimitive.Root
        id={id}
        checked={checked}
        defaultChecked={defaultChecked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        name={name}
        className={cn(
          "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5",
          // 44px hit area around the 44×24 track.
          "before:absolute before:-inset-2.5 before:content-['']",
          "border border-border-strong bg-surface-muted transition-colors duration-2 ease-out-quint",
          "data-[state=checked]:bg-fg",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          "disabled:cursor-not-allowed disabled:opacity-45",
        )}
      >
        <SwitchPrimitive.Thumb
          className={cn(
            "pointer-events-none block size-5 rounded-full bg-fg shadow-none",
            "transition-transform duration-2 ease-out-quint",
            "data-[state=checked]:translate-x-[16px] rtl:data-[state=checked]:-translate-x-[16px]",
            "data-[state=checked]:bg-bg",
          )}
        />
      </SwitchPrimitive.Root>
    </div>
  );
}
