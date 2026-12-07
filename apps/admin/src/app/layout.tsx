import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/lib/fonts";
import { dirAttributes, DEFAULT_LOCALE } from "@biggest/i18n";
import { ToastProvider, TooltipProvider } from "@biggest/ui";
import { AdminShellProvider } from "@/components/admin-shell-provider";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import "./globals.css";

const locale = DEFAULT_LOCALE;
const attrs = dirAttributes(locale);

export const metadata: Metadata = {
  title: { default: "بيجست — لوحة التشغيل", template: "%s — لوحة بيجست" },
  description: "لوحة تشغيل بيجست: المخزون، المبيعات، الفروع، والتقارير.",
  applicationName: "BIGGEST Console",
  // The console is internal: keep it out of search engines.
  robots: { index: false, follow: false },
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F1E8" },
    { media: "(prefers-color-scheme: dark)", color: "#08080A" },
  ],
  colorScheme: "light dark",
};

const themeScript = `try{var t=localStorage.getItem("biggest.admin.theme")||"light";var d=t==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):t;document.documentElement.dataset.theme=d;var l=localStorage.getItem("biggest.admin.locale");if(l==="en"){document.documentElement.lang="en";document.documentElement.dir="ltr";document.documentElement.dataset.locale="en";}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang={attrs.lang}
      dir={attrs.dir}
      data-locale={attrs["data-locale"]}
      data-surface="admin"
      className={fontVariables}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh bg-bg font-sans text-body text-fg antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-200 focus:rounded-(--radius-ui-sm) focus:border focus:border-fg focus:bg-bg focus:px-4 focus:py-3 focus:text-small focus:font-medium focus:text-fg"
        >
          انتقل إلى المحتوى
        </a>
        <AdminShellProvider>
          <AdminQueryProvider>
            <TooltipProvider>
              <ToastProvider>{children}</ToastProvider>
            </TooltipProvider>
          </AdminQueryProvider>
        </AdminShellProvider>
      </body>
    </html>
  );
}
