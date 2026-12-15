// SiteTrack v1 transfer. The text envelope can be sent by the OS file picker.
// Only the sender's QR (or its manual transcription) carries the random key.
// Each encrypted block authenticates the header, including the exact total length.
// IV = random 64-bit file prefix + 32-bit block index. Never reuse a key.
const prefix = 'SITETRACK1:';
const headerSize = prefix.length + 16 + 1 + 12 + 1;
const tagSize = 16;
const blockSize = 192 * 1024 - tagSize;
const encodedSize = length => 4 * Math.ceil((length + tagSize) / 3);
const blockChars = encodedSize(blockSize);
const hex = bytes => [...bytes].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase();
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const fromAes = (key, usage) => crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [usage]);

function encode(buffer) {
  const data = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < data.length; i += 8192) text += String.fromCharCode(...data.subarray(i, i + 8192));
  return btoa(text);
}

function decode(text) {
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(text)) throw new Error('damaged');
  const bin = atob(text);
  if (btoa(bin) !== text) throw new Error('damaged');
  const data = new Uint8Array(bin.length);
  for (let i = 0; i < data.length; i++) data[i] = bin.charCodeAt(i);
  return data;
}

function parameters(header, index) {
  const iv = new Uint8Array(12);
  iv.set(bytes(header.slice(prefix.length, prefix.length + 16)));
  new DataView(iv.buffer).setUint32(8, index);
  return { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(header), tagLength: 128 };
}

export async function sealBackup(backup, progress = () => {}) {
  if (!backup.size || backup.size > blockSize * 2 ** 32 || backup.size >= 2 ** 48) throw new Error('size');
  const secret = hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await fromAes(secret, 'encrypt');
  const nonce = hex(crypto.getRandomValues(new Uint8Array(8)));
  const id = nonce.slice(0, 6);
  const header = prefix + nonce + ':' + backup.size.toString(16).toUpperCase().padStart(12, '0') + '\n';
  const parts = [header];
  for (let offset = 0, index = 0; offset < backup.size; offset += blockSize, index++) {
    progress(offset / backup.size);
    const part = await backup.slice(offset, offset + blockSize).arrayBuffer();
    const encrypted = await crypto.subtle.encrypt(parameters(header, index), key, part);
    parts.push(new Blob([encode(encrypted)]));
  }
  progress(1);
  const file = new File(parts, 'SiteTrack-' + id + '.txt', { type: 'text/plain' });
  return { id, file, secret, qr: 'SITETRACK:1:' + id + ':' + secret };
}

export async function inspectTransfer(file) {
  const header = await file.slice(0, headerSize).text();
  const match = /^SITETRACK1:([0-9A-F]{16}):([0-9A-F]{12})\n$/.exec(header);
  if (!match) throw new Error('invalid-file');
  const length = parseInt(match[2], 16);
  const full = Math.floor(length / blockSize);
  const last = length % blockSize;
  if (!length || file.size !== headerSize + full * blockChars + (last ? encodedSize(last) : 0)) {
    throw new Error('damaged');
  }
  return { id: match[1].slice(0, 6), header, length };
}

export function keyFromQr(qr, expectedId) {
  const match = /^SITETRACK:1:([0-9A-F]{6}):([0-9A-F]{32})$/.exec(qr);
  if (!match) throw new Error('invalid-qr');
  if (match[1] !== expectedId) throw new Error('other-qr');
  return match[2];
}

export async function unsealBackup(file, input, progress = () => {}) {
  const secret = input.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[0-9A-F]{32}$/.test(secret)) throw new Error('invalid-key');
  const { header, length } = await inspectTransfer(file);
  const key = await fromAes(secret, 'decrypt');
  const parts = [];
  for (let offset = headerSize, index = 0; offset < file.size; offset += blockChars, index++) {
    progress((offset - headerSize) / (file.size - headerSize));
    const text = await file.slice(offset, offset + blockChars).text();
    const plain = await crypto.subtle.decrypt(parameters(header, index), key, decode(text));
    parts.push(new Blob([plain]));
  }
  progress(1);
  const backup = new Blob(parts, { type: 'application/octet-stream' });
  if (backup.size !== length) throw new Error('damaged');
  return backup;
}
