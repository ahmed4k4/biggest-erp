"use client";

import { useState } from "react";

import { useQuery } from "@tanstack/react-query";

import Link from "next/link";

import { Card, CardBody, CardHeader, CardTitle, Badge, Skeleton } from "@biggest/ui";

import { useLocale, useT } from "@biggest/i18n";

import { AdminPage, PageBody, PageError } from "@/components/admin-page";

import { dashboard, money } from "@/lib/api";

/**
 * Dashboard — the numbers a manager opens the console for.
 *
 * ## These are the API's numbers
 *
 * Every figure on this page comes from `GET /v1/reports/dashboard`, which computes in
 * the database from the same ledger the POS writes (D-82). Nothing here aggregates
 * client-side, so a card can never disagree with the sales page it links to.
 *
 * ## What "low stock" means
 *
 * The count is scoped to the caller's branches and labelled that way. Tenant-wide
 * stock is a different question with a different answer, and a card that silently
 * switches between the two is worse than no card.
 */

const RANGES = [
  { key: 1, label: { ar: "اليوم", en: "Today" } },
  { key: 7, label: { ar: "٧ أيام", en: "7 days" } },
  { key: 30, label: { ar: "٣٠ يومًا", en: "30 days" } },
] as const;

export default function DashboardScreen() {
  const t = useT();
  const { locale } = useLocale();
  const [days, setDays] = useState<number>(30);
  const ar = locale === "ar";

  const { data, isPending, error } = useQuery({
    queryKey: ["dashboard", days],
    queryFn: () => dashboard(days),
  });

  return (
    <AdminPage
      current="dashboard"
      title={t.admin.dashboardTitle}
      description={t.admin.dashboardLede}
      meta={data ? new Date(data.generated_at).toISOString() : undefined}
      actions={
        <div
          role="group"
          aria-label={t.admin.dashboardTitle}
          className="flex rounded-(--radius-ui-sm) border border-border"
        >
          {RANGES.map((range) => (
            <button
              key={range.key}
              type="button"
              onClick={() => setDays(range.key)}
              aria-pressed={days === range.key}
              data-testid={`range-${range.key}`}
              className={
                "h-11 px-3 text-caption font-medium first:rounded-s-[var(--radius-ui-sm)] last:rounded-e-[var(--radius-ui-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
                (days === range.key ? "bg-fg text-bg" : "text-muted hover:text-fg")
              }
            >
              {range.label[locale]}
            </button>
          ))}
        </div>
      }
    >
      <PageBody>
        {error ? <PageError error={error} /> : null}

        <section
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          aria-label={t.admin.dashboardTitle}
        >
          <Kpi
            testId="kpi-today"
            label={ar ? "مبيعات اليوم" : "Today's sales"}
            value={isPending ? null : money(data?.today.gross ?? 0)}
            sub={isPending ? "" : `${data?.today.sales ?? 0} ${ar ? "فاتورة" : "invoices"}`}
          />
          <Kpi
            testId="kpi-window"
            label={ar ? `إجمالي ${days} يومًا` : `Gross · ${days}d`}
            value={isPending ? null : money(data?.window.gross ?? 0)}
            sub={
              isPending
                ? ""
                : `${data?.window.sales ?? 0} ${ar ? "فاتورة" : "invoices"} · ${data?.window.cancelled ?? 0} ${ar ? "ملغاة" : "cancelled"}`
            }
          />
          <Kpi
            testId="kpi-low-stock"
            label={ar ? "تنبيهات المخزون" : "Low stock"}
            value={isPending ? null : String(data?.alerts.low_stock_in_scope ?? 0)}
            sub={ar ? "في نطاق فروعك" : "in your branches"}
            tone={(data?.alerts.low_stock_in_scope ?? 0) > 0 ? "warn" : undefined}
            href="/inventory"
          />
          <Kpi
            testId="kpi-orders"
            label={ar ? "طلبات إلكترونية" : "Online orders"}
            value={
              isPending
                ? null
                : String((data?.alerts.pending_orders ?? 0) + (data?.alerts.confirmed_orders ?? 0))
            }
            sub={
              ar
                ? `${data?.alerts.pending_orders ?? 0} بانتظار التأكيد`
                : `${data?.alerts.pending_orders ?? 0} awaiting confirmation`
            }
          />
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle>{ar ? "المبيعات اليومية" : "Daily gross"}</CardTitle>
              <span className="text-caption text-muted">
                {ar ? "آخر" : "last"} {days} {ar ? "يومًا" : "days"}
              </span>
            </CardHeader>
            <CardBody>
              {isPending ? (
                <Skeleton className="h-48 w-full" />
              ) : (
                <TrendChart
                  points={data?.trend ?? []}
                  empty={ar ? "لا مبيعات في هذه الفترة" : "No sales in this range"}
                />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{ar ? "الحالة" : "At a glance"}</CardTitle>
            </CardHeader>
            <CardBody className="flex flex-col gap-3 text-small">
              <Row label={ar ? "العملاء" : "Customers"} value={String(data?.customers ?? 0)} />
              <Row
                label={ar ? "طلبات مؤكدة" : "Confirmed orders"}
                value={String(data?.alerts.confirmed_orders ?? 0)}
              />
              <Row
                label={ar ? "نافذة التقرير" : "Window"}
                value={`${data?.window_days ?? days}d`}
              />
              <Link
                href="/sales"
                className="min-h-11 rounded-(--radius-ui-sm) text-caption underline decoration-1 underline-offset-4 hover:text-fg"
              >
                {ar ? "كل المبيعات" : "All sales"} →
              </Link>
            </CardBody>
          </Card>
        </section>
      </PageBody>
    </AdminPage>
  );
}

function Kpi({
  label,
  value,
  sub,
  testId,
  tone,
  href,
}: {
  label: string;
  value: string | null;
  sub: string;
  testId: string;
  tone?: "warn";
  href?: string;
}) {
  const body = (
    <Card className="h-full">
      <CardBody className="flex flex-col gap-1 p-4">
        <span className="text-caption uppercase tracking-wide-label text-muted">{label}</span>
        {value === null ? (
          <Skeleton className="mt-1 h-8 w-28" />
        ) : (
          <span className="tnum text-h2 font-semibold leading-none text-fg" data-testid={testId}>
            {value}
          </span>
        )}
        <span className="mt-1 flex items-center gap-2 text-caption text-muted">
          {tone === "warn" ? (
            <Badge tone="outline" size="sm">
              !
            </Badge>
          ) : null}
          {sub}
        </span>
      </CardBody>
    </Card>
  );
  return href ? (
    <Link
      href={href}
      className="block rounded-(--radius-ui-sm) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {body}
    </Link>
  ) : (
    body
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border pb-2 last:border-0">
      <span className="text-muted">{label}</span>
      <span className="tnum font-medium text-fg">{value}</span>
    </div>
  );
}

/**
 * A bar chart in plain divs.
 *
 * A charting library would be ~100 kB in a console that loads once a shift; the data
 * is thirty numbers and the question is "which day was bigger". Absolute heights
 * (percentage of the maximum) mean the tallest bar is always full, which is the
 * comparison a manager is actually making.
 */
function TrendChart({
  points,
  empty,
}: {
  points: { day: string; gross: number; count: number }[];
  empty: string;
}) {
  if (points.length === 0) {
    return <p className="py-12 text-center text-small text-muted">{empty}</p>;
  }
  const max = Math.max(...points.map((p) => p.gross), 1);

  return (
    <div className="flex h-48 items-end gap-1" role="img" aria-label="Daily gross">
      {points.map((p) => (
        <div key={p.day} className="group relative flex h-full flex-1 items-end">
          <div
            className="w-full rounded-t-sm bg-fg/80 transition-colors group-hover:bg-fg"
            style={{ height: `${Math.max(2, (p.gross / max) * 100)}%` }}
            title={`${p.day}: ${money(p.gross)} (${p.count})`}
          />
        </div>
      ))}
    </div>
  );
}
