import { validDrawing } from './drawing.js?v=12';

const databaseName = 'interdok-sitetrack';
const databaseVersion = 1;
const maxTags = 15000;
const maxTagLength = 512;
const photoTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_PHOTOS_PER_TAG = 6;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

export class SiteTrackError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = 'SiteTrackError';
    this.code = code;
  }
}

function readObject(value, code) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SiteTrackError(code);
  return value;
}

function readText(value, maxLength, code, required = false) {
  if (typeof value !== 'string' || value.length > maxLength) throw new SiteTrackError(code);
  const text = value.trim();
  if (required && !text) throw new SiteTrackError(code);
  return text;
}

export function tagKey(kind, tag) {
  return `${kind}:${tag.trim().toLowerCase()}`;
}

function readTag(value, code) {
  const { kind, tag: rawTag, description: rawDescription = '' } = readObject(value, code);
  if (kind !== 'input' && kind !== 'output') throw new SiteTrackError(code);
  const tag = readText(rawTag, maxTagLength, code, true);
  const description = readText(rawDescription, 8192, code);
  return { kind, tag, description, key: tagKey(kind, tag) };
}

function readTags(values, { allowEmpty = false } = {}) {
  const code = 'invalid-import';
  if (!Array.isArray(values)) throw new SiteTrackError(code);
  if (!allowEmpty && !values.length) throw new SiteTrackError('empty-tags');
  if (values.length > maxTags) throw new SiteTrackError('too-many-tags');
  const keys = new Set();
  return values.map(value => {
    const tag = readTag(value, code);
    if (keys.has(tag.key)) throw new SiteTrackError('duplicate-tag');
    keys.add(tag.key);
    return tag;
  });
}

export function parseTagExport(text) {
  const code = 'invalid-import';
  if (typeof text !== 'string') throw new SiteTrackError(code);
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).byteLength > MAX_IMPORT_BYTES) {
    throw new SiteTrackError('file-too-large');
  }
  let source;
  try {
    source = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (cause) {
    throw new SiteTrackError(code, cause);
  }
  const { format, version, tags } = readObject(source, code);
  if (format !== 'interdok-sitetrack') throw new SiteTrackError(code);
  if (version !== 1) throw new SiteTrackError('unsupported-version');
  return readTags(tags);
}

let databasePromise;

function openDatabase() {
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) {
        reject(new SiteTrackError('storage-unavailable'));
        return;
      }
      const request = globalThis.indexedDB.open(databaseName, databaseVersion);
      let blocked = false;
      request.onblocked = () => {
        blocked = true;
        reject(new SiteTrackError('storage-unavailable'));
      };
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        const database = request.result;
        database.createObjectStore('surveys', { keyPath: 'id' });
        const records = database.createObjectStore('records', { keyPath: ['surveyId', 'tagKey'] });
        records.createIndex('survey', 'surveyId');
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) {
          database.close();
          return;
        }
        const close = () => {
          database.close();
          databasePromise = undefined;
        };
        database.onversionchange = close;
        database.onclose = close;
        resolve(database);
      };
    }).catch(error => {
      databasePromise = undefined;
      throw error;
    });
  }
  return databasePromise;
}

async function transact(storeNames, mode, work) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeNames, mode);
    let result;
    let failure;
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure ?? transaction.error ?? new SiteTrackError('storage-unavailable'));
    const setResult = value => { result = value; };
    const abort = code => {
      failure = new SiteTrackError(code);
      transaction.abort();
    };
    try {
      work(transaction, setResult, abort);
    } catch (error) {
      failure = error;
      transaction.abort();
    }
  });
}

export function splitSurveys(items) {
  const active = items.filter(item => !item.trash);
  const trashed = items.filter(item => item.trash);
  active.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  trashed.sort((a,b) => b.trash.at.localeCompare(a.trash.at));
  return {active, trashed};
}

function readLists(transaction, setResult) {
  const request = transaction.objectStore('surveys').getAll();
  request.onsuccess = () => setResult(splitSurveys(request.result));
}

export async function listSurveys() {
  return transact(['surveys'], 'readonly', readLists);
}

// Match the project ID and the specific trip to the bin. A stale confirmation
// must never delete an active project, even if it was restored and trashed again.
export function trashChange(stored, expected, action) {
  if (!stored || stored.id !== expected.id || stored.name !== expected.name) {
    throw new SiteTrackError('stale-survey');
  }
  if (action === 'trash' && !stored.trash && !expected.trash) {
    return {...stored, trash:{at:new Date().toISOString(), token:globalThis.crypto.randomUUID()}};
  }
  if (!stored.trash?.token || stored.trash.token !== expected.trash?.token) {
    throw new SiteTrackError('stale-survey');
  }
  if (action === 'restore') {
    const {trash, ...active} = stored;
    return active;
  }
  if (action === 'purge') return null;
  throw new SiteTrackError('stale-survey');
}

