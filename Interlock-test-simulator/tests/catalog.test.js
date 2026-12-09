import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addLink, addSequence, addTag, emptyCatalog, findTag, linkById, linksForTag, parseCatalog,
  saveSequence, sequenceById, sequencesForLink, sequencesForTag
} from '../catalog.js';
import { parseProject } from '../project.js';

const timestamp = '2026-12-09T12:00:00.000Z';
const input = { id: 'input-1', kind: 'input', tag: 'PT-101', description: 'Tryktransmitter' };
const output = { id: 'output-1', kind: 'output', tag: 'XV-102', description: 'Afspærringsventil' };
const link = { id: 'link-1', inputId: input.id, outputId: output.id };

function project() {
  const instrument = {
    tag: 'PT-101', description: 'Tryktransmitter', location: 'Proceslinje 1', unit: 'bar',
    signalType: '4-20mA', processMin: 0, processMax: 10, rawMin: 0, rawMax: 27648
  };
  const interlock = {
    tag: 'PSHH-101', level: 'HH', direction: 'rising', tripValue: 9, resetValue: 8.5,
    delaySeconds: 2, resetMode: 'manual', expectedAlarm: 'Højtryksalarm',
    expectedActions: 'Luk XV-102', testDelta: 1
  };
  return parseProject(JSON.stringify({
    instrument, interlock, locale: 'da', createdAt: timestamp, updatedAt: timestamp,
    points: [{
      id: 'point-1', order: 1, label: 'På tripgrænsen', processValue: 9, signalValue: 18.4,
      rawValue: 24883.2, expectedResult: 'HH trip forventet', status: 'not-tested'
    }]
  }));
}

function linkedCatalog() {
  const catalog = addTag(addTag(emptyCatalog(), input), output);
  return addLink(catalog, link);
}

function withSequence(catalog = linkedCatalog()) {
  return addSequence(catalog, { id: 'sequence-1', linkId: link.id, name: 'Luk ved højt tryk', project: project() });
}

test('both ends of a relationship find the same link and saved sequence', () => {
  const catalog = withSequence();
  const storedLink = linkById(catalog, link.id);
  const sequence = sequenceById(catalog, 'sequence-1');
  assert.equal(linksForTag(catalog, input.id)[0], storedLink);
  assert.equal(linksForTag(catalog, output.id)[0], storedLink);
  assert.equal(sequencesForTag(catalog, input.id)[0], sequence);
  assert.equal(sequencesForTag(catalog, output.id)[0], sequence);
  assert.equal(sequencesForLink(catalog, link.id)[0], sequence);
  assert.equal(sequence.project.interlock.tag, 'PSHH-101');
});

test('a pair is stored once, and same-role, swapped and missing endpoints are rejected', () => {
  const catalog = linkedCatalog();
  assert.equal(addLink(catalog, { ...link, id: 'duplicate-link' }), catalog);
  assert.throws(() => addLink(catalog, { ...link, inputId: output.id }), { code: 'invalid-link' });
  assert.throws(() => addLink(catalog, { id: 'swapped', inputId: output.id, outputId: input.id }), { code: 'invalid-link' });
  assert.throws(() => addLink(catalog, { ...link, outputId: 'unknown' }), { code: 'invalid-link' });
  assert.deepEqual(catalog.links, [link]);
});

test('tag codes are unique within their role and have stable IDs', () => {
  const catalog = addTag(emptyCatalog(), { ...input, tag: ' PT-101 ' });
  assert.deepEqual(findTag(catalog, input.id), input);
  assert.throws(() => addTag(catalog, { ...input, id: 'other', tag: 'pt-101' }), { code: 'duplicate-tag' });
  assert.throws(() => addTag(catalog, { ...input, tag: 'PT-500' }), { code: 'duplicate-id' });
  assert.equal(addTag(catalog, { id: 'output-2', kind: 'output', tag: 'PT-101' }).tags[1].description, '');
});

