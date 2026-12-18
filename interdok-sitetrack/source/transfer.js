// Read-only support for encrypted SiteTrack text files exported before v19.
const prefix = 'SITETRACK1:';
const headerSize = prefix.length + 16 + 1 + 12 + 1;
const tagSize = 16;
const blockSize = 192 * 1024 - tagSize;
const encodedSize = length => 4 * Math.ceil((length + tagSize) / 3);
const blockChars = encodedSize(blockSize);
const bytes = value => Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
const fromAes = key => crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, ['decrypt']);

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

export async function unsealBackup(file, input, progress = () => {}) {
  const secret = input.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[0-9A-F]{32}$/.test(secret)) throw new Error('invalid-key');
  const { header, length } = await inspectTransfer(file);
  const key = await fromAes(secret);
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