export async function updateTrash(expected, action) {
  const id = surveyKey(expected.id);
  return transact(['surveys','records'], 'readwrite', (transaction, setResult, abort) => {
    const store = transaction.objectStore('surveys');
    const request = store.get(id);
    request.onsuccess = () => {
      let next;
      try { next = trashChange(request.result, expected, action); }
      catch (error) { return abort(error.code); }
      if (next !== null) {
        store.put({...next, revision:crypto.randomUUID()});
        readLists(transaction, setResult);
        return;
      }
      // Index keys are [surveyId, tagKey]. Never load image blobs to purge a project.
      const records = transaction.objectStore('records');
      const keys = records.index('survey').getAllKeys(id);
      keys.onsuccess = () => {
        for (const key of keys.result) records.delete(key);
        store.delete(id);
        readLists(transaction, setResult);
      };
    };
  });
}

export async function createSurvey(name, tags = [], backup, version) {
  const survey = {
    version, name: readText(name, 120, 'invalid-survey', true),
    tags: readTags(tags, { allowEmpty: true }),
    id: globalThis.crypto.randomUUID(),
    projectId: backup ? projectIdentity(backup) : crypto.randomUUID(),
    revision: crypto.randomUUID(),
    createdAt: backup?.createdAt ?? new Date().toISOString()
  };
  const prepared = [];
  for (const record of backup?.records ?? []) prepared.push(await packRecord(record));
  // Restore to a new ID in a single transaction. A failed photo write rolls back everything.
  return transact(['surveys', 'records'], 'readwrite', (transaction, setResult) => {
    transaction.objectStore('surveys').add(survey);
    const store = transaction.objectStore('records');
    for (const record of prepared) {
      store.add({ ...record, surveyId: survey.id });
    }
    setResult(survey);
  });
}

function surveyKey(surveyId) {
  return readText(surveyId, 120, 'invalid-survey', true);
}

export async function addSurveyTag(surveyId, value) {
  const id = surveyKey(surveyId);
  const tag = readTag(value, 'invalid-tag');
  return transact(['surveys'], 'readwrite', (transaction, setResult, abort) => {
    const store = transaction.objectStore('surveys');
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result || request.result.trash) return abort('missing-survey');
      const { tags } = request.result;
      if (tags.some(existing => existing.key === tag.key)) return abort('duplicate-tag');
      if (tags.length >= maxTags) return abort('too-many-tags');
      const survey = { ...request.result, version:undefined, revision:crypto.randomUUID(), tags: [...tags, tag] };
      store.put(survey);
      setResult({ survey, tag });
    };
  });
}

export async function loadSurvey(surveyId) {
  const id = surveyKey(surveyId);
  const data = await transact(['surveys','records'], 'readonly', (transaction, setResult, abort) => {
    const request = transaction.objectStore('surveys').get(id);
    request.onsuccess = () => {
      if (!request.result || request.result.trash) return abort('missing-survey');
      const rows = transaction.objectStore('records').index('survey').getAll(id);
      rows.onsuccess = () => setResult({
        survey:request.result,
        records:rows.result.map(({surveyId: _, ...record}) => record)
      });
    };
  });
  for (const record of data.records) record.photos = await unpackPhotos(record.photos);
  return data;
}

// A sliced Blob can refer to the original transfer file. Persist the independent
// image bytes instead. Do all asynchronous reads outside the IndexedDB transaction.
export async function packRecord(record) {
  const photos = [];
  for (const {blob,...fields} of record.photos) {
    const bytes = await blob.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength !== blob.size) throw new SiteTrackError('invalid-photo');
    photos.push({...fields,bytes,type:blob.type});
  }
  return {...record,photos};
}

export async function unpackPhotos(photos) {
  const result = [];
  for (const {bytes,type,blob,...fields} of photos) {
    if (bytes) {
      result.push({...fields,blob:new Blob([bytes],{type})});
    } else {
      // Older installations stored Blob objects directly. Rebuild them when
      // possible but keep the project accessible even if one photo is unreadable.
      try {
        const data = await blob.arrayBuffer();
        if (!data.byteLength || data.byteLength !== blob.size) throw new Error();
        result.push({...fields,blob:new Blob([data],{type:blob.type})});
      } catch {
        result.push({...fields,blob:blob instanceof Blob ? blob : new Blob([]),unreadable:true});
      }
    }
  }
  return result;
}

