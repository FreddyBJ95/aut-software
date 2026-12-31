const prefix='nytaar-fjorden-',key=prefix+'v7'
const assets=['./','./index.html','./manifest.webmanifest','./192.png','./512.png','./dyr.webp']
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(key)
 await cache.addAll(assets.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})))
 await self.skipWaiting()
})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==key).map(k=>caches.delete(k)))
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 const req=e.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return
 const url=new URL(req.url)
 url.search=''
 if(!assets.some(p=>new URL(p,self.registration.scope).href===url.href))return
 e.respondWith((async()=>{
  const cache=await caches.open(key)
  const cached=await cache.match(url.href)
  if(req.mode!=='navigate'&&cached)return cached
  try{
   const response=await fetch(req)
   if(response.ok||!cached)return response
  }catch(err){if(!cached)throw err}
  return cached
 })())
})
