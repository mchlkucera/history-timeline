import type { MetadataRoute } from 'next';

/* INSTALLABLE. Name and description are layout.tsx's metadata; the colours are
   its viewport themeColor (light ground #E3E8E6) so the splash and the title
   bar match the first frame the app paints. The icons are icon.svg drawn on
   that ground as PNGs (public/icons), plus a maskable one whose mark sits
   inside the 80% safe zone. Offline comes from public/sw.js. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Timeline — a visual atlas of history',
    short_name: 'Timeline',
    description: 'Eleven working ways to see history — real borders, real lineages, one space-time block.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#E3E8E6',
    theme_color: '#E3E8E6',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