function readPhotos(values) {
  const code = 'invalid-photo';
  if (!Array.isArray(values)) throw new SiteTrackError(code);
  if (values.length > MAX_PHOTOS_PER_TAG) throw new SiteTrackError('too-many-photos');
  const ids = new Set();
  return values.map(value => {
    const { id: rawId, blob, caption = '', marks = [] } = readObject(value, code);
    const id = readText(rawId, 120, code, true);
    if (!validDrawing(marks) || ids.has(id) || !(blob instanceof Blob) || !photoTypes.has(blob.type) ||
      !blob.size || blob.size > MAX_PHOTO_BYTES) {
      throw new SiteTrackError(code);
    }
    ids.add(id);
    const photo = { id, blob, caption: readText(caption, 250, code) };
    if (marks.length) photo.marks = marks.map(({tool, color, width, points}) => ({tool, color, width, points: points.slice()}));
    return photo;
  });
}

function readRecord(value) {
  const code = 'invalid-record';
  const { tagKey: key, column = '', floor = '', nearby = '', location = '', photos = [] } = readObject(value, code);
  return {
    tagKey: readText(key, 2 * maxTagLength + 'output:'.length, code, true),
    column: readText(column, 120, code),
    floor: readText(floor, 120, code),
    nearby: readText(nearby, 300, code),
    location: readText(location, 1000, code),
    photos: readPhotos(photos),
    updatedAt: new Date().toISOString()
  };
}

export async function renameSurvey(surveyId, name) {
  const id = surveyKey(surveyId);
  name = readText(name, 120, 'invalid-survey', true);
  return transact(['surveys'], 'readwrite', (transaction, setResult, abort) => {
    const store = transaction.objectStore('surveys');
    const request = store.get(id);
    request.onsuccess = () => {
      if (!request.result || request.result.trash) return abort('missing-survey');
      const survey = { ...request.result, version:undefined, revision:crypto.randomUUID(), name };
      store.put(survey);
      setResult(survey);
    };
  });
}

export function replaceTag(survey, oldKey, value) {
  const tag = readTag(value, 'invalid-tag');
  const index = survey.tags.findIndex(item => item.key === oldKey);
  if (index < 0) throw new SiteTrackError('missing-tag');
  if (tag.key !== oldKey && survey.tags.some(item => item.key === tag.key)) {
    throw new SiteTrackError('duplicate-tag');
  }
  const tags = survey.tags.slice();
  tags[index] = tag;
  return { survey: { ...survey, tags }, tag };
}

export const fieldNames = ['floor', 'column', 'nearby', 'location'];

export function hasLocation(record) {
  return Boolean(record && (fieldNames.some(name => record[name]) || record.photos.length));
}

export function registrationMode(record, editRequested = false) {
  if (!hasLocation(record)) return 'new';
  return editRequested ? 'edit' : 'view';
}

export function sameTag(left, right) {
  return left.kind === right.kind && left.tag === right.tag && left.description === right.description;
}

// The tag and the registration share a key. Never move one without the other.
export function prepareRegistration(survey, previous, record, {original, tag, updatedAt}) {
  const current = survey.tags.find(item => item.key === record.tagKey);
  if (!current || !sameTag(current, original) || previous?.updatedAt !== updatedAt) {
    throw new SiteTrackError('stale-record');
  }
  const result = sameTag(current, tag) ? {survey, tag: current} : replaceTag(survey, current.key, tag);
  return { ...result, record: { ...record, tagKey: result.tag.key } };
}

export async function saveRecord(surveyId, value, edit) {
  const id = surveyKey(surveyId);
  const record = readRecord(value);
  const packed = await packRecord(record);
  return transact(['surveys', 'records'], 'readwrite', (transaction, setResult, abort) => {
    const surveys = transaction.objectStore('surveys');
    const records = transaction.objectStore('records');
    const request = surveys.get(id);
    request.onsuccess = () => {
      if (!request.result || request.result.trash) return abort('missing-survey');
      const oldKey = [id, record.tagKey];
      const previous = records.get(oldKey);
      previous.onsuccess = () => {
        let result;
        try { result = prepareRegistration(request.result, previous.result, record, edit); }
        catch (error) { return abort(error.code); }
        result.survey = {...result.survey, version:undefined, revision:crypto.randomUUID()};
        surveys.put(result.survey);
        const saved = { ...packed, tagKey:result.record.tagKey, surveyId:id };
        if (saved.tagKey !== record.tagKey) {
          records.add(saved);
          records.delete(oldKey);
        } else {
          records.put(saved);
        }
        setResult(result);
      };
    };
  });
}

// Keep images as binary Blob slices. Large rounds need no base64 conversion on the phone.
// Layout: STK1, uint32 metadata byte length (big endian), UTF-8 JSON, then photo bytes in order.
const backupHeader = 'STK1';
const metadataLimit = 64 * 1024 * 1024;
const backupError = 'invalid-backup';

// Copies made before project IDs were introduced retained the exact creation timestamp.
// A project ID travels with a copy. IndexedDB IDs and local revision tokens never do.
export function projectIdentity(survey) {
  return survey.projectId ?? 'legacy-' + survey.createdAt;
}

