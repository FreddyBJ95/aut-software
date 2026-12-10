// The two encoded assets add at most about 342 KiB to a test plan's JSON.
const imageLimits = new Map([
  ['logo', { width: 600, height: 300, bytes: 160 * 1024 }],
  ['signature', { width: 512, height: 192, bytes: 96 * 1024 }]
]);
const maxUploadBytes = 12 * 1024 * 1024;
const pngPrefix = 'data:image/png;base64,';
const pngHeader = '\x89PNG\r\n\x1a\n';

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return crc;
});

function uint32(binary, offset) {
  return binary.charCodeAt(offset) * 0x1000000 + binary.charCodeAt(offset + 1) * 0x10000 +
    binary.charCodeAt(offset + 2) * 0x100 + binary.charCodeAt(offset + 3);
}

function validChunkChecksum(binary, start, end) {
  let crc = 0xffffffff;
  for (let index = start; index < end; index += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ binary.charCodeAt(index)) & 0xff];
  }
  return ((crc ^ 0xffffffff) >>> 0) === uint32(binary, end);
}

// Check a bounded raster container without decoding image pixels during JSON import.
export function isReportImage(value, kind) {
  const limit = imageLimits.get(kind);
  if (!limit || typeof value !== 'string' || !value.startsWith(pngPrefix) ||
      value.length > pngPrefix.length + 4 * Math.ceil(limit.bytes / 3)) return false;

  const base64 = value.slice(pngPrefix.length);
  if (base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(base64)) return false;
  const binary = atob(base64);
  if (binary.length < 45 || binary.length > limit.bytes || !binary.startsWith(pngHeader) ||
      uint32(binary, 8) !== 13 || binary.slice(12, 16) !== 'IHDR') return false;
  const width = uint32(binary, 16);
  const height = uint32(binary, 20);
  if (width < 1 || height < 1 || width > limit.width || height > limit.height) return false;

  let hasPixels = false;
  for (let offset = 8; offset + 12 <= binary.length;) {
    const length = uint32(binary, offset);
    const next = offset + 12 + length;
    if (next > binary.length || !validChunkChecksum(binary, offset + 4, next - 4)) return false;
    const type = binary.slice(offset + 4, offset + 8);
    if (type === 'acTL') return false;
    if (type === 'IDAT' && length > 0) hasPixels = true;
    if (type === 'IEND') return hasPixels && length === 0 && next === binary.length;
    offset = next;
  }
  return false;
}

function readImageType(bytes) {
  const header = String.fromCharCode(...bytes);
  if (header.startsWith(pngHeader)) return 'image/png';
  if (header.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') return 'image/webp';
  throw new TypeError('Choose a PNG, JPEG or WebP image.');
}

export async function normalizeReportImage(file, kind = 'logo') {
  const limit = imageLimits.get(kind);
  if (!limit || !file || file.size < 12 || file.size > maxUploadBytes) {
    throw new TypeError('Choose an image of up to 12 MiB.');
  }

  const mimeType = readImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const objectUrl = URL.createObjectURL(new Blob([file], { type: mimeType }));
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const { naturalWidth, naturalHeight } = image;
    if (!naturalWidth || !naturalHeight || naturalWidth * naturalHeight > 40_000_000) {
      throw new TypeError('Image dimensions are too large.');
    }

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new TypeError('Image conversion is unavailable.');
    let scale = Math.min(1, limit.width / naturalWidth, limit.height / naturalHeight);
    for (let attempt = 0; attempt < 9; attempt += 1) {
      canvas.width = Math.max(1, Math.floor(naturalWidth * scale));
      canvas.height = Math.max(1, Math.floor(naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const result = canvas.toDataURL('image/png');
      if (isReportImage(result, kind)) return result;
      scale *= 0.8;
    }
    throw new TypeError('The image could not be reduced to the report size.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
