// Only one encrypted block per rendezvous. No project names, QR keys or routes
// supplied by a client are used as object keys. All operations except opening a
// fresh empty session require a role-specific random capability.
const prefix = 'sitetrack/v1/';
const joinTime = 180000;
const lifetime = 900000;
const block = 768 * 1024;
const maxSize = 256 * 1024 * 1024;
const appOrigin = 'https://interdok-sitetrack.frederikbj1995.chatgpt.site';
const pagesOrigin = 'https://freddybj95.github.io';
const text = new TextEncoder();
const hex = bytes => Array.from(bytes, v => v.toString(16).padStart(2,'0')).join('').toUpperCase();
const hash = async value => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', text.encode(value))));
const token = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const isToken = value => typeof value === 'string' && /^[A-F0-9]{32}$/.test(value);

function fail(status) {
  throw Object.assign(new Error('transfer'), {status});
}
function info(meta) {
  return {state:meta.state, index:Number(meta.index), size:Number(meta.size), block};
}

async function exchange(bucket, message) {
  const {op, id, key, invite, index, data, size} = message;
  const now = Date.now();
  if (!isToken(key)) fail(403);
  const fingerprint = await hash(key);
  if (op === 'open') {
    if (!isToken(invite) || key === invite || !Number.isSafeInteger(size) || size < 1 || size > maxSize) fail(400);
    // Sorted by creation time. Retire orphaned blocks on subsequent launches.
    const list = await bucket.list({prefix,limit:128});
    const expired = list.objects.filter(o => now - Number(o.key.slice(prefix.length, prefix.length+13)) >= lifetime);
    if (expired.length) await bucket.delete(expired.map(item => item.key));
    if (list.objects.length - expired.length >= 96) fail(429);
    const code = String(now) + token();
    const meta = {state:'waiting', sender:fingerprint, invite:await hash(invite), size:String(size), index:'0'};
    await bucket.put(prefix+code, token(), {customMetadata:meta});
    return {id:code,...info(meta)};
  }
  if (typeof id !== 'string' || !/^\d{13}[A-F0-9]{32}$/.test(id)) fail(400);
  const name = prefix + id;
  const age = now - Number(id.slice(0,13));
  const stored = op === 'read' ? await bucket.get(name) : await bucket.head(name);
  if (!stored) fail(410);
  const meta = stored.customMetadata;
  if (age >= lifetime || (meta.state === 'waiting' && age >= joinTime)) {
    await bucket.delete(name);
    fail(410);
  }
  // Different bytes for each state make the ETag a compare-and-swap guard,
  // including simultaneous scans of one QR. Never overwrite a cancelled room.
  async function replace(changes, payload = token()) {
    const next = {...meta,...changes};
    const written = await bucket.put(name, payload, {
      onlyIf:{etagMatches:stored.etag}, customMetadata:next
    });
    if (!written) fail(409);
    return info(next);
  }
  const sender = meta.sender === fingerprint;
  const receiver = meta.receiver === fingerprint;
  if (op === 'join') {
    if (receiver) return info(meta);
    if (sender || meta.state !== 'waiting' || !isToken(invite) || meta.invite !== await hash(invite)) fail(410);
    return replace({state:'send', receiver:fingerprint, invite:'used'});
  }
  if (!sender && !receiver) fail(403);
  if (op === 'stop') {
    await bucket.delete(name);
    return {state:'closed'};
  }
  if (op === 'poll' && sender) return info(meta);
  const n = Number(meta.index);
  const count = Math.ceil(Number(meta.size)/block);
  if (op === 'write' && sender) {
    // A retry after a lost response must not rewind the receiver.
    if (index < n || (index === n && meta.state === 'ready')) return info(meta);
    if (meta.state !== 'send' || index !== n || typeof data !== 'string' ||
        data.length !== Math.min(block,Number(meta.size)-n*block) ||
        !/^[A-Za-z0-9+/=:\n]+$/.test(data) || (n === 0 && !data.startsWith('SITETRACK1:'))) fail(400);
    return replace({state:'ready'}, data);
  }
  if (op === 'read' && receiver) {
    if (meta.state !== 'ready') {
      await stored.body.cancel();
      return info(meta);
    }
    return {...info(meta), data:await stored.text()};
  }
  if (op === 'ack' && receiver) {
    if (index < n) return info(meta);
    if (meta.state !== 'ready' || index !== n) fail(409);
    return replace({state:n+1 === count ? 'received' : 'send', index:String(n+1)});
  }
  if (op === 'finish' && receiver && (meta.state === 'received' || meta.state === 'done')) {
    return meta.state === 'done' ? info(meta) : replace({state:'done'});
  }
  fail(403);
}

async function transfer(request, env, url) {
  const origin = request.headers.get('Origin');
  const headers = new Headers({'Cache-Control':'no-store', 'Content-Type':'application/json', 'Vary':'Origin'});
  if (!origin || ![url.origin,appOrigin,pagesOrigin].includes(origin)) return new Response(null,{status:403,headers});
  headers.set('Access-Control-Allow-Origin',origin);
  if (request.method === 'OPTIONS') {
    headers.set('Access-Control-Allow-Headers','Content-Type');
    headers.set('Access-Control-Allow-Methods','POST');
    return new Response(null,{status:204,headers});
  }
  try {
    if (request.method !== 'POST' || !request.headers.get('Content-Type')?.startsWith('text/plain')) fail(405);
    const bytes = Number(request.headers.get('Content-Length'));
    if (!request.body || bytes > block+1024) fail(413);
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let length = 0, json = '';
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > block+1024) {
        await reader.cancel();
        fail(413);
      }
      json += decoder.decode(value,{stream:true});
    }
    let message;
    try { message = JSON.parse(json + decoder.decode()); } catch { fail(400); }
    if (!message || typeof message !== 'object') fail(400);
    const result = await exchange(env.BUCKET,message);
    return new Response(JSON.stringify(result),{headers});
  } catch (error) {
    const status = error.message === 'transfer' ? error.status : 503;
    return new Response('{}',{status,headers});
  }
}

// build.mjs supplies the existing offline app as a closed, same-origin file map.
const assets = /* APP_FILES */ {};
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/quick-share') return transfer(request,env,url);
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
