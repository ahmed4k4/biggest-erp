"use client";

import { useState } from "react";
import { AdminSidebar } from "@/components/admin-sidebar";
import { AdminTopbar, PageHeading, RangeTabs } from "@/components/admin-topbar";
import { DashboardContent } from "@/components/dashboard-content";
import { useLocale, useT } from "@biggest/i18n";

/**
 * Console shell + dashboard.
 *
 * Layout: a 2-column grid on ≥1024px (fixed 17rem rail + fluid content). The
 * rail is the *first* grid column, which places it on the inline-start edge —
 * the right side in Arabic — with no RTL-specific CSS.
 */
export default function AdminHomePage() {
  const t = useT();
  const { locale } = useLocale();
  const [range, setRange] = useState<"today" | "week" | "month">("today");

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      {/* Sticky sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-dvh lg:block">
        <AdminSidebar current="dashboard" />
      </aside>

      <div className="flex min-w-0 flex-col">
        <AdminTopbar />
        <main id="main" className="flex-1 px-4 py-6 lg:px-6 lg:py-8">
          <div className="mx-auto flex max-w-[92rem] flex-col gap-6">
            <PageHeading
              title={t.admin.dashboardTitle}
              description={t.admin.dashboardLede}
              meta={`BIGGEST · ${locale === "ar" ? "فرع التحرير" : "Tahrir branch"} · 2026-11-26`}
              actions={
                <>
                  <RangeTabs value={range} onChange={setRange} />
                  <span className="sr-only" aria-live="polite">
                    {range === "today"
                      ? t.admin.rangeToday
                      : range === "week"
                        ? t.admin.rangeWeek
                        : t.admin.rangeMonth}
                  </span>
                </>
              }
            />
            <DashboardContent />
          </div>
        </main>
      </div>
    </div>
  );
}
