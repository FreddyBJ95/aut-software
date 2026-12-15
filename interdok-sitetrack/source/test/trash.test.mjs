import assert from 'node:assert/strict';
import test from 'node:test';
import { splitSurveys, trashChange, SiteTrackError } from '../storage.js';

const project = {
  id:'site-1', name:'Pumpehus', createdAt:'2026-12-10T10:00:00Z',
  tags:[{tag:'LT-101', kind:'input', key:'input:LT-101'}]
};
const twin = {...project, id:'site-2'};
const stale = error => error instanceof SiteTrackError && error.code === 'stale-survey';

test('moving and restoring preserve the entire stored project and leave a same-name copy alone', () => {
  const before = structuredClone(project);
  const moved = trashChange(project, {...project, tags:[]}, 'trash');
  assert.deepEqual(before, project);
  assert.ok(Date.parse(moved.trash.at));
  assert.ok(moved.trash.token);
  assert.deepEqual(splitSurveys([twin, moved]), {active:[twin], trashed:[moved]});
  const restored = trashChange(moved, moved, 'restore');
  assert.deepEqual(restored, before);
  assert.deepEqual(splitSurveys([twin, restored]), {active:[twin, project], trashed:[]});
});

test('projects remain recoverable indefinitely and are ordered by deletion time in the bin', () => {
  const old = {...project, trash:{at:'2018-01-01T00:00:00Z', token:'old'}};
  const recent = {...twin, trash:{at:'2023-01-01T00:00:00Z', token:'new'}};
  const latest = {...project, id:'last', createdAt:'2026-12-14T10:00:00Z'};
  assert.deepEqual(splitSurveys([old, project, recent, latest]), {active:[latest,project], trashed:[recent,old]});
  assert.deepEqual(trashChange(old, old, 'restore'), project);
  assert.deepEqual(splitSurveys([]), {active:[],trashed:[]});
});

test('a stale tab cannot permanently delete an active, renamed, missing or re-trashed project', () => {
  const first = trashChange(project, project, 'trash');
  const restored = trashChange(first, first, 'restore');
  const second = trashChange(restored, restored, 'trash');
  assert.notEqual(first.trash.token, second.trash.token);
  for (const stored of [restored, twin, null, {...first, name:'Renamed'}, {...first,id:twin.id}, second]) {
    for (const action of ['purge', 'restore']) assert.throws(() => trashChange(stored, first, action), stale);
  }
  assert.throws(() => trashChange(restored, restored, 'purge'), stale);
  assert.throws(() => trashChange(first, project, 'trash'), stale);
  assert.throws(() => trashChange(first, first, 'unknown'), stale);
  assert.equal(trashChange(second, second, 'purge'), null);
});
