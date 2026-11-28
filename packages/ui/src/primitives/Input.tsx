import type { InputHTMLAttributes, ReactNode } from "react";
import { useId } from "react";
import { cn } from "../lib/cn";
import { Alert } from "../icons";

type FieldChrome = {
  /** Visible label. Never rely on the placeholder as a label. */
  label?: string;
  /** Helper text, always visible, linked with aria-describedby. */
  hint?: string;
  /** Error message; replaces the hint and sets aria-invalid. */
  error?: string;
  /**
   * Marks the field optional. Pass the localised word from the dictionary
   * (`t.common.optional`) rather than a boolean, so Arabic gets "(اختياري)"
   * instead of a hardcoded English string.
   */
  optionalLabel?: string;
  /** Leading slot (usually an icon). */
  startAdornment?: ReactNode;
  /** Trailing slot (unit, clear button…). */
  endAdornment?: ReactNode;
};

export type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> &
  FieldChrome & {
    /** Numeric inputs render with tabular figures + LTR isolation. */
    numeric?: boolean;
    /**
     * Render for a surface that is ALWAYS ink (the store footer), independent of
     * the page theme. Without it the field inherited `--fg`, which is near-black
     * in the light theme — near-black text on the footer's near-black field.
     */
    onInverse?: boolean;
  };

export function Input({
  label,
  hint,
  error,
  optionalLabel,
  startAdornment,
  endAdornment,
  numeric,
  onInverse = false,
  className,
  id,
  dir,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;

  return (
    <div className="flex w-full flex-col gap-1.5">
      {label ? (
        <label htmlFor={inputId} className="text-small font-medium text-fg">
          {label}
          {optionalLabel ? (
            <span className="ms-2 text-caption font-normal text-muted">({optionalLabel})</span>
          ) : null}
        </label>
      ) : null}

      <div
        className={cn(
          "group flex h-12 w-full items-center gap-2 px-3",
          onInverse
            ? [
                "bg-ink-900 text-paper",
                "rounded-(--radius-ui-sm) border border-line",
                "focus-within:border-paper focus-within:ring-1 focus-within:ring-paper",
              ]
            : [
                "bg-surface text-fg",
                "rounded-(--radius-ui-sm) border border-border",
                "focus-within:border-border-strong focus-within:ring-1 focus-within:ring-ring",
              ],
          "transition-colors duration-1 ease-out-quint",
          error && "border-danger-ink focus-within:ring-danger-ink",
          className,
        )}
      >
        {startAdornment ? (
          <span className="shrink-0 text-muted" aria-hidden="true">
            {startAdornment}
          </span>
        ) : null}
        <input
          id={inputId}
          dir={dir}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            "h-full w-full min-w-0 bg-transparent text-body outline-none",
            onInverse ? "text-paper placeholder:text-paper/45" : "text-fg placeholder:text-faint",
            "disabled:cursor-not-allowed disabled:opacity-50",
            numeric && "tnum",
          )}
          {...props}
        />
        {endAdornment ? <span className="shrink-0 text-muted">{endAdornment}</span> : null}
      </div>

      {error ? (
        <p
          id={`${inputId}-error`}
          className="flex items-center gap-1.5 text-caption text-danger-ink"
        >
          <Alert className="size-3.5" />
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
