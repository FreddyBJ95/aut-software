import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogStatus, sequenceProgress } from '../catalog-status.js';

const sequence = (id, linkId, statuses) => ({
  id, linkId, name: `Sequence ${id}`,
  project: { points: statuses.map(status => ({ status })) }
});

test('sequence outcome and completion distinguish a partial failure from a tested failure', () => {
  const progress = statuses => sequenceProgress(sequence('a', 'link', statuses));
  assert.deepEqual(progress([]), { total: 0, done: 0, complete: false, status: 'not-started' });
  assert.deepEqual(progress(['not-tested']), { total: 1, done: 0, complete: false, status: 'not-started' });
  assert.deepEqual(progress(['passed', 'not-tested']), { total: 2, done: 1, complete: false, status: 'running' });
  assert.deepEqual(progress(['failed', 'not-tested']), { total: 2, done: 1, complete: false, status: 'failed' });
  assert.deepEqual(progress(['failed', 'passed']), { total: 2, done: 2, complete: true, status: 'failed' });
  assert.deepEqual(progress(['passed', 'passed']), { total: 2, done: 2, complete: true, status: 'passed' });
});

test('aggregates both sides without counting linked sequences twice and lists all matching sequences', () => {
  const tags = [
    { id: 'input-a', kind: 'input', tag: 'PT-10' }, { id: 'input-b', kind: 'input', tag: 'PT-11' },
    { id: 'output-a', kind: 'output', tag: 'XV-10' }, { id: 'output-b', kind: 'output', tag: 'XV-11' },
    { id: 'unlinked', kind: 'output', tag: 'XV-12' }
  ];
  const links = [
    { id: 'link-a', inputId: 'input-a', outputId: 'output-a' },
    { id: 'link-b', inputId: 'input-b', outputId: 'output-a' },
    { id: 'link-c', inputId: 'input-b', outputId: 'output-b' }
  ];
  const sequences = [
    sequence('draft', 'link-a', []), sequence('pass', 'link-a', ['passed']),
    sequence('progress', 'link-b', ['passed', 'not-tested']),
    sequence('part-fail', 'link-b', ['failed', 'not-tested']),
    sequence('complete-fail', 'link-b', ['failed']), sequence('pass-again', 'link-c', ['passed'])
  ];
  const status = buildCatalogStatus({ tags, links, sequences });
  assert.deepEqual([status.done, status.total], [3, 6]);
  assert.deepEqual([...status.byTag], [
    ['input-a', { linkCount: 1, status: 'running' }], ['input-b', { linkCount: 2, status: 'failed' }],
    ['output-a', { linkCount: 2, status: 'failed' }], ['output-b', { linkCount: 1, status: 'passed' }],
    ['unlinked', { linkCount: 0, status: 'not-started' }]
  ]);
  assert.deepEqual(status.byStatus.failed.map(({ sequence, input, output }) => [sequence.id, input.tag, output.tag]), [
    ['part-fail', 'PT-11', 'XV-10'], ['complete-fail', 'PT-11', 'XV-10']
  ]);
  assert.equal(status.byStatus['not-started'][0].link, links[0]);
});
