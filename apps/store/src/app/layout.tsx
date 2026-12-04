import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/lib/fonts";
import { dirAttributes, DEFAULT_LOCALE } from "@biggest/i18n";
import { ToastProvider, TooltipProvider } from "@biggest/ui";
import { ShellProvider } from "@/components/shell-provider";
import { MetaPixel } from "@/components/meta-pixel";
import "./globals.css";

const locale = DEFAULT_LOCALE; // Arabic-first. Static export => one prerendered shell.
const attrs = dirAttributes(locale);

export const metadata: Metadata = {
  title: {
    default: "بيجست — مجموعة أزياء الرجال",
    template: "%s — بيجست",
  },
  description:
    "دار أزياء رجالية مصرية. بدل رسمية وقمصان وجاكيتات وإكسسوارات في فروع القاهرة والجيزة والإسكندرية والمنصورة.",
  applicationName: "BIGGEST",
  icons: {
    icon: [{ url: "/favicon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/favicon.svg" }],
  },
  keywords: ["أزياء رجالية", "بدل", "قمصان", "مصر", "men's wear", "tailoring", "Egypt"],
  openGraph: {
    type: "website",
    locale: "ar_EG",
    siteName: "BIGGEST",
    title: "بيجست — مجموعة أزياء الرجال",
    description: "دار أزياء رجالية مصرية: بدل رسمية، قمصان، جاكيتات وإكسسوارات.",
  },
  robots: { index: true, follow: true },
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

/**
 * Applied before first paint so the saved theme never flashes.
 * Kept inline and tiny; it only reads one localStorage key.
 */
const themeScript = `try{var t=localStorage.getItem("biggest.theme")||"light";var d=t==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):t;document.documentElement.dataset.theme=d;var l=localStorage.getItem("biggest.locale");if(l==="en"){document.documentElement.lang="en";document.documentElement.dir="ltr";document.documentElement.dataset.locale="en";}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang={attrs.lang}
      dir={attrs.dir}
      data-locale={attrs["data-locale"]}
      data-surface="store"
      className={fontVariables}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-dvh bg-bg font-sans text-body text-fg antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-200 focus:border focus:border-fg focus:bg-bg focus:px-4 focus:py-3 focus:text-small focus:font-medium focus:text-fg"
        >
          انتقل إلى المحتوى
        </a>
        <ShellProvider>
          <TooltipProvider>
            <ToastProvider>{children}</ToastProvider>
          </TooltipProvider>
        </ShellProvider>
        <MetaPixel />
      </body>
    </html>
  );
}
