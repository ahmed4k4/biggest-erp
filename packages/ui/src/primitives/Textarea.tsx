"use client";

import { useId, type TextareaHTMLAttributes } from "react";
import { cn } from "../lib/cn";
import { Alert } from "../icons";

export type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string;
  hint?: string;
  error?: string;
};

export function Textarea({ label, hint, error, className, id, rows = 4, ...props }: TextareaProps) {
  const autoId = useId();
  const areaId = id ?? autoId;
  const describedBy = error ? `${areaId}-error` : hint ? `${areaId}-hint` : undefined;

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label ? (
        <label htmlFor={areaId} className="text-small font-medium text-fg">
          {label}
        </label>
      ) : null}
      <textarea
        id={areaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={cn(
          "w-full resize-y bg-surface px-3 py-2.5 text-body text-fg",
          "rounded-(--radius-ui-sm) border border-border",
          "placeholder:text-faint",
          "transition-colors duration-1 ease-out-quint",
          "focus-visible:border-border-strong focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          error && "border-danger-ink focus-visible:ring-danger-ink",
          "disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
      {error ? (
        <p
          id={`${areaId}-error`}
          className="flex items-center gap-1.5 text-caption text-danger-ink"
        >
          <Alert className="size-3.5" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${areaId}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
