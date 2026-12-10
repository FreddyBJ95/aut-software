import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addGroup, addLink, addSequence, addTag, assignGroup, emptyCatalog, finishTagTest,
  parseCatalog, reopenTagTest, saveSequence
} from '../catalog.js';
import { buildProjectReport } from '../project-report.js';

const finishedAt = '2026-12-10T10:00:00.000Z';

function project(tag, statuses) {
  return {
    instrument: { tag, signalType: '4-20mA', processMin: 0, processMax: 10, unit: 'bar' },
    interlock: {
      level: 'HH', direction: 'rising', tripValue: 9, resetValue: 8.5, resetMode: 'manual', testDelta: 1
    },
    createdAt: finishedAt,
    points: statuses.map((status, index) => ({
      id: `point-${index}`, order: index + 1, label: 'Trip check', expectedResult: 'Ventil lukket',
      processValue: 9, signalValue: 18.4, status
    }))
  };
}

function linkedCatalog() {
  let catalog = addTag(emptyCatalog(), { id: 'input', kind: 'input', tag: 'PT-1' });
  catalog = addTag(catalog, { id: 'valve', kind: 'output', tag: 'XV-1' });
  return addLink(catalog, { id: 'valve-link', inputId: 'input', outputId: 'valve' });
}

test('aggregates every input in group order, keeps sequence order, and counts all point outcomes', () => {
  let catalog = linkedCatalog();
  catalog = addTag(catalog, { id: 'missing', kind: 'input', tag: 'PT-2' });
  catalog = addTag(catalog, { id: 'other', kind: 'input', tag: 'PT-3' });
  catalog = addTag(catalog, { id: 'pump', kind: 'output', tag: 'P-1' });
  catalog = addTag(catalog, { id: 'unlinked', kind: 'output', tag: 'PT-1' });
  catalog = addTag(catalog, { id: 'no-sequence', kind: 'output', tag: 'P-2' });
  catalog = addGroup(catalog, { id: 'start', name: 'Opstart' });
  catalog = addGroup(catalog, { id: 'end', name: 'Efterprøvning' });
  catalog = assignGroup(catalog, ['other', 'missing'], 'start');
  catalog = assignGroup(catalog, ['input'], 'end');
  catalog = addLink(catalog, { id: 'pump-link', inputId: 'input', outputId: 'pump' });
  catalog = addLink(catalog, { id: 'other-link', inputId: 'other', outputId: 'valve' });
  catalog = addLink(catalog, { id: 'missing-link', inputId: 'missing', outputId: 'no-sequence' });
  catalog = addSequence(catalog, { id: 'draft', name: 'Stop pumpe', linkId: 'pump-link', project: project('PT-1', []) });
  catalog = addSequence(catalog, {
    id: 'mixed', name: 'Luk ventil', linkId: 'valve-link', project: project('PT-1', ['passed', 'failed', 'not-tested'])
  });
  catalog = addSequence(catalog, { id: 'checked', name: 'Luk ventil', linkId: 'other-link', project: project('PT-3', ['passed']) });

  const report = buildProjectReport(catalog);
  assert.deepEqual(report.tags.map(tag => [tag.input.id, tag.order, tag.group.id, tag.status, tag.missing]), [
    ['other', 1, 'start', 'passed', false], ['missing', 2, 'start', 'not-tested', true], ['input', 3, 'end', 'failed', false]
  ]);
  assert.deepEqual(report.tags[2].sequences.map(sequence => [sequence.id, sequence.order, sequence.status]), [
    ['draft', 1, 'not-tested'], ['mixed', 2, 'failed']
  ]);
  const [, mixed] = report.tags[2].sequences;
  assert.deepEqual([mixed.name, mixed.input.tag, mixed.output.tag], ['Luk ventil', 'PT-1', 'XV-1']);
  assert.equal(mixed.project, catalog.sequences[1].project);
  assert.deepEqual(mixed.counts, { points: 3, passed: 1, failed: 1, untested: 1 });
  assert.deepEqual(report.untestedOutputs.map(tag => tag.id), ['unlinked', 'no-sequence']);
  assert.deepEqual(report.counts, {
    tags: 3, closedTags: 0, missingTags: 1, unfinishedTags: 2,
    sequences: 3, drafts: 1, unfinishedSequences: 2, untestedOutputs: 2,
    points: 4, passed: 2, failed: 1, untested: 1
  });
  assert.equal(report.status, 'failed');
});

test('closed inputs use only their latest archive, while reopened inputs immediately use live records', () => {
  const initial = addSequence(linkedCatalog(), {
    id: 'sequence', name: 'Ventiltest', linkId: 'valve-link', project: project('PT-1', ['not-tested'])
  });
  const first = finishTagTest(initial, { tagId: 'input', id: 'report-1', finishedAt });
  const reopened = reopenTagTest(first, 'input');
  const revised = saveSequence(reopened, 'sequence', project('PT-1', ['failed']));
  const second = finishTagTest(revised, { tagId: 'input', id: 'report-2', finishedAt });
  const imported = parseCatalog(JSON.stringify({ ...second, sequences: initial.sequences }));

  const closedReport = buildProjectReport(imported);
  const [closed] = closedReport.tags;
  assert.equal(closed.closed, true);
  assert.equal(closed.archivedReport.id, 'report-2');
  assert.equal(closed.archivedReport.version, 2);
  assert.equal(closed.sequences[0].id, 'sequence');
  assert.equal(closed.sequences[0].project, imported.tagTests[0].reports[1].sequences[0].project);
  assert.equal(closedReport.counts.closedTags, 1);
  assert.equal(closedReport.counts.unfinishedTags, 0);
  assert.equal(closedReport.counts.failed, 1);
  assert.equal(closedReport.counts.untested, 0);

  const liveReport = buildProjectReport(reopenTagTest(imported, 'input'));
  const [live] = liveReport.tags;
  assert.equal(live.closed, false);
  assert.equal(live.archivedReport, null);
  assert.equal(live.group, null);
  assert.equal(live.sequences[0].project, imported.sequences[0].project);
  assert.equal(liveReport.counts.closedTags, 0);
  assert.equal(liveReport.counts.unfinishedTags, 1);
  assert.equal(liveReport.counts.failed, 0);
  assert.equal(liveReport.counts.untested, 1);
});

test('a report passes only when everything in the plan has coverage and is tested', () => {
  assert.equal(buildProjectReport(emptyCatalog()).status, 'not-tested');
  const passed = addSequence(linkedCatalog(), {
    id: 'sequence', name: 'Ventiltest', linkId: 'valve-link', project: project('PT-1', ['passed'])
  });
  assert.equal(buildProjectReport(passed).status, 'passed');
  const extraOutput = addTag(passed, { id: 'pump', kind: 'output', tag: 'P-1' });
  assert.equal(buildProjectReport(extraOutput).status, 'not-tested');
  const draft = addSequence(passed, { id: 'draft', name: 'Gentest', linkId: 'valve-link', project: project('PT-1', []) });
  assert.equal(buildProjectReport(draft).status, 'not-tested');
});
