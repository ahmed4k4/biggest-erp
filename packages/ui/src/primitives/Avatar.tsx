import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export type AvatarProps = {
  name: string;
  src?: string;
  size?: "sm" | "md" | "lg";
  /** Presence dot, announced via a visually hidden suffix. */
  status?: "online" | "busy" | "offline";
  className?: string;
};

const SIZE = {
  sm: "size-8 text-[11px]",
  md: "size-10 text-small",
  lg: "size-14 text-body",
} as const;
const STATUS = {
  online: "bg-success",
  busy: "bg-warning",
  offline: "bg-faint",
} as const;

/** Initials from the first two words — works for Arabic and Latin names. */
function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("");
}

/**
 * Avatar — image with an initials fallback.
 * The image is decorative (`alt=""`) because the name is always rendered as
 * text next to it or exposed via the accessible label.
 */
export function Avatar({ name, src, size = "md", status, className }: AvatarProps) {
  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {src ? (
        // A plain <img> is correct here: the source can be a blob: or data: URL
        // produced offline by the branch agent, which next/image cannot serve.
        // `alt=""` is intentional — the name is rendered as text alongside it.
        <img
          src={src}
          alt=""
          width={56}
          height={56}
          className={cn("rounded-full border border-border object-cover", SIZE[size])}
        />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            "grid place-items-center rounded-full border border-border bg-surface-muted font-medium uppercase text-fg",
            SIZE[size],
          )}
        >
          {initials(name)}
        </span>
      )}
      {status ? (
        <>
          <span
            aria-hidden="true"
            className={cn(
              "absolute -bottom-0.5 -end-0.5 size-2.5 rounded-full border-2 border-surface",
              STATUS[status],
            )}
          />
          <span className="sr-only">{status}</span>
        </>
      ) : null}
    </span>
  );
}

export type AvatarGroupProps = {
  people: readonly { name: string; src?: string }[];
  max?: number;
  className?: string;
  /** Localised "+N more" label builder. */
  moreLabel?: (count: number) => ReactNode;
};

export function AvatarGroup({ people, max = 4, className, moreLabel }: AvatarGroupProps) {
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;

  return (
    <span className={cn("inline-flex items-center -space-x-2 rtl:space-x-reverse", className)}>
      {shown.map((p) => (
        <Avatar
          key={p.name}
          name={p.name}
          {...(p.src ? { src: p.src } : {})}
          size="sm"
          className="ring-2 ring-surface"
        />
      ))}
      {rest > 0 ? (
        <span className="tnum grid size-8 place-items-center rounded-full border border-border bg-surface text-[11px] font-medium text-muted ring-2 ring-surface">
          {moreLabel ? moreLabel(rest) : `+${rest}`}
        </span>
      ) : null}
    </span>
  );
}
