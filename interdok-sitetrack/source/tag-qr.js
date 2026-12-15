import { MAX_IMPORT_BYTES, parseTagExport, SiteTrackError } from './storage.js?v=12';

// InterDok displays IDT1:<sha256>:<part>:<total>:<data> in a loop.
// The hash covers the complete gzip stream. It identifies the list across
// scans and detects damaged data, but does not authenticate the sender.
const framePattern = /^IDT1:([0-9a-f]{64}):([1-9]\d{0,2}):([1-9]\d{0,2}):([A-Za-z0-9_-]{1,600})$/;

export class TagQr {
  #parts = new Map();
  #hash;
  #total;

  get count() { return this.#parts.size; }
  get total() { return this.#total; }

  add(code) {
    const match = framePattern.exec(code);
    if (!match) throw new Error('invalid-frame');
    const [, hash, number, length, payload] = match;
    const part = Number(number), total = Number(length);
    if (total > 240 || part > total || (part < total && payload.length !== 600)
        || payload.length % 4 === 1) throw new Error('invalid-frame');
    if (this.count && (this.#hash !== hash || this.total !== total)) throw new Error('different-list');
    if (this.#parts.has(part) && this.#parts.get(part) !== payload) throw new Error('invalid-frame');

    this.#hash = hash;
    this.#total = total;
    this.#parts.set(part, payload);
  }

  async tags() {
    if (!this.count || this.count !== this.total) throw new Error('incomplete');
    if (!globalThis.DecompressionStream) throw new Error('no-gzip');
    const encoded = Array.from({ length: this.total }, (_, i) => this.#parts.get(i + 1)).join('');
    const bytes = Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== this.#hash) {
      throw new Error('damaged');
    }

    // Reject oversized data as it is inflated, before building a string or parsing JSON.
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder('utf-8', {fatal:true});
    let size = 0, text = '';
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMPORT_BYTES) {
        await reader.cancel();
        throw new SiteTrackError('file-too-large');
      }
      text += decoder.decode(value, {stream:true});
    }
    return parseTagExport(text + decoder.decode());
  }
}
