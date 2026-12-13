import { copyFile, mkdir } from 'node:fs/promises';

const files = [
  'index.html', 'styles.css', 'app.js', 'storage.js', 'sw.js', 'app.webmanifest',
  'startup.css', 'startup.js', 'icons/bechgate-mark.png', 'icons/sitetrack-192.png',
  'icons/sitetrack-512.png', 'icons/sitetrack-maskable-512.png', 'icons/sitetrack-apple.png'
];

const dist = new URL('./dist/', import.meta.url);
await mkdir(new URL('icons/', dist), { recursive: true });
await Promise.all(files.map(file => copyFile(new URL(file, import.meta.url), new URL(file, dist))));
