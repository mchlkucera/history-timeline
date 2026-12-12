import type { NextConfig } from "next";

// One id per build, carried in the service worker's URL (src/sw-register.ts) so a
// deploy replaces the worker and its caches. The commit on Vercel, a timestamp
// for a local build.
const SW_VERSION = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || Date.now().toString(36);

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_SW_VERSION: SW_VERSION },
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
  async headers() {
    return [
      // DATA FILES. Their names carry no hash (render/* fetch fixed paths), so
      // they cannot be immutable; the default max-age=0 made every visit
      // re-check 7-13 of them over a phone network. An hour fresh, a day
      // servable-while-revalidating: a deploy's new data reaches a returning
      // reader within the hour without the service worker, and on the next
      // load with it (sw.js revalidates past the HTTP cache).
      { source: '/data/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' }] },
      // The worker itself is always re-checked, so a deploy is picked up at once.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    ];
  },
};

export default nextConfig;
