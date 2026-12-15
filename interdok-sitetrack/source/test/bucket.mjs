// Minimal conditional object storage for Worker tests.
export class TestBucket {
  objects = new Map();
  async list({prefix,limit}) {
    return {objects:[...this.objects.keys()].filter(k=>k.startsWith(prefix)).sort().slice(0,limit).map(key=>({key}))};
  }
  async put(key,data,{onlyIf,customMetadata}) {
    const bytes = new TextEncoder().encode(data);
    const etag = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('-');
    if (onlyIf && this.objects.get(key)?.etag !== onlyIf.etagMatches) return null;
    const object = {key,data,customMetadata,etag};
    this.objects.set(key,object);
    return object;
  }
  async get(key) {
    const object = this.objects.get(key);
    return object && {...object, body:{cancel() {}},text:async()=>object.data};
  }
  async head(key) { return this.objects.get(key); }
  async delete(keys) { for (const key of [keys].flat()) this.objects.delete(key); }
}
