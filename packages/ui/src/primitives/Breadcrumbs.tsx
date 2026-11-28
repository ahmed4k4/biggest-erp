import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { ChevronRight } from "../icons";

export type Crumb = {
  label: string;
  href?: string;
};

export type BreadcrumbsProps = {
  items: readonly Crumb[];
  /** Accessible name for the nav landmark (localised, e.g. "مسار التنقل"). */
  label?: string;
  /** Custom separator; defaults to a mirrored chevron. */
  separator?: ReactNode;
  className?: string;
};

/**
 * Breadcrumbs.
 *
 * RTL behaviour is *layout*, not styling: the list is a flex row, the
 * separator is a directional chevron carrying `.icon-directional` (mirrored by
 * the preset), and spacing uses logical `gap`, so in Arabic the trail reads
 * home → section → page from **right to left** with no extra code.
 */
export function Breadcrumbs({
  items,
  label = "Breadcrumb",
  separator,
  className,
}: BreadcrumbsProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label={label} className={cn("min-w-0", className)}>
      <ol className="flex flex-wrap items-center gap-1.5 text-caption">
        {items.map((item, index) => {
          const isLast = index === items.length - 1;
          return (
            <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
              {item.href && !isLast ? (
                <a
                  href={item.href}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-(--radius-ui-sm) px-1 text-muted transition-colors duration-1 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                >
                  {item.label}
                </a>
              ) : (
                <span
                  aria-current={isLast ? "page" : undefined}
                  className={
                    isLast
                      ? "inline-flex min-h-11 items-center px-1 font-medium text-fg"
                      : "inline-flex min-h-11 items-center px-1 text-muted"
                  }
                >
                  {item.label}
                </span>
              )}
              {!isLast ? (
                <span aria-hidden="true" className="text-faint">
                  {separator ?? <ChevronRight className="size-3" />}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
