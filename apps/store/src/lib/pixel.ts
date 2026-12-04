/**
 * Meta Pixel.
 *
 * ## Design
 *
 * The pixel script is loaded by `layout.tsx` only when
 * `NEXT_PUBLIC_META_PIXEL_ID` is set, so a development build makes no network
 * request to Meta and ships no third-party script. Every helper here is a no-op
 * when the pixel is absent, which means feature code never has to check.
 *
 * ## Why `fbq` is looked up on `window` each call
 *
 * The script may load after the first React render (it is `afterInteractive`), and
 * a captured reference would stay `undefined`. Reading it at call time also makes
 * the functions safe during SSR, where `window` does not exist.
 */

type Fbq = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

function fbq(): Fbq | null {
  if (typeof window === "undefined") return null;
  return window.fbq ?? null;
}

export interface PixelEventPayload {
  content_ids?: string[];
  content_name?: string;
  content_type?: string;
  value?: number;
  currency?: string;
  contents?: { id: string; quantity: number }[];
  num_items?: number;
  [key: string]: unknown;
}

/** Standard event: a page was viewed. */
export function trackPageView(): void {
  fbq()?.("track", "PageView");
}

export function trackViewContent(payload: PixelEventPayload): void {
  fbq()?.("track", "ViewContent", payload);
}

export function trackAddToCart(payload: PixelEventPayload): void {
  fbq()?.("track", "AddToCart", payload);
}

export function trackInitiateCheckout(payload: PixelEventPayload): void {
  fbq()?.("track", "InitiateCheckout", payload);
}

export function trackPurchase(payload: PixelEventPayload): void {
  fbq()?.("track", "Purchase", payload);
}
