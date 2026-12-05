"use client";

import { Suspense, useEffect, useState } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { ArrowRight, Button, Card, CardBody, Input, Wordmark } from "@biggest/ui";

import { useLocale, useT } from "@biggest/i18n";

import { ApiError, login, readSession } from "@/lib/api";
import { safeNext } from "@/lib/safe-next";

/**
 * Sign in.
 *
 * The credentials are the ones the POS uses: an employee's phone and PIN, checked by
 * `POST /v1/auth/login`, which returns a short-lived access token. The admin keeps
 * **only** that token (see `lib/api.ts`), so a console left open on a shared machine
 * stops working on its own.
 *
 * ## Why the form redirects to `?next=`
 *
 * A deep link to `/sales` while signed out sends the operator to `/login/?next=%2Fsales`
 * and back to where they were, instead of dropping them on the dashboard to start
 * over. `next` is validated to be a path on this origin — an open redirect is a
 * phishing primitive, and this form would be a perfect weapon for it.
 *
 * ## Why the Suspense boundary
 *
 * A static export prerenders this page, and `useSearchParams()` needs a boundary:
 * without one Next refuses to export the route, because there is no request to read
 * `next` from at build time. The fallback is the same frame with an empty form.
 */
export default function LoginPage() {
  return (
    <Suspense fallback={<LoginFrame />}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const t = useT();
  const { locale } = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const ar = locale === "ar";

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Already signed in? Go straight through — a second login would only replace a
  // perfectly good token.
  useEffect(() => {
    if (readSession()) router.replace(safeNext(params.get("next")));
  }, [router, params]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(phone.trim(), pin);
      router.replace(safeNext(params.get("next")));
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : ar ? "تعذّر تسجيل الدخول." : "Could not sign in.",
      );
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden border-e border-line bg-ink-950 p-10 text-paper lg:flex lg:flex-col lg:justify-between">
        <span className="bg-hatch absolute inset-0 opacity-15" aria-hidden="true" />
        <div className="relative">
          <Wordmark size="md" tone="light" className="items-start" />
        </div>
        <div className="relative">
          <p className="font-display text-[clamp(2.4rem,4.6vw,4rem)] uppercase leading-[0.88] text-paper">
            {ar ? (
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
        </div>
        <p className="relative font-mono text-[11px] uppercase tracking-wide-label text-paper/40">
          Cairo · Giza · Alexandria · Mansoura
        </p>
      </aside>

      <main id="main" className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Wordmark size="sm" withTagline={false} className="items-start" />
          </div>

          <h1 className="text-h2 font-semibold tracking-tight text-fg">{t.admin.loginTitle}</h1>
          <p className="mt-2 text-small text-muted">
            {ar ? "رقم الموبايل والرقم السري." : "Your phone number and PIN."}
          </p>

          <Card className="mt-6">
            <CardBody className="p-5">
              <form className="flex flex-col gap-4" onSubmit={submit}>
                <Input
                  label={ar ? "الموبايل" : "Phone"}
                  type="tel"
                  name="phone"
                  autoComplete="username"
                  inputMode="tel"
                  placeholder="+201000000000"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  dir="ltr"
                  data-testid="login-phone"
                />
                <Input
                  label={ar ? "الرقم السري" : "PIN"}
                  type="password"
                  name="pin"
                  autoComplete="current-password"
                  inputMode="numeric"
                  placeholder="••••"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  dir="ltr"
                  data-testid="login-pin"
                />

                {error ? (
                  <p role="alert" className="text-small text-danger" data-testid="login-error">
                    {error}
                  </p>
                ) : null}

                <Button
                  type="submit"
                  variant="solid"
                  size="md"
                  block
                  disabled={busy || !phone || !pin}
                  data-testid="login-submit"
                >
                  {busy ? "…" : t.admin.loginSubmit}
                  <ArrowRight className="size-4" />
                </Button>
              </form>
            </CardBody>
          </Card>

          <p className="mt-4 text-caption text-muted">
            {ar
              ? "نفس بيانات دخول الكاشير على جهاز الفرع."
              : "The same credentials you use on the till."}
          </p>
        </div>
      </main>
    </div>
  );
}

/**
 * The prerender fallback: the same layout, without the parts that need a browser.
 *
 * It is deliberately the real frame rather than a spinner — the export is what a
 * visitor sees for the first instant, and a flash of "loading" on a login screen
 * reads as a broken app.
 */
function LoginFrame() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-sm">
        <Wordmark size="sm" withTagline={false} className="items-start" />
        <p className="mt-6 text-small text-muted">…</p>
      </div>
    </div>
  );
}
