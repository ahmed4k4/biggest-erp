"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { DirProvider, DEFAULT_LOCALE, type Locale } from "@biggest/i18n";

type ThemeChoice = "light" | "dark" | "system";

type AdminShellContext = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  resolvedTheme: "light" | "dark";
  toggleTheme: () => void;
};

const AdminShell = createContext<AdminShellContext | null>(null);

const LOCALE_KEY = "biggest.admin.locale";
const THEME_KEY = "biggest.admin.theme";

/**
 * <AdminShellProvider> — locale + theme for the static console.
 *
 * Same pattern as the storefront: the HTML is prerendered Arabic/light, and the
 * visitor's saved choice is restored on mount. The pre-paint script in the root
 * layout applies the theme before React hydrates, so there is no flash.
 */
export function AdminShellProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [theme, setThemeState] = useState<ThemeChoice>("light");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    try {
      const savedLocale = window.localStorage.getItem(LOCALE_KEY);
      if (savedLocale === "ar" || savedLocale === "en") setLocaleState(savedLocale);
      const savedTheme = window.localStorage.getItem(THEME_KEY);
      if (savedTheme === "light" || savedTheme === "dark" || savedTheme === "system") {
        setThemeState(savedTheme);
      }
    } catch {
      // Storage unavailable (private mode): defaults are already correct.
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
    root.dataset.theme = next;
    setResolvedTheme(next);
  }, [theme]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_KEY, next);
    } catch {
      // Ignore.
    }
  }, []);

  const setTheme = useCallback((next: ThemeChoice) => {
    setThemeState(next);
    try {
      window.localStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  }, [resolvedTheme, setTheme]);

  const value = useMemo<AdminShellContext>(
    () => ({ locale, setLocale, theme, setTheme, resolvedTheme, toggleTheme }),
    [locale, setLocale, theme, setTheme, resolvedTheme, toggleTheme],
  );

  return (
    <AdminShell.Provider value={value}>
      <DirProvider locale={locale}>{children}</DirProvider>
    </AdminShell.Provider>
  );
}

export function useAdminShell(): AdminShellContext {
  const ctx = useContext(AdminShell);
  if (!ctx) throw new Error("useAdminShell() must be used inside <AdminShellProvider>.");
  return ctx;
}
