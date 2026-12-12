import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // TL_DIST_DIR lets a second dev server run against this same working tree
  // (Next locks one dev server per distDir). Unset everywhere but a scratch
  // verification run, so the default build output is untouched.
  ...(process.env.TL_DIST_DIR ? { distDir: process.env.TL_DIST_DIR } : {}),
  // PostHog through our own origin (see src/instrumentation-client.ts)
  async rewrites() {
    return [
      { source: '/ingest/static/:path*', destination: 'https://eu-assets.i.posthog.com/static/:path*' },
      { source: '/ingest/:path*', destination: 'https://eu.i.posthog.com/:path*' },
    ];
  },
  skipTrailingSlashRedirect: true,
};

export default nextConfig;
