import { validDrawing } from './drawing.js?v=7';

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

export async function listSurveys() {
  return transact(['surveys'], 'readonly', (transaction, setResult) => {
    const request = transaction.objectStore('surveys').getAll();
    request.onsuccess = () => setResult(request.result.sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
  });
}

export async function createSurvey(name, tags = [], backup) {
  const survey = {
    name: readText(name, 120, 'invalid-survey', true),
    tags: readTags(tags, { allowEmpty: true }),
    id: globalThis.crypto.randomUUID(),
    createdAt: backup?.createdAt ?? new Date().toISOString()
  };
  // Restore to a new ID in a single transaction. A failed photo write rolls back everything.
  return transact(['surveys', 'records'], 'readwrite', (transaction, setResult) => {
    transaction.objectStore('surveys').add(survey);
    const store = transaction.objectStore('records');
    for (const record of backup?.records ?? []) {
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
      if (!request.result) return abort('missing-survey');
      const { tags } = request.result;
      if (tags.some(existing => existing.key === tag.key)) return abort('duplicate-tag');
      if (tags.length >= maxTags) return abort('too-many-tags');
      const survey = { ...request.result, tags: [...tags, tag] };
      store.put(survey);
      setResult({ survey, tag });
    };
  });
}

export async function loadRecords(surveyId) {
  const id = surveyKey(surveyId);
  return transact(['records'], 'readonly', (transaction, setResult) => {
    const request = transaction.objectStore('records').index('survey').getAll(id);
    request.onsuccess = () => {
      setResult(request.result.map(({ surveyId: _, ...record }) => record));
    };
  });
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
      if (!request.result) return abort('missing-survey');
      const survey = { ...request.result, name };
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
  return transact(['surveys', 'records'], 'readwrite', (transaction, setResult, abort) => {
    const surveys = transaction.objectStore('surveys');
    const records = transaction.objectStore('records');
    const request = surveys.get(id);
    request.onsuccess = () => {
      if (!request.result) return abort('missing-survey');
      const oldKey = [id, record.tagKey];
      const previous = records.get(oldKey);
      previous.onsuccess = () => {
        let result;
        try { result = prepareRegistration(request.result, previous.result, record, edit); }
        catch (error) { return abort(error.code); }
        if (result.survey !== request.result) surveys.put(result.survey);
        const saved = { ...result.record, surveyId: id };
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

export function makeBackup(survey, records) {
  const parts = [];
  const metadata = {
    name: survey.name, createdAt: survey.createdAt,
    tags: survey.tags.map(({kind, tag, description}) => ({kind, tag, description})),
    records: Array.from(records, record => ({
      tagKey: record.tagKey, column: record.column, floor: record.floor,
      nearby: record.nearby, location: record.location, updatedAt: record.updatedAt,
      photos: record.photos.map(({ id, caption, blob, marks }) => {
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
    return { name, createdAt, tags, records };
  } catch (error) {
    throw new SiteTrackError(backupError, error);
  }
}
