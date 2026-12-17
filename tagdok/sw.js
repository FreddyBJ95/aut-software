const CACHE='tagdok-v1-20261217-c';
const paths=['./','./index.html','./manifest.webmanifest','./tagdok.css','./reports.css','./app.js','./reports.js','./assets/pdf-lib.min.js','./pdf-export.js','./excel.js','./store.js','./assets/zip.js','./assets/icons.js','./assets/pdf.min.mjs','./assets/pdf.worker.min.mjs','./assets/icon-192.png','./assets/icon-512.png','./assets/icon-mask.png'];
const urls=new Set(paths.map(p=>new URL(p,self.registration.scope).href));
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const c=await caches.open(CACHE);
 await Promise.all([...urls].map(async url=>{
 const r=await fetch(url,{cache:'reload',credentials:'same-origin'});
 if(!r.ok||r.redirected||(!url.endsWith('/')&&!url.endsWith('html')&&r.headers.get('content-type')?.includes('text/html')))throw Error('File unavailable');
 await c.put(url,r)
 }));
 await self.skipWaiting()
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{await Promise.all((await caches.keys()).filter(k=>k.startsWith('tagdok-v1-')&&k!==CACHE).map(k=>caches.delete(k)));await self.clients.claim()})()));
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET')return;
 const url=new URL(e.request.url);url.search='';url.hash='';
 if(!urls.has(url.href))return;
 e.respondWith(caches.open(CACHE).then(async c=>(await c.match(url.href))||fetch(e.request)))
});
