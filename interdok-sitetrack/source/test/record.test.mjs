import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldNames, hasLocation, registrationMode, prepareRegistration, replaceTag } from '../storage.js';

const original = { kind: 'input', tag: 'PT-1', description: 'Tryk', key: 'input:pt-1' };
const other = { kind: 'output', tag: 'XV-2', description: 'Ventil', key: 'output:xv-2' };
const survey = { tags: [original, other] };
const empty = { tagKey: original.key, photos: [] };
const photo = { caption:'Pumpe', marks: [{ tool: 'pen', color: 'red', width: 3, points: [10, 20] }] };
const previous = { ...empty, floor: '4', photos: [photo], updatedAt: '2026-01-01T10:00:00Z' };
const edit = { original, tag: original, updatedAt: previous.updatedAt };

test('only registrations with data start in view mode, including single-field and photo-only records', () => {
  for (const record of [undefined, empty, { ...empty, floor: '', location: '' }]) {
    assert.equal(hasLocation(record), false);
    assert.equal(registrationMode(record), 'new');
  }
  for (const record of [{...empty, photos:[photo]}, ...fieldNames.map(name => ({...empty, [name]: 'X'}))]) {
    assert.equal(hasLocation(record), true);
    assert.equal(registrationMode(record), 'view');
    assert.equal(registrationMode(record, true), 'edit');
    assert.equal(registrationMode(record), 'view');
  }
});

test('discarding a proposed tag correction leaves both the old tag and its photo intact', () => {
  const { tag } = replaceTag(survey, original.key, {kind:'output', tag:'FV-42'});
  const record = { ...previous, floor:'5' };
  const result = prepareRegistration(survey, previous, record, {...edit, tag});
  assert.equal(result.tag.key, 'output:fv-42');
  assert.equal(result.record.tagKey, result.survey.tags[0].key);
  assert.equal(result.record.floor, '5');
  assert.deepEqual(result.record.photos, [photo]);
  assert.equal(survey.tags[0].tag, 'PT-1');
  assert.equal(previous.tagKey, 'input:pt-1');
  assert.equal(previous.floor, '4');
  assert.deepEqual(previous.photos, [photo]);
});

test('saving refuses a competing update, new registration, rename or duplicate', () => {
  const save = (round, stored, changes) => prepareRegistration(round, stored, previous, changes);
  assert.throws(() => save(survey, {...previous, updatedAt:'later'}, edit), {code:'stale-record'});
  assert.throws(() => save(survey, previous, {...edit, updatedAt:undefined}), {code:'stale-record'});
  assert.throws(() => save({tags:[{...original, description:'Ny'}]}, previous, edit), {code:'stale-record'});
  assert.throws(() => save({tags:[other]}, previous, edit), {code:'stale-record'});
  assert.throws(() => save(survey, previous, {...edit, tag:other}), {code:'duplicate-tag'});
  assert.equal(save(survey, undefined, {...edit, updatedAt:undefined}).record.tagKey, original.key);
});
