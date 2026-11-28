"use client";

import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { ar } from "./dictionaries/ar";
import { en, type Dictionary } from "./dictionaries/en";
import { dir, getDictionary, htmlLang, type Locale } from "./locale";

type DirContextValue = {
  locale: Locale;
  dir: "rtl" | "ltr";
  lang: string;
  t: Dictionary;
  dictionaries: Record<Locale, Dictionary>;
};

const DirContext = createContext<DirContextValue | null>(null);

/**
 * <DirProvider> — publishes locale + direction + dictionary through context
 * and keeps `<html lang dir data-locale>` in sync after mount (the static HTML
 * is already correct because root layouts use dirAttributes()).
 */
export function DirProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value = useMemo<DirContextValue>(
    () => ({
      locale,
      dir: dir(locale),
      lang: htmlLang(locale),
      t: getDictionary(locale),
      dictionaries: { ar, en },
    }),
    [locale],
  );

  const { lang, dir: direction } = value;

  useEffect(() => {
    const html = document.documentElement;
    html.lang = lang;
    html.dir = direction;
    html.dataset.locale = locale;
  }, [lang, direction, locale]);

  return <DirContext.Provider value={value}>{children}</DirContext.Provider>;
}

/** Read the current locale, direction and dictionary. */
export function useLocale(): DirContextValue {
  const ctx = useContext(DirContext);
  if (!ctx) {
    throw new Error("useLocale() must be used inside <DirProvider>.");
  }
  return ctx;
}

/** Read just the dictionary. */
export function useT(): Dictionary {
  return useLocale().t;
}
