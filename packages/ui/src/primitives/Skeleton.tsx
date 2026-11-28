import { cn } from "../lib/cn";

export type SkeletonProps = {
  className?: string;
  /** `text` = 1em tall block; `rect` = free-form; `circle` = avatar. */
  shape?: "text" | "rect" | "circle";
  width?: string | number;
  height?: string | number;
};

/**
 * Skeleton — reserves the final box so nothing shifts when data lands (CLS 0).
 * Shimmer is a background-position animation on a two-stop gradient; it is
 * disabled for reduced-motion users via the global media query.
 */
export function Skeleton({ className, shape = "rect", width, height }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      style={{ width, height }}
      className={cn(
        "bg-skeleton bg-[linear-gradient(90deg,var(--skeleton)_0%,var(--skeleton-sheen)_50%,var(--skeleton)_100%)] bg-[length:200%_100%]",
        "animate-shimmer motion-reduce:animate-none",
        shape === "text" && "h-4 rounded-(--radius-ui-sm)",
        shape === "rect" && "rounded-(--radius-ui)",
        shape === "circle" && "rounded-full",
        className,
      )}
    />
  );
}

/**
 * SkeletonText — n lines of text skeleton with a short last line.
 * Announced as busy by the parent region (see EmptyState pattern).
 */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-2", className)} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} shape="text" className={i === lines - 1 ? "w-2/3" : "w-full"} />
      ))}
    </div>
  );
}
