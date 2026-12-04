"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect } from "react";
import { trackPageView } from "@/lib/pixel";

/**
 * Meta Pixel, loaded once in the root layout.
 *
 * ## What is deliberately conditional
 *
 * The script is injected only when `NEXT_PUBLIC_META_PIXEL_ID` is set. A development
 * build therefore makes no request to Meta and ships no third-party JavaScript; the
 * helpers in `lib/pixel.ts` are no-ops when `window.fbq` is absent.
 *
 * ## Why `PageView` fires here and not in the snippet
 *
 * The standard snippet reports the first page only. This app is a client-side
 * router, so every navigation after that is a new page from the shoper's point of
 * view — and the pixel would otherwise report one view per full load.
 */
const PIXEL_ID = process.env.NEXT_PUBLIC_META_PIXEL_ID;

export function MetaPixel() {
  const pathname = usePathname();

  useEffect(() => {
    if (!PIXEL_ID) return;
    trackPageView();
  }, [pathname]);

  if (!PIXEL_ID) return null;

  return (
    <Script id="meta-pixel" strategy="afterInteractive">
      {`
        !function(f,b,e,v,n,t,s)
        {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};
        if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
        n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t,s)}(window,document,'script',
        'https://connect.facebook.net/en_US/fbevents.js');
        fbq('init','${PIXEL_ID}');
      `}
    </Script>
  );
}
