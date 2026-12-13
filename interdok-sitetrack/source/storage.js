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
    work(transaction, setResult, abort);
  });
}

export async function listSurveys() {
  return transact(['surveys'], 'readonly', (transaction, setResult) => {
    const request = transaction.objectStore('surveys').getAll();
    request.onsuccess = () => setResult(request.result.sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
  });
}

export async function createSurvey(name, tags = []) {
  const survey = {
    name: readText(name, 120, 'invalid-survey', true),
    tags: readTags(tags, { allowEmpty: true }),
    id: globalThis.crypto.randomUUID(),
    createdAt: new Date().toISOString()
  };
  return transact(['surveys'], 'readwrite', (transaction, setResult) => {
    transaction.objectStore('surveys').add(survey);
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
    const { id: rawId, blob, caption = '' } = readObject(value, code);
    const id = readText(rawId, 120, code, true);
    if (ids.has(id) || !(blob instanceof Blob) || !photoTypes.has(blob.type) ||
      !blob.size || blob.size > MAX_PHOTO_BYTES) {
      throw new SiteTrackError(code);
    }
    ids.add(id);
    return { id, blob, caption: readText(caption, 250, code) };
  });
}

export async function saveRecord(surveyId, value) {
  const id = surveyKey(surveyId);
  const code = 'invalid-record';
  const { tagKey: key, column = '', floor = '', nearby = '', location = '', photos = [] } = readObject(value, code);
  const record = {
    tagKey: readText(key, 2 * maxTagLength + 'output:'.length, code, true),
    column: readText(column, 120, code),
    floor: readText(floor, 120, code),
    nearby: readText(nearby, 300, code),
    location: readText(location, 1000, code),
    photos: readPhotos(photos),
    updatedAt: new Date().toISOString()
  };
  return transact(['surveys', 'records'], 'readwrite', (transaction, setResult, abort) => {
    const request = transaction.objectStore('surveys').get(id);
    request.onsuccess = () => {
      if (!request.result) return abort('missing-survey');
      if (!request.result.tags.some(tag => tag.key === record.tagKey)) return abort('missing-tag');
      transaction.objectStore('records').put({ ...record, surveyId: id });
      setResult(record);
    };
  });
}
