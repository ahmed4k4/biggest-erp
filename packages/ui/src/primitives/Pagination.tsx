"use client";

import { cn } from "../lib/cn";
import { ChevronLeft, ChevronRight } from "../icons";
import { IconButton } from "./IconButton";

export type PaginationProps = {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** Localised words ("Page", "of"). */
  labels?: { page?: string; of?: string; previous?: string; next?: string };
  className?: string;
  /** Page buttons shown either side of the current page (desktop). */
  siblings?: number;
};

type Slot = number | "gap-start" | "gap-end";

/**
 * Pagination — numbered, with ellipses, always showing first and last.
 *
 * Responsive behaviour is deliberately built in, not left to CSS: at 360px
 * seven 44px buttons cannot fit, so the trail collapses to
 * `1 … current … last`. That keeps every control at the required target size
 * instead of shrinking the buttons to make them fit.
 *
 * The chevrons carry `.icon-directional` (mirrored by the preset in RTL), and
 * the list itself is laid out logically, so page 1 sits at the inline-start in
 * both directions while the *numbers* never mirror.
 */
export function Pagination({
  page,
  pageCount,
  onPageChange,
  labels,
  className,
  siblings = 1,
}: PaginationProps) {
  const pageLabel = labels?.page ?? "Page";
  const ofLabel = labels?.of ?? "of";

  if (pageCount <= 1) return null;

  const slots: Slot[] = [];

  if (pageCount <= siblings * 2 + 5) {
    for (let i = 1; i <= pageCount; i += 1) slots.push(i);
  } else {
    const start = Math.max(2, page - siblings);
    const end = Math.min(pageCount - 1, page + siblings);
    slots.push(1);
    if (start > 2) slots.push("gap-start");
    for (let i = start; i <= end; i += 1) slots.push(i);
    if (end < pageCount - 1) slots.push("gap-end");
    slots.push(pageCount);
  }

  return (
    <nav
      aria-label={`${pageLabel} ${page} ${ofLabel} ${pageCount}`}
      className={cn("flex items-center gap-1", className)}
    >
      <IconButton
        label={labels?.previous ?? "Previous page"}
        variant="ghost"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
      >
        <ChevronLeft className="size-4" />
      </IconButton>

      <ul className="flex items-center gap-1">
        {slots.map((slot, index) => {
          if (typeof slot === "number") {
            const isCurrent = slot === page;
            // On narrow screens, hide the middle siblings but keep first,
            // current and last. `sm:` reveals the full trail.
            const isEdge = slot === 1 || slot === pageCount;
            const hideOnMobile = !isEdge && !isCurrent;
            return (
              <li key={`page-${slot}`} className={hideOnMobile ? "hidden sm:block" : undefined}>
                <button
                  type="button"
                  onClick={() => onPageChange(slot)}
                  aria-current={isCurrent ? "page" : undefined}
                  aria-label={`${pageLabel} ${slot}`}
                  className={cn(
                    "tnum grid size-11 place-items-center rounded-(--radius-ui-sm) text-small transition-colors duration-1",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    isCurrent ? "bg-fg font-medium text-bg" : "text-fg hover:bg-fg/8",
                  )}
                >
                  {slot}
                </button>
              </li>
            );
          }

          // An ellipsis is only meaningful if it actually hides something.
          const isStart = slot === "gap-start";
          const hiddenOnMobile = isStart ? page > 2 : page < pageCount - 1;
          return (
            <li
              key={`gap-${index}`}
              aria-hidden="true"
              className={cn("px-1 text-muted", hiddenOnMobile && "hidden sm:block")}
            >
              …
            </li>
          );
        })}
      </ul>

      <IconButton
        label={labels?.next ?? "Next page"}
        variant="ghost"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
      >
        <ChevronRight className="size-4" />
      </IconButton>
    </nav>
  );
}
