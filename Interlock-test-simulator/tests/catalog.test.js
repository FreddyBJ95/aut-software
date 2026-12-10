import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addGroup, addLink, addSequence, addTag, assignGroup, emptyCatalog, findTag, finishTagTest,
  linkById, linksForTag, moveGroup, moveGroupTag, nextOpenTag, orderedInputTags, parseCatalog,
  reopenTagTest, reportSettingsFor, reportTitleMaxLength, saveSequence, sequenceById, sequencesForLink,
  sequencesForTag, setReportSettings, tagTestFor, tagTestProgress
} from '../catalog.js';
import { parseProject } from '../project.js';
import { normalizeReportImage } from '../report-branding.js';

const timestamp = '2026-12-09T12:00:00.000Z';
const input = { id: 'input-1', kind: 'input', tag: 'PT-101', description: 'Tryktransmitter' };
const output = { id: 'output-1', kind: 'output', tag: 'XV-102', description: 'Afspærringsventil' };
const link = { id: 'link-1', inputId: input.id, outputId: output.id };
const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMQdjRgAAABdACFWlMkJAAAAABJRU5ErkJggg==';
const png = `data:image/png;base64,${pngBase64}`;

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

test('report branding round-trips with the test plan and preserves optional legacy shape', () => {
  const legacy = withSequence();
  const defaults = { title: '', logo: null, signatureMode: 'manual', signatureImage: null };
  assert.equal(Object.hasOwn(legacy, 'reportSettings'), false);
  assert.deepEqual(reportSettingsFor(parseCatalog(JSON.stringify(legacy))), defaults);
  assert.deepEqual(parseCatalog(JSON.stringify(legacy)), legacy);

  const branded = setReportSettings(legacy, {
    title: '  Linje 3  ', logo: png, signatureMode: 'upload', signatureImage: png
  });
  assert.equal(branded.sequences, legacy.sequences);
  assert.deepEqual(reportSettingsFor(legacy), defaults);
  assert.deepEqual(reportSettingsFor(branded), {
    title: 'Linje 3', logo: png, signatureMode: 'upload', signatureImage: png
  });
  assert.deepEqual(parseCatalog(JSON.stringify(branded)), branded);

  const manual = setReportSettings(branded, { signatureMode: 'manual' });
  assert.equal(reportSettingsFor(manual).signatureImage, png);
  assert.deepEqual(setReportSettings(manual, defaults), legacy);
});

test('report branding rejects unsafe, oversized and corrupted imported images', () => {
  const catalog = withSequence();
  const invalidImages = [
    'https://example.com/logo.png',
    `data:image/svg+xml;base64,${pngBase64}`,
    `data:image/png;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"></svg>')}`,
    'data:image/png;base64,%%%%',
    `data:image/png;base64,${pngBase64.slice(0, -4)}`,
    png.replace('dACF', 'cACF'),
    `data:image/png;base64,${'AAAA'.repeat(55_000)}`
  ];
  for (const image of invalidImages) {
    assert.throws(() => setReportSettings(catalog, { logo: image }), { code: 'invalid-report-settings' });
    const candidate = { ...catalog, reportSettings: { signatureMode: 'upload', signatureImage: image } };
    assert.throws(() => parseCatalog(JSON.stringify(candidate)), { code: 'invalid-report-settings' });
  }
  assert.throws(() => setReportSettings(catalog, { signatureMode: 'unknown' }), { code: 'invalid-report-settings' });
  assert.throws(() => setReportSettings(catalog, { title: 'A'.repeat(reportTitleMaxLength + 1) }), {
    code: 'invalid-report-settings'
  });
  assert.equal(Object.hasOwn(catalog, 'reportSettings'), false);
});

