import { copyFile, mkdir } from 'node:fs/promises';

const files = [
  'index.html', 'styles.css', 'app.js', 'storage.js', 'drawing.js', 'sw.js', 'app.webmanifest',
  'sharing.js', 'transfer.js', 'vendor/qr.js', 'vendor/qr-decode.js', 'vendor/qr-LICENSE.txt',
  'startup.css', 'startup.js', 'startup-sitetrack.webp', 'icons/bechgate-mark.png', 'icons/sitetrack-192-v2.png',
  'icons/sitetrack-512-v2.png', 'icons/sitetrack-maskable-512-v2.png', 'icons/sitetrack-apple-v2.png'
];

const dist = new URL('./dist/', import.meta.url);
await mkdir(new URL('vendor/', dist), { recursive: true });
await mkdir(new URL('icons/', dist), { recursive: true });
await Promise.all(files.map(file => copyFile(new URL(file, import.meta.url), new URL(file, dist))));
