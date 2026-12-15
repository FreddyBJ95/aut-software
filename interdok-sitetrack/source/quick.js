// QR is scanned in SiteTrack. The envelope decryption key never goes on the wire.
// Client and server share only capabilities for rendezvous, not the file key.
const endpoint = globalThis.location?.hostname === 'freddybj95.github.io'
  ? 'https://interdok-sitetrack.frederikbj1995.chatgpt.site/api/quick-share'
  : '/api/quick-share';
const token = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  v => v.toString(16).padStart(2,'0')).join('').toUpperCase();
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const limit = 256 * 1024 * 1024;
function check(signal) {
  if (signal.aborted) throw new Error('cancelled');
}

export function parseCode(qr) {
  const match = /^ST2:(\d{13}[0-9A-F]{32}):([0-9A-F]{32}):([0-9A-F]{32})$/.exec(qr);
  if (!match) throw new Error('invalid-qr');
  return {id:match[1], invite:match[2], secret:match[3]};
}

async function post(message, signal) {
  for (let retry=0; ; retry++) {
    check(signal);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel, {once:true});
    const timeout = setTimeout(cancel, 14000);
    try {
      const response = await fetch(endpoint, {
        method:'POST', cache:'no-store', redirect:'error', credentials:'omit',
        headers:{'Content-Type':'text/plain'}, body:JSON.stringify(message), signal:controller.signal
      });
      if ([403,410].includes(response.status)) throw new Error('expired');
      if (response.status === 429) throw new Error('busy');
      if (!response.ok) throw new Error('network');
      const value = await response.json();
      if (!value?.state) throw new Error('network');
      check(signal);
      return value;
    } catch (error) {
      check(signal);
      if (['expired','busy'].includes(error.message) || retry >= 2 || message.op === 'open') throw error;
    } finally {
      signal.removeEventListener('abort', cancel);
      clearTimeout(timeout);
    }
    await wait(500 * (retry + 1));
  }
}

function stop(id,key) {
  // Closing either dialog revokes access, even if the other phone is polling.
  return fetch(endpoint, {
    method:'POST', cache:'no-store', credentials:'omit', redirect:'error', keepalive:true,
    headers:{'Content-Type':'text/plain'}, body:JSON.stringify({op:'stop',id,key})
  }).catch(() => {});
}

export async function sendQuick(packet, signal, showCode, progress) {
  const key = token(), invite = token(), file = packet.file;
  if (file.size > limit) throw new Error('too-large');
  const {id,block} = await post({op:'open',key,invite,size:file.size},signal);
  if (!/^\d{13}[0-9A-F]{32}$/.test(id) || !Number.isInteger(block) || block <= 0) throw new Error('network');
  try {
    showCode('ST2:' + id + ':' + invite + ':' + packet.secret);
    const start = Date.now();
    let paired = false;
    while (true) {
      check(signal);
      if (Date.now()-start > (paired ? 900000 : 180000)) throw new Error('expired');
      const state = await post({op:'poll',id,key},signal);
      if (state.state === 'done') return;
      if (state.state === 'waiting') {
        await wait(1100);
        continue;
      }
      paired = true;
      const offset = state.index * block;
      progress(Math.min(1,offset/file.size));
      if (state.state === 'send') {
        const data = await file.slice(offset,offset+block).text();
        await post({op:'write',id,key,index:state.index,data},signal);
      } else {
        await wait(350);
      }
    }
  } finally {
    await stop(id,key);
  }
}

export async function receiveQuick(qr, signal, progress, save) {
  const {id,invite,secret} = parseCode(qr);
  const key = token();
  const {size,block} = await post({op:'join',id,key,invite},signal);
  let saved = false;
  try {
    if (!Number.isInteger(size) || size <= 0 || size > limit || !Number.isInteger(block) || block <= 0) {
      throw new Error('damaged');
    }
    const parts = [];
    let last = Date.now();
    while (parts.length * block < size) {
      if (Date.now()-last > 60000) throw new Error('expired');
      const state = await post({op:'read',id,key},signal);
      if (state.state === 'send') {
        await wait(400);
        continue;
      }
      if (state.state !== 'ready' || state.index !== parts.length || typeof state.data !== 'string' ||
          state.data.length !== Math.min(block,size-parts.length*block)) throw new Error('damaged');
      parts.push(new Blob([state.data]));
      await post({op:'ack',id,key,index:state.index},signal);
      last = Date.now();
      progress(Math.min(1,parts.length*block/size));
    }
    check(signal);
    const file = new Blob(parts,{type:'text/plain'});
    if (file.size !== size) throw new Error('damaged');
    const result = await save(file,secret);
    saved = true;
    // A lost final acknowledgement must never cause a second local import.
    await post({op:'finish',id,key},signal).catch(() => {});
    return result;
  } finally {
    if (!saved) await stop(id,key);
  }
}
