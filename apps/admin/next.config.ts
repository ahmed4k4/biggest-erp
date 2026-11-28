import type { NextConfig } from "next";

/**
 * Operations console — fully static export, same constraints as the store:
 * no Node server, no server actions, no middleware.
 *
 * The console is intentionally the *softer* surface (see the design tokens:
 * `data-surface="admin"` switches --radius-ui to 10px), but it keeps the same
 * monochrome palette so a manager moving between store and console never
 * re-learns the visual language.
 */
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
  poweredByHeader: false,
  trailingSlash: true,
  images: { unoptimized: true },
  experimental: { optimizePackageImports: ["@biggest/ui"] },
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
