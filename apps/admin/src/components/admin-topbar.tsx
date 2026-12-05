"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  Avatar,
  Breadcrumbs,
  Button,
  CommandPalette,
  IconButton,
  Input,
  Menu,
  Moon,
  Search,
  Sun,
  X,
  type CommandItem,
} from "@biggest/ui";
import { formatDate, useLocale, useT } from "@biggest/i18n";
import { useAdminShell } from "./admin-shell-provider";
import { AdminSidebar, useNavItems } from "./admin-sidebar";

/**
 * Topbar — breadcrumbs (inline-start), search, theme, locale, account.
 *
 * RTL behaviour is structural: the bar is `justify-between` in a flex row, so
 * the breadcrumb block sits at the inline-start (right in Arabic) and the
 * utilities at the inline-end, with no direction-specific rules.
 */
export function AdminTopbar() {
  const t = useT();
  const { locale, setLocale, resolvedTheme, toggleTheme } = useAdminShell();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const items = useNavItems();
  // The active item follows the URL, so the breadcrumb and the rail agree with the
  // page actually on screen (they used to be pinned to the dashboard).
  const activeKey =
    items.find(
      (item) => item.ready && item.href !== "/" && pathname.startsWith(item.href.replace(/\/$/, "")),
    )?.key ?? "dashboard";
  const activeItem = items.find((item) => item.key === activeKey);

  // ⌘K / Ctrl-K opens the command palette.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const commands: CommandItem[] = items.map((item) => ({
    id: item.key,
    label: item.label,
    group: item.ready ? t.admin.console : undefined,
    hint: item.ready ? "↵" : "—",
    onSelect: () => {
      if (item.ready) window.location.assign(item.href);
    },
  }));

  const crumbPath =
    pathname === "/login" || pathname === "/login/"
      ? [t.admin.console, t.admin.loginTitle]
      : [t.admin.console, activeItem?.label ?? t.admin.dashboard];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-sm">
        <div className="flex h-16 items-center gap-3 px-4 lg:px-6">
          {/* Mobile: nav trigger */}
          <IconButton
            label={menuOpen ? t.common.closeMenu : t.common.openMenu}
            variant="ghost"
            className="lg:hidden"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="admin-mobile-nav"
          >
            {menuOpen ? <Menu className="size-5" /> : <Menu className="size-5" />}
          </IconButton>

          <div className="min-w-0 flex-1">
            <Breadcrumbs
              label={t.admin.console}
              items={crumbPath.map((label, index) => ({
                label,
                ...(index < crumbPath.length - 1 ? { href: "/" } : {}),
              }))}
            />
          </div>

          {/* Search trigger (opens the palette) */}
          <Button
            variant="outline"
            size="sm"
            className="hidden md:inline-flex"
            onClick={() => setPaletteOpen(true)}
            aria-keyshortcuts="Control+K Meta+K"
          >
            <Search className="size-4" />
            <span className="text-muted">{t.common.search}</span>
            <kbd className="ms-2 rounded-(--radius-ui-sm) border border-border px-1.5 py-0.5 font-mono text-[11px] text-muted">
              ⌘K
            </kbd>
          </Button>
          <IconButton
            label={t.common.search}
            variant="ghost"
            className="md:hidden"
            onClick={() => setPaletteOpen(true)}
          >
            <Search className="size-5" />
          </IconButton>

          <IconButton
            label={t.common.language}
            variant="ghost"
            onClick={() => setLocale(locale === "ar" ? "en" : "ar")}
          >
            <span className="text-caption font-semibold uppercase">
              {locale === "ar" ? "EN" : "ع"}
            </span>
          </IconButton>

          <IconButton label={t.common.theme} variant="ghost" onClick={toggleTheme}>
            {resolvedTheme === "dark" ? <Sun className="size-5" /> : <Moon className="size-5" />}
          </IconButton>

          <div className="hidden items-center gap-2 border-s border-border ps-3 sm:flex">
            <Avatar
              name={locale === "ar" ? "أحمد مصطفى" : "Ahmed Mostafa"}
              size="sm"
              status="online"
            />
            <div className="hidden leading-tight xl:block">
              <p className="text-small font-medium text-fg">
                {locale === "ar" ? "أحمد مصطفى" : "Ahmed Mostafa"}
              </p>
              <p className="text-caption text-muted">{t.admin.signedInLabel}</p>
            </div>
          </div>
        </div>

        {/* Mobile nav */}
        <div id="admin-mobile-nav" hidden={!menuOpen} className="border-t border-border lg:hidden">
          <AdminSidebar current={activeKey} />
        </div>
      </header>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        items={commands}
        label={t.admin.console}
        placeholder={t.common.searchPlaceholder}
        emptyLabel={t.states.emptyTitle}
      />
    </>
  );
}

/**
 * PageHeading — the title block every console page starts with.
 * Kept in the shell so spacing, size and the action slot are identical
 * everywhere.
 */
export function PageHeading({
  title,
  description,
  actions,
  meta,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  meta?: string;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-h2 font-semibold tracking-tight text-fg">{title}</h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-small text-muted">{description}</p>
        ) : null}
        {meta ? (
          <p className="tnum mt-2 font-mono text-caption text-faint" dir="ltr">
            {meta}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Range picker used by the dashboard (today / 7d / 30d). */
export function RangeTabs({
  value,
  onChange,
}: {
  value: "today" | "week" | "month";
  onChange: (value: "today" | "week" | "month") => void;
}) {
  const t = useT();
  const options = [
    { key: "today", label: t.admin.rangeToday },
    { key: "week", label: t.admin.rangeWeek },
    { key: "month", label: t.admin.rangeMonth },
  ] as const;

  return (
    <div
      role="group"
      aria-label={t.admin.dashboardTitle}
      className="flex items-center rounded-(--radius-ui-sm) border border-border"
    >
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          onClick={() => onChange(option.key)}
          aria-pressed={value === option.key}
          className={
            "h-11 min-w-11 px-3 text-caption font-medium transition-colors duration-1 first:rounded-s-[var(--radius-ui-sm)] last:rounded-e-[var(--radius-ui-sm)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring " +
            (value === option.key ? "bg-fg text-bg" : "text-muted hover:text-fg")
          }
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Small search field used above the activity table. */
export function TableSearch({ placeholder }: { placeholder: string }) {
  const [value, setValue] = useState("");
  return (
    <div className="w-full max-w-xs">
      <label htmlFor="table-search" className="sr-only">
        {placeholder}
      </label>
      <Input
        id="table-search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder={placeholder}
        startAdornment={<Search className="size-4" />}
        {...(value
          ? {
              endAdornment: (
                <IconButton
                  label="Clear"
                  variant="ghost"
                  onClick={() => setValue("")}
                  className="size-7"
                >
                  <X className="size-3.5" />
                </IconButton>
              ),
            }
          : {})}
      />
    </div>
  );
}

/** "Last synced" caption, with the date in a fixed, unambiguous format. */
export function SyncStamp() {
  const { locale } = useLocale();
  const t = useT();
  return (
    <p className="tnum font-mono text-caption text-faint" dir="ltr">
      {formatDate(new Date("2026-11-26T19:42:00Z"), locale, { withTime: true })}
      <span className="ms-2 text-muted">{t.admin.notWired}</span>
    </p>
  );
}
