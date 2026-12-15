import { copyFile, mkdir, readFile, writeFile, rm } from 'node:fs/promises';

const files = [
  'i18n.js', 'index.html', 'styles.css', 'app.js', 'storage.js', 'drawing.js', 'sw.js', 'app.webmanifest',
  'photos.js', 'combine.js', 'team.js', 'sharing.js', 'quick.js', 'transfer.js', 'vendor/qr.js', 'vendor/qr-decode.js', 'vendor/qr-LICENSE.txt',
  'startup.css', 'startup.js', 'startup-sitetrack.webp', 'icons/bechgate-mark.png', 'icons/sitetrack-192-v2.png',
  'icons/sitetrack-512-v2.png', 'icons/sitetrack-maskable-512-v2.png', 'icons/sitetrack-apple-v2.png'
];

const dist = new URL('./dist/', import.meta.url);
const hosting = new URL('./.openai/hosting.json', import.meta.url);
const config = await readFile(hosting,'utf8').then(JSON.parse, error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

// Keep each host's existing install ID when switching languages.
const manifest = JSON.parse(await readFile(new URL('./app.webmanifest',import.meta.url),'utf8'));
const norwegian = Buffer.from(JSON.stringify({...manifest, lang:'nb',
  description:'Finn inngangs- og utgangstagger og registrer plasseringen på en runde i anlegget.'}));
if (!config || config.static) {
  // GitHub Pages also serves the offline client on its own origin.
  await mkdir(new URL('vendor/', dist), { recursive: true });
  await mkdir(new URL('icons/', dist), { recursive: true });
  await writeFile(new URL('app.nb.webmanifest',dist),norwegian);
  await Promise.all(files.map(file => copyFile(new URL(file, import.meta.url), new URL(file, dist))));
} else {
  const types = {
    html:'text/html; charset=utf-8', css:'text/css; charset=utf-8', js:'text/javascript; charset=utf-8',
    webmanifest:'application/manifest+json', png:'image/png', webp:'image/webp', txt:'text/plain'
  };
  const assets = {'/app.nb.webmanifest':[types.webmanifest,norwegian.toString('base64')]};
  for (const file of files) {
    const data = await readFile(new URL(file, import.meta.url));
    assets['/'+file] = [types[file.split('.').at(-1)], data.toString('base64')];
  }
  const source = await readFile(new URL('./worker/index.js',import.meta.url),'utf8');
  const built = source.replace('/* APP_FILES */ {}', () => JSON.stringify(assets));
  if (source === built) throw new Error('Missing asset map');
  await rm(dist,{recursive:true,force:true});
  await mkdir(new URL('server/',dist),{recursive:true});
  await mkdir(new URL('.openai/',dist),{recursive:true});
  await writeFile(new URL('server/index.js',dist),built);
  await copyFile(hosting,new URL('.openai/hosting.json',dist));
}
