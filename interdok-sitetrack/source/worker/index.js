// build.mjs supplies the existing offline app as a closed, same-origin file map.
const assets = /* APP_FILES */ {};
export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = Object.hasOwn(assets,path) && assets[path];
    if (!file || !['GET','HEAD'].includes(request.method)) return new Response('Not found',{status:404});
    const [type,encoded] = file;
    const headers = {
      'Content-Type':type, 'X-Content-Type-Options':'nosniff',
      'Cache-Control':'no-cache', 'Referrer-Policy':'no-referrer'
    };
    if (request.method === 'HEAD') return new Response(null,{headers});
    const bytes = atob(encoded);
    const body = new Uint8Array(bytes.length);
    for (let i=0;i<bytes.length;i++) body[i]=bytes.charCodeAt(i);
    return new Response(body,{headers});
  }
};
