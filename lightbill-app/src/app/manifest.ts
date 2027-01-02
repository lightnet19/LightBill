import type { MetadataRoute } from 'next';

/** Lets staff add the app to a phone's home screen, where it opens without the browser's bars. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Light.Bill',
    short_name: 'Light.Bill',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#0f1117',
    theme_color: '#0f1629',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
