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

type ShellContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  resolvedTheme: "light" | "dark";
};

const ShellContext = createContext<ShellContextValue | null>(null);

const LOCALE_KEY = "biggest.locale";
const THEME_KEY = "biggest.theme";

/**
 * <ShellProvider> — client-side locale + theme state for a static export.
 *
 * Because `output: 'export'` has no server runtime, the HTML is always
 * prerendered in the brand default (Arabic / RTL / light). This provider then
 * restores the visitor's saved choice after mount and writes it back to
 * `<html>` — including `data-theme`, which drives every semantic token.
 *
 * The inline script in <head> (see layout.tsx) applies the saved theme *before*
 * first paint to avoid a flash of the wrong ... colour: this component only
 * keeps React state in sync with it.
 */
export function ShellProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [theme, setThemeState] = useState<ThemeChoice>("light");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  // Restore persisted choices once on mount.
  useEffect(() => {
    try {
      const savedLocale = window.localStorage.getItem(LOCALE_KEY);
      if (savedLocale === "ar" || savedLocale === "en") setLocaleState(savedLocale);
      const savedTheme = window.localStorage.getItem(THEME_KEY);
      if (savedTheme === "light" || savedTheme === "dark" || savedTheme === "system") {
        setThemeState(savedTheme);
      }
    } catch {
      // Private mode / storage disabled: keep the defaults, nothing to do.
    }
  }, []);

  // Push theme -> <html data-theme>
  useEffect(() => {
    const root = document.documentElement;
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = theme === "system" ? (prefersDark ? "dark" : "light") : theme;
    root.dataset.theme = next;
    setResolvedTheme(next);
  }, [theme]);

  // Follow the OS while "system" is selected.
  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (event: MediaQueryListEvent) => {
      const next = event.matches ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      setResolvedTheme(next);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(LOCALE_KEY, next);
    } catch {
      // Ignore: the locale still applies for this session.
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

  const value = useMemo<ShellContextValue>(
    () => ({ locale, setLocale, theme, setTheme, resolvedTheme }),
    [locale, setLocale, theme, setTheme, resolvedTheme],
  );

  return (
    <ShellContext.Provider value={value}>
      <DirProvider locale={locale}>{children}</DirProvider>
    </ShellContext.Provider>
  );
}

export function useShell(): ShellContextValue {
  const ctx = useContext(ShellContext);
  if (!ctx) throw new Error("useShell() must be used inside <ShellProvider>.");
  return ctx;
}
