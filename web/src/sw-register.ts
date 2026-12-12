/* The service worker (public/sw.js), production builds only. Its URL carries the
   build (NEXT_PUBLIC_SW_VERSION, next.config.ts), so each deploy installs a new
   worker that clears the previous one's caches. Registered after `load`, so it
   never competes with the first paint for the network.

   In development a worker left over from a `next start` on the same origin would
   serve stale chunks to `next dev`, so dev unregisters instead. */
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (process.env.NODE_ENV === 'production') {
    const register = () => {
      const v = process.env.NEXT_PUBLIC_SW_VERSION || 'dev';
      navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(v)}`, { scope: '/', updateViaCache: 'none' })
        .catch(() => { /* no worker is a slower app, not a broken one */ });
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  } else {
    navigator.serviceWorker.getRegistrations()
      .then(rs => rs.forEach(r => r.unregister()))
      .catch(() => {});
  }
}
