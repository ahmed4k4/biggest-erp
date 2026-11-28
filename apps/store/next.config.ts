import type { NextConfig } from "next";

/**
 * Storefront — a fully static export.
 *
 * `output: "export"` means: no Node server, no server actions, no middleware,
 * no ISR. Everything is prerendered to HTML at build time and served from any
 * CDN or S3 bucket. All dynamic behaviour (theme, cart, language switch) is
 * client-side and talks to the API Worker directly.
 */
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  poweredByHeader: false,
  trailingSlash: true,
  images: {
    // next/image optimization needs a server; a static export must use
    // `unoptimized` (we pre-size our own assets instead).
    unoptimized: true,
  },
  experimental: {
    optimizePackageImports: ["@biggest/ui"],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
