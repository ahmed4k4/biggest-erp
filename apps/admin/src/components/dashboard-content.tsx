"use client";

import { useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  CardDescription,
  EmptyState,
  Pagination,
  Skeleton,
  Stat,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableWrapper,
  ArrowRight,
  Info,
} from "@biggest/ui";
import { formatDate, formatNumber, useLocale, useT } from "@biggest/i18n";
import { Money } from "./money";
import { mockActivity, mockKpis, revenueSpark, type ActivityRow } from "@/data/mock-activity";

const STATUS_TONE: Record<ActivityRow["status"], "success" | "warning" | "info" | "neutral"> = {
  completed: "success",
  pending: "warning",
  refunded: "info",
  void: "neutral",
};

/**
 * Sparkline — a tiny inline SVG. No chart library: 12 points is not worth
 * 40kB, and an inline SVG stays crisp and can be styled with currentColor.
 * Purely decorative (the tile already states the value), so aria-hidden.
 */
function Sparkline({ points }: { points: readonly number[] }) {
  const max = Math.max(...points);
  const min = Math.min(...points);
  const range = max - min || 1;
  const d = points
    .map((value, index) => {
      const x = (index / (points.length - 1)) * 100;
      const y = 28 - ((value - min) / range) * 26;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`;
    })
    .join(" ");

  return (
    <svg viewBox="0 0 100 30" width="88" height="28" aria-hidden="true" className="text-accent">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Dashboard — deliberately *empty*: four KPI tiles with real numbers from the
 * fixture, and a table in its loading state, plus the empty-state pattern on
 * demand. This is the visual contract for what the live console will look like.
 */
export function DashboardContent() {
  const t = useT();
  const { locale } = useLocale();
  // The KPI tiles carry real fixture numbers (the spec asks for four populated
  // cards); the *table* is the thing that demonstrates the loading state.
  const [tableLoading, setTableLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [showEmpty, setShowEmpty] = useState(false);

  const statusLabel: Record<ActivityRow["status"], string> = {
    completed: t.admin.statusCompleted,
    pending: t.admin.statusPending,
    refunded: t.admin.statusRefunded,
    void: t.admin.statusVoid,
  };

  return (
    <div className="flex flex-col gap-6">
      {/* KPI row.
          The tiles are h3, so the section needs an h2 of its own — otherwise the
          document jumps h1 → h3 and a screen-reader user navigating by heading
          loses the structure. The heading is visually hidden because the tiles
          are self-describing. */}
      <section aria-labelledby="kpi-heading" className="flex flex-col gap-3">
        <h2 id="kpi-heading" className="sr-only">
          {[t.admin.kpiRevenue, t.admin.kpiOrders, t.admin.kpiAvgBasket, t.admin.kpiLowStock].join(
            "، ",
          )}
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat
            label={t.admin.kpiRevenue}
            value={<Money amount={mockKpis.netRevenue} locale={locale} />}
            delta={mockKpis.deltas.netRevenue}
            deltaLabel={t.admin.kpiRevenueDelta}
            chart={<Sparkline points={revenueSpark} />}
          />
          <Stat
            label={t.admin.kpiOrders}
            value={formatNumber(mockKpis.orderCount, locale)}
            delta={mockKpis.deltas.orderCount}
            deltaLabel={t.admin.kpiRevenueDelta}
          />
          <Stat
            label={t.admin.kpiAvgBasket}
            value={<Money amount={mockKpis.averageBasket} locale={locale} />}
            delta={mockKpis.deltas.averageBasket}
            deltaLabel={t.admin.kpiRevenueDelta}
          />
          <Stat
            label={t.admin.kpiLowStock}
            value={formatNumber(mockKpis.lowStockCount, locale)}
            delta={mockKpis.deltas.lowStockCount}
            deltaLabel={t.admin.kpiRevenueDelta}
            invertDelta
          />
        </div>
      </section>

      {/* Activity section. The heading is an h2 so the dashboard has
          h1 (page title) → h2 (section) → h3 (card titles), with no
          skipped level — which matters to a screen-reader user navigating by
          heading. */}
      <Card>
        <CardHeader className="flex-wrap gap-3 p-4">
          <div className="min-w-0">
            <CardTitle as="h2">{t.admin.recentActivity}</CardTitle>
            <CardDescription>{t.admin.recentActivityLede}</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setTableLoading((value) => !value);
                setShowEmpty(false);
              }}
            >
              {tableLoading ? t.admin.dashboardShowData : t.admin.dashboardShowSkeleton}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowEmpty((value) => !value)}>
              {showEmpty ? t.admin.dashboardShowTable : t.admin.dashboardShowEmpty}
            </Button>
            <Button size="sm" variant="outline">
              {t.admin.viewAll}
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        </CardHeader>

        <CardBody className="p-0">
          {showEmpty ? (
            <div className="p-4">
              <EmptyState
                title={t.states.emptyTitle}
                description={t.states.emptyBody}
                icon={<Info className="size-5" />}
                action={<Button size="sm">{t.common.retry}</Button>}
              />
            </div>
          ) : (
            <TableWrapper
              label={t.admin.recentActivity}
              className="rounded-none border-0 border-t border-border"
            >
              <Table>
                <TableCaption>{t.admin.recentActivity}</TableCaption>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>{t.admin.colOrder}</TableHeaderCell>
                    <TableHeaderCell>{t.admin.colBranch}</TableHeaderCell>
                    <TableHeaderCell numeric>{t.admin.colItems}</TableHeaderCell>
                    <TableHeaderCell numeric>{t.admin.colTotal}</TableHeaderCell>
                    <TableHeaderCell>{t.admin.colStatus}</TableHeaderCell>
                    <TableHeaderCell>{t.admin.colTime}</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {tableLoading
                    ? Array.from({ length: 6 }).map((_, index) => (
                        <TableRow key={index} aria-hidden="true">
                          <TableCell>
                            <Skeleton shape="text" className="w-20" />
                          </TableCell>
                          <TableCell>
                            <Skeleton shape="text" className="w-24" />
                          </TableCell>
                          <TableCell numeric>
                            <Skeleton shape="text" className="ms-auto w-6" />
                          </TableCell>
                          <TableCell numeric>
                            <Skeleton shape="text" className="ms-auto w-16" />
                          </TableCell>
                          <TableCell>
                            <Skeleton shape="text" className="w-20" />
                          </TableCell>
                          <TableCell>
                            <Skeleton shape="text" className="w-24" />
                          </TableCell>
                        </TableRow>
                      ))
                    : mockActivity.map((row) => (
                        <TableRow key={row.reference}>
                          <TableCell>
                            <span className="tnum font-mono text-small text-fg">
                              {row.reference}
                            </span>
                          </TableCell>
                          <TableCell className="text-muted">
                            {locale === "ar" ? row.branchAr : row.branchEn}
                          </TableCell>
                          <TableCell numeric>{row.items}</TableCell>
                          <TableCell numeric className="font-medium">
                            {<Money amount={row.total} locale={locale} className="font-medium" />}
                          </TableCell>
                          <TableCell>
                            <Badge tone={STATUS_TONE[row.status]}>{statusLabel[row.status]}</Badge>
                          </TableCell>
                          <TableCell className="tnum text-muted">
                            {formatDate(row.at, locale, { withTime: true })}
                          </TableCell>
                        </TableRow>
                      ))}
                </TableBody>
              </Table>
            </TableWrapper>
          )}
        </CardBody>

        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          <p className="text-caption text-muted">
            {formatNumber(mockActivity.length, locale)} {locale === "ar" ? "حركة" : "records"}
          </p>
          <Pagination
            page={page}
            pageCount={4}
            onPageChange={setPage}
            labels={{
              page: t.common.page,
              of: t.common.of,
              previous: t.common.previous,
              next: t.common.next,
            }}
          />
        </div>
      </Card>
    </div>
  );
}
