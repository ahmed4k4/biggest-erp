import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";
import { cn } from "../lib/cn";

/**
 * Button — the primary action primitive.
 *
 * Design notes
 *  - Square corners by default (store brutalist). Admin sets
 *    `data-surface="admin"` on <html> and gets the softer --radius-ui-md.
 *  - 44px minimum height at every size → WCAG 2.5.8 target size.
 *  - Contrast: the `flame` variant uses ink-on-flame (not white) because
 *    white on #FF4A1C is only 3.1:1; ink is 7.4:1.
 *  - Loading keeps the label in the DOM (width doesn't jump) and sets
 *    aria-busy, so screen readers announce it correctly.
 */
const button = cva(
  [
    "relative inline-flex items-center justify-center gap-2 whitespace-nowrap",
    "font-sans font-medium select-none",
    "transition-[background-color,color,border-color,transform] duration-2 ease-out-quint",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
    "disabled:pointer-events-none disabled:opacity-45",
    "active:translate-y-px",
    "[&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        solid: "bg-fg text-bg hover:bg-fg/88",
        accent: "bg-accent text-ink-950 hover:bg-accent/88",
        signal: "bg-signal text-on-signal hover:bg-signal/85",
        outline: "border border-border-strong text-fg bg-transparent hover:bg-fg hover:text-bg",
        ghost: "bg-transparent text-fg hover:bg-fg/8",
        quiet: "bg-surface-muted text-fg hover:bg-surface-muted/70",
        link: "bg-transparent text-fg underline decoration-1 underline-offset-4 hover:decoration-2 px-0",
        // #F04438 is a fill colour: white on it is only 3.76:1. The deeper
        // --danger-ink (same hue) gives white 4.8:1, so danger buttons stay AA.
        danger: "bg-danger-ink text-white hover:bg-danger-ink/88",
      },
      size: {
        sm: "h-11 px-4 text-small",
        md: "h-12 px-6 text-body",
        lg: "h-14 px-8 text-body-lg",
        icon: "h-11 w-11 p-0",
      },
      block: {
        true: "w-full",
        false: "",
      },
    },
    defaultVariants: { variant: "solid", size: "md", block: false },
  },
);

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof button> & {
    /** Render as the child element (e.g. <a>) while keeping button styling. */
    asChild?: boolean;
    /** Shows a spinner and blocks interaction. */
    loading?: boolean;
  };

/**
 * Button — the primary action primitive.
 *
 * Design notes
 *  - Square corners by default (store brutalist). Admin sets
 *    `data-surface="admin"` on <html> and gets the softer --radius-ui-md.
 *  - 44px minimum height at every size → WCAG 2.5.8 target size.
 *  - Contrast: the `accent` variant uses ink-on-flame (not white) because
 *    white on #FF4A1C is only 3.1:1; ink is 7.4:1.
 *  - Loading keeps the label in the DOM (width doesn't jump) and sets
 *    aria-busy, so screen readers announce it correctly.
 *  - `asChild` renders the *child element* with button styling. Radix Slot
 *    requires exactly one child, so compose icons INSIDE the child
 *    (<Button asChild><Link>Label <ArrowRight/></Link></Button>).
 */
export function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  loading = false,
  children,
  disabled,
  type,
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  if (asChild) {
    return (
      <Slot
        className={cn(button({ variant, size, block }), loading && "cursor-progress", className)}
        aria-busy={loading || undefined}
        aria-disabled={isDisabled ? true : undefined}
        {...props}
      >
        {children}
      </Slot>
    );
  }

  return (
    <button
      className={cn(button({ variant, size, block }), loading && "cursor-progress", className)}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      type={type ?? "button"}
      {...props}
    >
      {loading ? (
        <span
          aria-hidden="true"
          className="size-4 animate-spin-slow rounded-full border-2 border-current border-t-transparent"
        />
      ) : null}
      {children}
    </button>
  );
}

export { button as buttonVariants };