test('saving results updates only the selected sequence and both tag views see them', () => {
  const first = withSequence();
  const catalog = addSequence(first, { id: 'sequence-2', linkId: link.id, name: 'Genprøve', project: project() });
  const updatedProject = project();
  Object.assign(updatedProject.points[0], { status: 'failed', observedResult: 'Ingen feedback', testedAt: timestamp });

  const updated = saveSequence(catalog, 'sequence-1', updatedProject);
  updatedProject.points[0].observedResult = 'Senere kladde';
  for (const tagId of [input.id, output.id]) {
    const [sequence, other] = sequencesForTag(updated, tagId);
    assert.equal(sequence.name, 'Luk ved højt tryk');
    assert.equal(sequence.project.points[0].status, 'failed');
    assert.equal(sequence.project.points[0].observedResult, 'Ingen feedback');
    assert.equal(other.project.points[0].status, 'not-tested');
  }
  assert.equal(catalog.sequences[0].project.points[0].status, 'not-tested');
});

test('workspace JSON round-trips the relation and full result record', () => {
  const catalog = withSequence();
  const updatedProject = project();
  updatedProject.points[0].observedResult = 'Ventil lukket';
  const updated = saveSequence(catalog, 'sequence-1', updatedProject);
  const imported = parseCatalog(JSON.stringify(updated));
  assert.deepEqual(imported, updated);
  assert.deepEqual(sequencesForTag(imported, output.id), sequencesForTag(imported, input.id));
});

test('older workspace projects normalize obsolete fields on both tag views', () => {
  const legacy = withSequence();
  const saved = legacy.sequences[0].project;
  saved.instrument.rawMin = 0;
  saved.instrumentSnapshot.rawMax = 27648;
  saved.points[0].rawValue = 24883;
  saved.interlock.expectedAlarm = 'Gammel alarmtekst';
  saved.interlock.expectedActions = 'Gammel aktion';

  const imported = parseCatalog(JSON.stringify(legacy));
  const byInput = sequencesForTag(imported, input.id)[0].project;
  const byOutput = sequencesForTag(imported, output.id)[0].project;
  assert.equal(byInput, byOutput);
  assert.equal(byInput.interlock.expectedActions, 'Gammel alarmtekst\nGammel aktion');
  assert.equal(Object.hasOwn(byInput.instrument, 'rawMin'), false);
  assert.equal(Object.hasOwn(byInput.instrumentSnapshot, 'rawMax'), false);
  assert.equal(Object.hasOwn(byInput.points[0], 'rawValue'), false);
});

test('linked sequences require the current and recorded instrument to match the input tag', () => {
  const catalog = withSequence();
  for (const key of ['instrument', 'instrumentSnapshot']) {
    const mismatched = project();
    mismatched[key].tag = 'PT-500';
    assert.throws(() => saveSequence(catalog, 'sequence-1', mismatched), { code: 'invalid-sequence' });
    assert.throws(() => addSequence(catalog, { id: 'another', linkId: link.id, name: 'Ny test', project: mismatched }), {
      code: 'invalid-sequence'
    });
    const imported = structuredClone(catalog);
    imported.sequences[0].project = mismatched;
    assert.throws(() => parseCatalog(JSON.stringify(imported)), { code: 'invalid-sequence' });
  }
});

test('malformed workspace data cannot replace a valid workspace', () => {
  const saved = withSequence();
  const corrupt = [
    candidate => { candidate.links.push({ ...link, id: 'duplicate' }); },
    candidate => { candidate.tags.pop(); },
    candidate => { candidate.sequences[0].linkId = 'not-found'; },
    candidate => { candidate.sequences[0].project.points[0].testedAt = 'invalid date'; }
  ];
  for (const change of corrupt) {
    const candidate = structuredClone(saved);
    change(candidate);
    let active = saved;
    assert.throws(() => { active = parseCatalog(JSON.stringify(candidate)); }, { name: 'CatalogError' });
    assert.equal(active, saved);
  }
  const legacy = project();
  assert.throws(() => parseCatalog(JSON.stringify(legacy)), { code: 'invalid-catalog' });
  assert.deepEqual(parseProject(JSON.stringify(legacy)), legacy);
});
