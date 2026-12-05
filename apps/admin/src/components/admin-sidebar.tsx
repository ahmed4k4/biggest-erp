"use client";

import Link from "next/link";
import { cn, Wordmark, Badge, Divider } from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";

/**
 * Console navigation model.
 *
 * Each item is declared once and rendered twice (desktop rail + mobile drawer),
 * so the two can never drift. `ready` marks what exists in this phase: the rest
 * is visible but disabled with a "soon" badge, which is honest rather than a
 * dead link.
 */
export type NavItem = {
  key: keyof ReturnType<typeof useNavLabels>;
  href: string;
  label: string;
  ready: boolean;
  count?: number;
};

function useNavLabels() {
  const t = useT();
  return {
    dashboard: t.admin.dashboard,
    sales: t.admin.sales,
    inventory: t.admin.inventory,
    products: t.admin.products,
    transfers: t.admin.transfers,
    purchaseOrders: t.admin.purchaseOrders,
    branches: t.admin.branches,
    staff: t.admin.staff,
    reports: t.admin.reports,
    settings: t.admin.settings,
  };
}

export function useNavItems(): NavItem[] {
  const labels = useNavLabels();
  return [
    { key: "dashboard", href: "/", label: labels.dashboard, ready: true },
    { key: "sales", href: "/sales/", label: labels.sales, ready: true },
    { key: "inventory", href: "/inventory/", label: labels.inventory, ready: true },
    { key: "products", href: "/catalog/", label: labels.products, ready: true },
    { key: "transfers", href: "#transfers", label: labels.transfers, ready: false },
    { key: "purchaseOrders", href: "#purchase-orders", label: labels.purchaseOrders, ready: false },
    // The customers list is the only people screen the API exposes, so it takes the
    // "staff" slot rather than sitting behind a label the route does not support.
    { key: "staff", href: "/customers/", label: labels.staff, ready: true },
    { key: "reports", href: "#reports", label: labels.reports, ready: false },
    { key: "settings", href: "/settings/", label: labels.settings, ready: true },
  ];
}

const SOON = { ar: "قريباَ", en: "Soon" } as const;

/**
 * Sidebar — pinned to the inline-start edge.
 *
 * In Arabic that is the RIGHT side; in English the left. No JS, no `rtl:`
 * duplication: the rail is placed with logical `inset-inline-start`, and the
 * active indicator uses `inset-inline-start` too, so the whole control mirrors.
 */
export function AdminSidebar({ current = "dashboard" }: { current?: string }) {
  const items = useNavItems();
  const t = useT();
  const { locale } = useLocale();
  const soonLabel = SOON[locale];

  return (
    <nav
      aria-label={t.admin.console}
      className="flex h-full flex-col border-e border-border bg-bg-elevated"
    >
      <div className="flex h-16 items-center border-b border-border px-4">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-(--radius-ui-sm) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label="BIGGEST"
        >
          <Wordmark size="sm" withMark={false} withTagline={false} className="items-start" />
        </Link>
        <Badge tone="outline" size="sm" className="ms-2">
          {t.admin.console}
        </Badge>
      </div>

      <ul className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {items.map((item) => {
          const active = item.key === current;
          return (
            <li key={item.key}>
              {item.ready ? (
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "nav-active-bar relative flex min-h-11 items-center justify-between gap-2 rounded-(--radius-ui-sm) px-3 text-small transition-colors duration-1",
                    active
                      ? "bg-surface-muted font-medium text-fg"
                      : "text-muted hover:bg-surface-muted/60 hover:text-fg",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  )}
                >
                  <span>{item.label}</span>
                  {typeof item.count === "number" ? (
                    <span className="tnum text-caption text-muted">{item.count}</span>
                  ) : null}
                </Link>
              ) : (
                <span
                  aria-disabled="true"
                  className="flex min-h-11 cursor-not-allowed items-center justify-between gap-2 rounded-(--radius-ui-sm) px-3 text-small text-faint"
                >
                  <span>{item.label}</span>
                  <span className="rounded-(--radius-ui-sm) border border-border px-1.5 py-0.5 text-[11px] leading-none text-faint">
                    {soonLabel}
                  </span>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      <div className="p-2">
        <Divider />
        <p className="px-3 py-3 text-caption leading-relaxed text-muted">{t.admin.notWired}</p>
      </div>
    </nav>
  );
}