export function makeBackup(survey, records) {
  const parts = [];
  const metadata = {
    name: survey.name, createdAt: survey.createdAt, projectId: projectIdentity(survey),
    tags: survey.tags.map(({kind, tag, description}) => ({kind, tag, description})),
    records: Array.from(records, record => ({
      tagKey: record.tagKey, column: record.column, floor: record.floor,
      nearby: record.nearby, location: record.location, updatedAt: record.updatedAt,
      photos: record.photos.map(({ id, caption, blob, marks, unreadable }) => {
        if (unreadable || !blob?.size) throw new SiteTrackError('invalid-photo');
        parts.push(blob);
        return { id, caption, type: blob.type, size: blob.size, marks };
      })
    }))
  };
  const json = new Blob([JSON.stringify(metadata)]);
  if (json.size > metadataLimit) throw new SiteTrackError('backup-size');
  const size = new DataView(new ArrayBuffer(4));
  size.setUint32(0, json.size);
  return new Blob([backupHeader, size, json, ...parts], { type: 'application/octet-stream' });
}

function readDate(value) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) throw new SiteTrackError(backupError);
  return new Date(value).toISOString();
}

export async function readBackup(file) {
  if (file.size < 8 || await file.slice(0, 4).text() !== backupHeader) throw new SiteTrackError(backupError);
  const length = new DataView(await file.slice(4, 8).arrayBuffer()).getUint32(0);
  let offset = 8 + length;
  if (length > metadataLimit || offset > file.size) throw new SiteTrackError(backupError);
  try {
    const source = readObject(JSON.parse(await file.slice(8, offset).text()), backupError);
    const name = readText(source.name, 120, backupError, true);
    const createdAt = readDate(source.createdAt);
    const tags = readTags(source.tags, { allowEmpty: true });
    const unused = new Set(tags.map(tag => tag.key));
    if (!Array.isArray(source.records) || source.records.length > tags.length) throw new SiteTrackError(backupError);
    const records = source.records.map(row => {
      if (!unused.delete(row.tagKey) || !Array.isArray(row.photos) || row.photos.length > MAX_PHOTOS_PER_TAG) {
        throw new SiteTrackError(backupError);
      }
      const photos = row.photos.map(({id, caption, type, size, marks}) => {
        if (!photoTypes.has(type) || !Number.isInteger(size) || size <= 0 || size > MAX_PHOTO_BYTES || offset + size > file.size) {
          throw new SiteTrackError(backupError);
        }
        const blob = file.slice(offset, offset + size, type);
        offset += size;
        return { id, caption, blob, marks };
      });
      const record = readRecord({ ...row, photos });
      record.updatedAt = readDate(row.updatedAt);
      return record;
    });
    if (offset !== file.size) throw new SiteTrackError(backupError);
    for (const row of records) {
      for (const photo of row.photos) {
        const bytes = await photo.blob.arrayBuffer();
        if (bytes.byteLength !== photo.blob.size) throw new SiteTrackError(backupError);
        photo.blob = new Blob([bytes],{type:photo.blob.type});
      }
    }
    const projectId = source.projectId === undefined ? projectIdentity({createdAt})
      : readText(source.projectId, 120, backupError, true);
    return { name, createdAt, projectId, tags, records };
  } catch (error) {
    throw new SiteTrackError(backupError, error);
  }
}

// Save the replacement and archive the old version in one atomic transaction.
// A stale review (including any intervening tag/photo edit) must be restarted.
export async function saveCombined(expected, combined, version) {
  const survey = {
    version, id:crypto.randomUUID(), revision:crypto.randomUUID(), projectId:projectIdentity(combined),
    name:readText(combined.name,120,'invalid-survey',true), createdAt:readDate(combined.createdAt),
    tags:readTags(combined.tags, {allowEmpty:true})
  };
  const keys = new Set(survey.tags.map(tag => tag.key));
  const rows = [];
  for (const row of combined.records) {
    if (!keys.delete(row.tagKey)) throw new SiteTrackError('invalid-record');
    rows.push({...await packRecord(readRecord(row)), updatedAt:readDate(row.updatedAt), surveyId:survey.id});
  }
  return transact(['surveys','records'],'readwrite',(tx,setResult,abort) => {
    const projects = tx.objectStore('surveys');
    const request = projects.get(expected.id);
    request.onsuccess = () => {
      const stored = request.result;
      if (!stored || stored.trash || stored.revision !== expected.revision) return abort('stale-survey');
      const archived = trashChange(stored, stored, 'trash');
      archived.trash.beforeMerge = true;
      projects.put(archived);
      projects.add(survey);
      const records = tx.objectStore('records');
      for (const row of rows) records.add(row);
      setResult(survey);
    };
  });
}