test('report image uploads identify PNG, JPEG or WebP by content', async () => {
  const disguisedSvg = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"></svg>'], { type: 'image/png' });
  await assert.rejects(normalizeReportImage(disguisedSvg), /Choose a PNG, JPEG or WebP image/);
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

function groupedCatalog() {
  let catalog = withSequence();
  for (const id of [2, 3, 4]) catalog = addTag(catalog, { id: `input-${id}`, kind: 'input', tag: `PT-10${id}` });
  catalog = addGroup(catalog, { id: 'start', name: 'Opstart' });
  catalog = addGroup(catalog, { id: 'end', name: 'Efterprøvning' });
  catalog = assignGroup(catalog, [input.id, 'input-3'], 'start');
  return assignGroup(catalog, ['input-2'], 'end');
}

test('group moves preserve input order and keep inputs in at most one group', () => {
  const catalog = groupedCatalog();
  assert.deepEqual(orderedInputTags(catalog).map(tag => tag.id), ['input-1', 'input-3', 'input-2', 'input-4']);
  const moved = assignGroup(catalog, ['input-4', 'input-1'], 'end');
  assert.deepEqual(moved.groups.map(group => group.tagIds), [['input-3'], ['input-2', 'input-4', 'input-1']]);
  const tagMoved = moveGroupTag(moved, 'input-1', -10);
  const groupMoved = moveGroup(tagMoved, 'end', -10);
  assert.deepEqual(orderedInputTags(groupMoved).map(tag => tag.id), ['input-1', 'input-2', 'input-4', 'input-3']);
  assert.equal(moveGroup(groupMoved, 'end', -1), groupMoved);
  assert.equal(moveGroupTag(groupMoved, 'input-1', -1), groupMoved);
  const released = assignGroup(groupMoved, ['input-1', 'input-3'], null);
  assert.deepEqual(orderedInputTags(released, null).map(tag => tag.id), ['input-1', 'input-3']);
  assert.deepEqual(orderedInputTags(released).map(tag => tag.id), ['input-2', 'input-4', 'input-1', 'input-3']);
  assert.deepEqual(catalog.groups.map(group => group.tagIds), [['input-1', 'input-3'], ['input-2']]);
  assert.deepEqual(parseCatalog(JSON.stringify(released)), released);
  assert.throws(() => assignGroup(catalog, [input.id, output.id], 'end'), { code: 'invalid-group' });
  assert.throws(() => assignGroup(catalog, [input.id], 'missing'), { code: 'invalid-group' });
});

test('the next open input skips closed tests and follows group order before ungrouped tags', () => {
  const catalog = groupedCatalog();
  assert.equal(nextOpenTag(catalog).id, 'input-1');
  const closed = finishTagTest(catalog, { tagId: input.id, id: 'report-1', finishedAt: timestamp });
  assert.equal(nextOpenTag(closed).id, 'input-3');
  assert.equal(nextOpenTag(closed, 'end').id, 'input-2');
  assert.equal(nextOpenTag(closed, null).id, 'input-4');
  assert.equal(nextOpenTag(assignGroup(closed, ['input-3'], null), 'start'), undefined);
  assert.equal(nextOpenTag(moveGroup(closed, 'end', -1)).id, 'input-2');
  assert.equal(nextOpenTag(reopenTagTest(closed, input.id)).id, input.id);
});

test('completing an input archives all linked sequences with their tested and untested points', () => {
  const alternative = { id: 'output-2', kind: 'output', tag: 'P-101' };
  let catalog = addTag(withSequence(), alternative);
  catalog = addLink(catalog, { id: 'link-2', inputId: input.id, outputId: alternative.id });
  catalog = addSequence(catalog, { id: 'sequence-2', linkId: 'link-2', name: 'Stop', project: project() });
  const checked = project();
  checked.points[0].status = 'passed';
  checked.points[0].testedAt = timestamp;
  catalog = saveSequence(catalog, 'sequence-1', checked);
  assert.deepEqual(tagTestProgress(catalog, input.id), { total: 2, done: 1, sequences: 2, drafts: 0 });

  const closed = finishTagTest(catalog, { tagId: input.id, id: 'report-1', finishedAt: timestamp });
  const test = tagTestFor(closed, input.id);
  const [report] = test.reports;
  assert.equal(test.closed, true);
  assert.equal(report.version, 1);
  assert.deepEqual(report.input, input);
  assert.deepEqual(report.sequences.map(sequence => [sequence.output.tag, sequence.project.points[0].status]), [
    [output.tag, 'passed'], [alternative.tag, 'not-tested']
  ]);
  assert.notEqual(report.sequences[0].project, sequenceById(closed, 'sequence-1').project);
  assert.throws(() => { report.sequences[0].project.points[0].status = 'failed'; }, TypeError);
  assert.equal(Object.isFrozen(report.sequences[0].project.points), true);
  assert.deepEqual(parseCatalog(JSON.stringify(closed)), closed);
  assert.throws(() => finishTagTest(catalog, { tagId: output.id, id: 'report-2', finishedAt: timestamp }), { code: 'invalid-tag-test' });
});

test('closed inputs protect links and sequences until reopened, then a new report preserves the old record', () => {
  const thirdOutput = { id: 'output-2', kind: 'output', tag: 'P-105' };
  const catalog = addTag(groupedCatalog(), thirdOutput);
  const closed = finishTagTest(catalog, { tagId: input.id, id: 'report-1', finishedAt: timestamp });
  assert.throws(() => finishTagTest(closed, { tagId: input.id, id: 'report-2', finishedAt: timestamp }), { code: 'tag-test-closed' });
  assert.throws(() => finishTagTest(closed, { tagId: 'input-2', id: 'report-2', finishedAt: timestamp }), { code: 'no-test-points' });
  assert.throws(() => addLink(closed, { id: 'link-2', inputId: input.id, outputId: thirdOutput.id }), { code: 'tag-test-closed' });
  assert.throws(() => addSequence(closed, { id: 'sequence-2', linkId: link.id, name: 'Extra', project: project() }), { code: 'tag-test-closed' });
  assert.throws(() => saveSequence(closed, 'sequence-1', project()), { code: 'tag-test-closed' });
  assert.ok(addLink(closed, { id: 'other-input-link', inputId: 'input-2', outputId: output.id }));

  const reopened = reopenTagTest(closed, input.id);
  const revised = project();
  revised.points[0].observedResult = 'Ny registrering';
  revised.points[0].status = 'failed';
  const updated = saveSequence(reopened, 'sequence-1', revised);
  const closedAgain = finishTagTest(updated, { tagId: input.id, id: 'report-2', finishedAt: '2026-12-10T12:00:00.000Z' });
  const [first, second] = tagTestFor(closedAgain, input.id).reports;
  assert.equal(first, tagTestFor(closed, input.id).reports[0]);
  assert.equal(first.sequences[0].project.points[0].status, 'not-tested');
  assert.equal(second.sequences[0].project.points[0].status, 'failed');
  assert.equal(second.sequences[0].project.points[0].observedResult, 'Ny registrering');
  assert.deepEqual([first.version, second.version], [1, 2]);
  assert.deepEqual(parseCatalog(JSON.stringify(closedAgain)), closedAgain);
});

test('legacy workspaces default to open inputs and invalid workflow data is rejected on import', () => {
  const legacy = withSequence();
  delete legacy.groups;
  delete legacy.tagTests;
  const loaded = parseCatalog(JSON.stringify(legacy));
  assert.deepEqual([loaded.groups, loaded.tagTests], [[], []]);
  assert.equal(nextOpenTag(loaded).id, input.id);

  const finished = finishTagTest(groupedCatalog(), { tagId: input.id, id: 'report-1', finishedAt: timestamp });
  const cases = [
    [catalog => { catalog.groups[1].tagIds.push(input.id); }, 'invalid-group'],
    [catalog => { catalog.groups[0].tagIds.push(output.id); }, 'invalid-group'],
    [catalog => { catalog.tagTests[0].closed = 'true'; }, 'invalid-tag-test'],
    [catalog => { catalog.tagTests[0].reports = []; }, 'invalid-tag-test'],
    [catalog => { catalog.tagTests[0].reports[0].version = 2; }, 'invalid-tag-test'],
    [catalog => { catalog.tagTests[0].reports[0].input.id = 'input-3'; }, 'invalid-tag-test'],
    [catalog => { catalog.tagTests[0].reports[0].finishedAt = 'oops'; }, 'invalid-tag-test'],
    [catalog => { catalog.tagTests[0].reports[0].sequences[0].project.points = [null]; }, 'invalid-tag-test']
  ];
  for (const [change, code] of cases) {
    const invalid = structuredClone(finished);
    change(invalid);
    assert.throws(() => parseCatalog(JSON.stringify(invalid)), { code });
  }
});
