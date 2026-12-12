import posthog from 'posthog-js';
import './sw-register';   // the offline/installable layer (public/sw.js); production only

/* PostHog, EU cloud, organization "History Timeline". The project token is a
   public write-only key, but it still comes from the environment
   (NEXT_PUBLIC_POSTHOG_KEY, set in Vercel) rather than from the code, so a
   local build without it sends nothing. Events go through our own /ingest
   rewrite (next.config.ts) so ad blockers that block posthog.com don't drop them. */
const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
if (key) {
  posthog.init(key, {
    api_host: '/ingest',
    ui_host: 'https://eu.posthog.com',
    defaults: '2026-08-30',          // pageviews on history changes (the app writes ?v=&y= as you move)
    person_profiles: 'identified_only',
  });
}
