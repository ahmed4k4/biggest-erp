"use client";

import type { ReactNode } from "react";
import { AdminSidebar } from "./admin-sidebar";
import { AdminTopbar, PageHeading } from "./admin-topbar";
import { useAuthGuard } from "@/lib/auth";

/**
 * The frame every page behind the login renders inside.
 *
 * Two components in one file because they are always used together and the
 * distinction is thin: `AdminPage` is the whole screen (guard + rail + topbar), and
 * `PageBody` is the padded column inside it.
 *
 * ## The guard renders before anything else
 *
 * A page is never painted with the operator's data and then redirected: while the
 * guard is still checking, the frame shows a neutral skeleton. That avoids the
 * flicker of a dashboard that says "0 sales" for one frame because it rendered
 * before `localStorage` was read.
 */
export function AdminPage({
  current,
  title,
  description,
  meta,
  actions,
  children,
}: {
  /** The sidebar key to mark active. */
  current: string;
  title: string;
  description?: string;
  meta?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { ready, session } = useAuthGuard();

  if (!ready || !session) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <p className="text-small text-muted" role="status" aria-live="polite">
          …
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh lg:block">
        <AdminSidebar current={current} />
      </aside>

      <div className="flex min-w-0 flex-col">
        <AdminTopbar />
        <main id="main" className="flex-1 px-4 py-6 lg:px-6 lg:py-8">
          <div className="mx-auto flex max-w-[92rem] flex-col gap-6">
            <PageHeading title={title} description={description} meta={meta} actions={actions} />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

/** A padded column for page content, with the console's standard vertical rhythm. */
export function PageBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-col gap-6 ${className ?? ""}`}>{children}</div>;
}

/** The one error shape every page shows when a read fails. */
export function PageError({ error }: { error: unknown }) {
  const status = (error as { status?: number }).status;
  const message = error instanceof Error ? error.message : "The data could not be loaded.";
  return (
    <div
      role="alert"
      className="rounded-(--radius-ui-sm) border border-border bg-surface-muted/50 p-4 text-small"
    >
      <p className="font-medium text-fg">{message}</p>
      {status === 403 ? (
        <p className="mt-1 text-caption text-muted">Your role does not include this permission.</p>
      ) : null}
    </div>
  );
}

/** The table's empty state: a fact, not an apology. */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-(--radius-ui-sm) border border-dashed border-border p-8 text-center text-small text-muted">
      {children}
    </div>
  );
}
