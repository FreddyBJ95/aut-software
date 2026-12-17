/* Local project storage. A project and its list entry always change in one transaction. */
(() => {
  'use strict';
  const MiB = 1024 * 1024;
  const maxZip = 512 * MiB, maxManifest = 48 * MiB, maxFiles = 16000;
  const types = new Map([
    ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/webp', 'webp'], ['application/pdf', 'pdf']
  ]);
  const fail = (message, code = 'INVALID') => Object.assign(new Error(message), {code});
  function check(ok, message = 'Ugyldige prosjektdata. Kontroller sikkerhetskopien.') {
    if (!ok) throw fail(message);
  }
  const isRecord = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
  function text(s, max = 65536) {
    check(typeof s === 'string' && s.length <= max, 'Ugyldig tekst eller et for langt felt.');
    return s;
  }
  function key(id) {
    check(typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) &&
      !['__proto__', 'prototype', 'constructor'].includes(id), 'Ugyldig intern ID i prosjektet.');
    return id;
  }
  function point(v) {
    check(isRecord(v) && [v.x,v.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1) &&
      Number.isSafeInteger(v.page) && v.page >= 1, 'Ugyldig posisjon på tegningen.');
    return {x:v.x, y:v.y, page:v.page};
  }
  const pathFor = a => 'vedlegg/' + a.id + '.' + types.get(a.mime);
  // Rebuild the known schema rather than serializing derived UI state or accepting arbitrary keys.
  function snapshot(data, fromZip = false) {
    check(isRecord(data) && Array.isArray(data.rows) && Array.isArray(data.assets ?? []));
    const p = {
      id:key(data.id), name:text(data.name,1024), filename:text(data.filename ?? '',1024),
      sheet:text(data.sheet ?? '',1024), updated:data.updated ?? 0, rows:[], assets:[], marks:{}
    };
    check(p.name.trim() && Number.isSafeInteger(p.updated) && p.updated >= 0);
    const byRow = new Map(), byFile = new Map(), cabinets = new Set();
    for (const r of data.rows) {
      check(isRecord(r) && !byRow.has(key(r.id)) && Number.isSafeInteger(r.row) && r.row > 0 &&
        Array.isArray(r.fields) && r.fields.length === 7, 'Ugyldig eller gjentatt rad i prosjektet.');
      const row = {id:r.id, row:r.row, fields:r.fields.map(f => text(f))};
      if (r.manual === true) row.manual = true;
      p.rows.push(row);
      byRow.set(row.id,row);
      cabinets.add(row.fields[0]);
    }
    for (const a of data.assets ?? []) {
      check(isRecord(a) && !byFile.has(key(a.id)) && ['photo','tag','cab'].includes(a.kind),
        'Ugyldig eller gjentatt vedlegg.');
      check(a.kind === 'cab' ? cabinets.has(a.owner) && a.owner.trim() : byRow.has(a.owner),
        'Et vedlegg mangler tilhørende skap eller tag.');
      const asset = {
        id:a.id, owner:a.owner, kind:a.kind, num:text(a.num ?? ''), caption:text(a.caption ?? ''),
        name:text(a.name ?? '',1024), mime:text(a.mime ?? '',100), blob:a.blob ?? null
      };
      if (a.box != null) asset.box = point(a.box);
      if (asset.blob === null) {
        check(asset.kind !== 'photo' && asset.num.trim() && !asset.mime,
          'En tegning uten fil må ha et tegningsnummer.');
      } else {
        check(types.has(asset.mime) && !(asset.kind === 'photo' && asset.mime === 'application/pdf'),
          'Bare JPG, PNG, WebP og PDF støttes. Et tagbilde må være en bildefil.');
        check(fromZip ? asset.blob === pathFor(asset) : asset.blob instanceof Blob && asset.blob.size > 0,
          'Vedlegget er tomt eller har ugyldig filsti.');
        check(!/[/\\\u0000-\u001f]/.test(asset.name) &&
          (!asset.name || /\.(png|jpe?g|webp|pdf)$/i.test(asset.name)), 'Ugyldig filnavn på vedlegg.');
      }
      p.assets.push(asset);
      byFile.set(asset.id,asset);
    }
    check(isRecord(data.marks ?? {}));
    for (const [aid,points] of Object.entries(data.marks ?? {})) {
      const a = byFile.get(key(aid));
      check(a && a.kind !== 'photo' && isRecord(points), 'Markeringen mangler en tilhørende tegning.');
      const out = {};
      for (const [rid,pos] of Object.entries(points)) {
        const row = byRow.get(key(rid));
        check(row && (a.kind === 'cab' ? row.fields[0] === a.owner : rid === a.owner),
          'Markeringen hører ikke til valgt skap eller tag.');
        out[rid] = point(pos);
      }
      p.marks[aid] = out;
    }
    return p;
  }
  const checkedFiles = new WeakMap();
  async function validateFiles(p) {
    for (const a of p.assets) {
      if (!a.blob || checkedFiles.get(a.blob) === a.mime) continue;
      const b = new Uint8Array(await a.blob.slice(0,12).arrayBuffer());
      const head = String.fromCharCode(...b);
      const valid = {
        'image/png': head.startsWith('\x89PNG\r\n\x1a\n'),
        'image/jpeg': head.startsWith('\xff\xd8\xff'),
        'image/webp': head.startsWith('RIFF') && head.slice(8,12)==='WEBP',
        'application/pdf': head.startsWith('%PDF-')
      };
      check(valid[a.mime], 'Filinnholdet stemmer ikke med filtypen. Velg en gyldig bildefil eller PDF.');
      if (a.blob.type !== a.mime) a.blob = a.blob.slice(0,a.blob.size,a.mime);
      checkedFiles.set(a.blob,a.mime);
    }
  }

  let connection;
  function database() {
    if (!connection) {
      connection = new Promise((resolve,reject) => {
        const opening = indexedDB.open('BechGate-TagDok',1);
        opening.onupgradeneeded = () => {
          for (const name of ['projects','heads']) opening.result.createObjectStore(name,{keyPath:'id'});
        };
        opening.onblocked = () => reject(fail('Lukk andre TagDok-vinduer og prøv igjen.','BLOCKED'));
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const db = opening.result;
          db.onversionchange = () => { connection = null; db.close(); };
          db.onclose = () => { connection = null; };
          resolve(db);
        };
      }).catch(e => {
        connection = null;
        throw e.code === 'BLOCKED' ? e : fail('Nettleseren tillater ikke lokal lagring. Bruk et vanlig nettleservindu.','STORAGE');
      });
    }
    return connection;
  }
  function storageError(e) {
    if (e?.name === 'QuotaExceededError') return fail('Ikke nok lokal lagringsplass. Frigjør plass før du prøver igjen.','QUOTA');
    return fail('Kunne ikke lese eller lagre lokalt. Kontroller nettleserens lagringsinnstillinger og ledig plass.','STORAGE');
  }
  async function read(table,id) {
    const db = await database();
    return new Promise((resolve,reject) => {
      try {
        const store = db.transaction(table,'readonly').objectStore(table);
        const req = table === 'heads' ? store.getAll() : store.get(id);
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(storageError(req.error));
      } catch (e) { reject(storageError(e)); }
    });
  }
  async function change(id,expected,next) {
    const db = await database();
    return new Promise((resolve,reject) => {
      let tx, problem;
      try {
        tx = db.transaction(['projects','heads'],'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(problem || storageError(tx.error));
        const heads = tx.objectStore('heads'), projects = tx.objectStore('projects');
        const prev = heads.get(id);
        prev.onsuccess = () => {
          if (expected !== undefined && (prev.result?.updated ?? 0) !== expected) {
            problem = fail('Prosjektet er endret eller slettet i et annet vindu. Åpne det på nytt før du fortsetter.','STALE');
            tx.abort();
            return;
          }
          try {
            if (!next) {
              projects.delete(id);
              heads.delete(id);
              return;
            }
            const {name,filename,sheet,updated,rows} = next;
            projects.put(next);
            heads.put({id,name,filename,sheet,updated,count:rows.length});
          } catch (e) { problem = storageError(e); tx.abort(); }
        };
      } catch (e) { reject(storageError(e)); }
    });
  }
  async function save(project) {
    const p = snapshot(project), previous = p.updated;
    await validateFiles(p);
    p.updated = Math.max(Date.now(), previous+1);
    await change(p.id, previous, p);
    project.updated = p.updated;
    return project;
  }

  // STORE keeps compressed photos/PDFs intact. Restore only accepts this version's
  // own uncompressed ZIP structure. No entry is inflated from an untrusted archive.
  const limitError = 'Prosjektet er for stort for en sikkerhetskopi. Grensen er 512 MB totalt og 48 MB prosjekttekst.';
  const invalid = 'Ugyldig eller skadet sikkerhetskopi. Velg en ZIP-fil opprettet av TagDok.';
  async function pack(project) {
    const p = snapshot(project);
    await validateFiles(p);
    const zip = new JSZip(), files = [];
    let total = 0;
    for (const a of p.assets) {
      if (a.blob === null) continue;
      total += a.blob.size;
      files.push([pathFor(a),a.blob]);
      a.blob = pathFor(a);
    }
    check(files.length < maxFiles,'For mange vedlegg i sikkerhetskopien.');
    const manifest = new TextEncoder().encode(JSON.stringify({format:'TagDok',version:1,project:p}));
    check(manifest.byteLength <= maxManifest && total + manifest.byteLength <= maxZip,limitError);
    zip.file('prosjekt.json',manifest);
    for (const [name,file] of files) {
      zip.file(name,new Uint8Array(await file.arrayBuffer()),{createFolders:false});
    }
    const blob = await zip.generateAsync({type:'blob',compression:'STORE',mimeType:'application/zip'});
    check(blob.size <= maxZip,limitError);
    return blob;
  }
  async function unpack(file) {
    try {
      check(file instanceof Blob && file.size > 22,invalid);
      check(file.size <= maxZip,limitError);
      const raw = new Uint8Array(await file.arrayBuffer());
      const view = new DataView(raw.buffer), end = raw.length-22;
      // TagDok v1 uses a single disk and no archive comment or ZIP64 extensions.
      check(view.getUint32(end,true) === 0x06054b50 && view.getUint16(end+20,true) === 0,invalid);
      const count = view.getUint16(end+10,true);
      check(count >= 1 && count <= maxFiles,invalid);
      let ptr = view.getUint32(end+16,true), total = 0, local = 0;
      for (let i=0; i<count; i++) {
        check(view.getUint32(ptr,true) === 0x02014b50 && view.getUint16(ptr+10,true) === 0,invalid);
        const size = view.getUint32(ptr+20,true);
        total += size;
        check(size > 0 && size === view.getUint32(ptr+24,true) && total <= maxZip,invalid);
        check(view.getUint32(ptr+42,true) === local && view.getUint32(local,true) === 0x04034b50 &&
          view.getUint16(local+8,true) === 0 && view.getUint32(local+18,true) === size,invalid);
        local += 30 + view.getUint16(local+26,true) + view.getUint16(local+28,true) + size;
        ptr += 46 + view.getUint16(ptr+28,true) + view.getUint16(ptr+30,true) + view.getUint16(ptr+32,true);
      }
      check(ptr === end && local === view.getUint32(end+16,true),invalid);
      const zip = await JSZip.loadAsync(raw,{checkCRC32:true,createFolders:false});
      const entries = Object.values(zip.files);
      check(entries.length === count && entries.every(f => !f.dir && f.unsafeOriginalName === f.name),invalid);
      const manifest = zip.file('prosjekt.json');
      check(manifest,invalid);
      check(manifest._data.uncompressedSize <= maxManifest,limitError);
      const json = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await manifest.async('uint8array')));
      check(json.format === 'TagDok' && json.version === 1 && Array.isArray(json.project?.assets),invalid);
      const p = snapshot(json.project,true);
      const files = p.assets.filter(a => a.blob !== null);
      check(files.length+1 === count,invalid);
      for (const a of files) {
        const entry = zip.file(a.blob);
        check(entry,invalid);
        a.blob = new Blob([await entry.async('uint8array')],{type:a.mime});
      }
      await validateFiles(p);
      p.id = crypto.randomUUID();
      p.updated = 0;
      return p;
    } catch (e) {
      if (e?.code === 'INVALID') throw e;
      throw fail(invalid);
    }
  }
  window.TagStore = Object.freeze({
    list:async () => (await read('heads')).sort((a,b) => b.updated-a.updated),
    load:async id => read('projects',key(id)),
    save, remove:async (id,expected) => change(key(id),expected,null), pack, unpack
  });
})();
