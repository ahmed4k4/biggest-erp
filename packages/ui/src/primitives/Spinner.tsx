import { cn } from "../lib/cn";

export type SpinnerProps = {
  className?: string;
  /** Accessible label; rendered visually hidden and announced politely. */
  label?: string;
  size?: "sm" | "md" | "lg";
};

const SIZE = { sm: "size-4 border-2", md: "size-6 border-2", lg: "size-10 border-[3px]" } as const;

export function Spinner({ className, label = "Loading", size = "md" }: SpinnerProps) {
  return (
    <span role="status" className={cn("inline-grid place-items-center", className)}>
      <span
        className={cn(
          "block animate-spin-slow rounded-full border-current border-t-transparent motion-reduce:animate-none",
          SIZE[size],
        )}
        aria-hidden="true"
      />
      <span className="sr-only">{label}</span>
    </span>
  );
}
