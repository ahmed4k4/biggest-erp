import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "../lib/cn";

export type CardProps = Omit<HTMLAttributes<HTMLDivElement>, "as"> & {
  /** Semantic element for the card shell (keeps document outline honest). */
  as?: "div" | "article" | "section";
};

/**
 * Card — flat panel with a hairline. `as` is intentionally limited to
 * non-interactive containers: a card that navigates should wrap a real link,
 * not become a clickable div (which breaks keyboard and screen-reader use).
 */
export function Card({ as: Comp = "div", className, ...props }: CardProps) {
  return (
    <Comp
      className={cn(
        "group/card relative flex flex-col bg-surface",
        "rounded-(--radius-ui) border border-border",
        "transition-colors duration-2 ease-out-quint",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("flex items-start justify-between gap-4 p-4 pb-0", className)} {...props} />
  );
}

export function CardTitle({
  className,
  as: Comp = "h3",
  ...props
}: HTMLAttributes<HTMLHeadingElement> & { as?: "h2" | "h3" | "h4" }) {
  return <Comp className={cn("text-h3 font-semibold text-fg", className)} {...props} />;
}

export function CardDescription({ className, ...props }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("mt-1 text-small text-muted", className)} {...props} />;
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex-1 p-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 border-t border-border px-4 py-3",
        className,
      )}
      {...props}
    />
  );
}

/** Small label/value row used inside cards. */
export function CardMeta({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 text-caption", className)}>
      <span className="text-muted">{label}</span>
      <span className="tnum font-medium text-fg">{children}</span>
    </div>
  );
}
