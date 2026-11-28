"use client";

import { useState } from "react";
import {
  ArrowRight,
  Button,
  Card,
  CardBody,
  Checkbox,
  Input,
  Select,
  Tooltip,
  Wordmark,
  Info,
} from "@biggest/ui";
import { useLocale, useT } from "@biggest/i18n";

/**
 * Login placeholder — no authentication in this phase.
 *
 * What it deliberately DOES do:
 *   - lays out a real, accessible form (labels, autocomplete, 48px fields)
 *   - keeps the submit honest: it is a no-op that reports "not enabled yet"
 *     rather than pretending to sign in
 *   - explains the phase in a visible note, so nobody mistakes it for a bug
 *
 * The split layout is the brand's: ink type panel on one side, form on the
 * other; on mobile the panel collapses to a masthead.
 */
export default function LoginPage() {
  const t = useT();
  const { locale } = useLocale();
  const [notified, setNotified] = useState(false);

  const branches = [
    { value: "tahrir", label: locale === "ar" ? "فرع التحرير — القاهرة" : "Tahrir — Cairo" },
    {
      value: "citystars",
      label: locale === "ar" ? "فرع سيتي ستارز — القاهرة" : "City Stars — Cairo",
    },
    {
      value: "san-stefano",
      label: locale === "ar" ? "سان ستيفانو — الإسكندرية" : "San Stefano — Alexandria",
    },
    { value: "mansoura", label: locale === "ar" ? "المنصورة" : "El Mansoura" },
  ];

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden border-e border-line bg-ink-950 p-10 text-paper lg:flex lg:flex-col lg:justify-between">
        <span className="bg-hatch absolute inset-0 opacity-15" aria-hidden="true" />
        <div className="relative">
          <Wordmark size="md" tone="light" className="items-start" />
        </div>
        <div className="relative">
          <p className="font-display text-[clamp(2.4rem,4.6vw,4rem)] uppercase leading-[0.88] text-paper">
            {locale === "ar" ? (
              <>
                فرع واحد.
                <br />
                درج واحد.
                <br />
                حقيقة واحدة.
              </>
            ) : (
              <>
                One branch.
                <br />
                One drawer.
                <br />
                One truth.
              </>
            )}
          </p>
          <p className="mt-6 max-w-sm text-small leading-relaxed text-paper/60">
            {locale === "ar"
              ? "كل عملية بيع وكل حركة مخزون تُسجَّل مرة واحدة وتظهر في كل الفروع."
              : "Every sale and every stock movement is recorded once and visible across every branch."}
          </p>
        </div>
        <p className="relative font-mono text-[11px] uppercase tracking-wide-label text-paper/40">
          Cairo · Giza · Alexandria · Mansoura
        </p>
      </aside>

      {/* Form panel */}
      <main id="main" className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Wordmark size="sm" withTagline={false} className="items-start" />
          </div>

          <h1 className="text-h2 font-semibold tracking-tight text-fg">{t.admin.loginTitle}</h1>
          <p className="mt-2 text-small text-muted">{t.admin.loginLede}</p>

          <Card className="mt-6">
            <CardBody className="flex flex-col gap-4 p-5">
              <form
                className="flex flex-col gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  setNotified(true);
                }}
              >
                <Input
                  label={t.admin.loginEmail}
                  type="email"
                  name="email"
                  autoComplete="username"
                  inputMode="email"
                  placeholder={t.admin.loginEmailPlaceholder}
                  dir="ltr"
                />
                <Input
                  label={t.admin.loginPassword}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  placeholder={t.admin.loginPasswordPlaceholder}
                  dir="ltr"
                />
                <Select
                  label={t.admin.loginBranch}
                  options={branches}
                  defaultValue="tahrir"
                  name="branch"
                />

                <div className="flex items-center justify-between gap-3">
                  <Checkbox label={t.admin.loginRemember} name="remember" />
                  <a
                    href="#forgot"
                    className="inline-flex min-h-11 items-center rounded-(--radius-ui-sm) px-1 text-caption text-muted underline decoration-1 underline-offset-4 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {t.admin.loginForgot}
                  </a>
                </div>

                <Button type="submit" variant="solid" size="md" block>
                  {t.admin.loginSubmit}
                  <ArrowRight className="size-4" />
                </Button>
              </form>

              <p className="flex items-start gap-2 rounded-(--radius-ui-sm) border border-dashed border-border bg-surface-muted/50 p-3 text-caption text-muted">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {t.admin.loginPlaceholderNote}
              </p>

              <p role="status" aria-live="polite" className="min-h-4 text-caption text-fg">
                {notified
                  ? locale === "ar"
                    ? "المصادقة غير مفعّلة بعد — سيتم تجاهل هذا الإدخال."
                    : "Authentication is not enabled yet — this input will be ignored."
                  : ""}
              </p>
            </CardBody>
          </Card>

          <div className="mt-6 flex items-center justify-between text-caption text-muted">
            <Tooltip content={locale === "ar" ? "الرجوع إلى المتجر" : "Back to the store"}>
              <a
                href="#store"
                className="inline-flex min-h-11 min-w-11 items-center rounded-(--radius-ui-sm) px-1 underline decoration-1 underline-offset-4 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {locale === "ar" ? "المتجر" : "Storefront"}
              </a>
            </Tooltip>
            <span className="font-mono text-[11px]" dir="ltr">
              v0.1.0
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}
