import test from 'node:test';
import assert from 'node:assert/strict';
import { lastTechnician, latestInstrumentSettings, nextUntestedPoint } from '../sequence-workflow.js';

test('linked drafts reuse only the latest usable instrument settings on their own input', () => {
  const pressure = { signalType: '4-20mA', processMin: 0, processMax: 10, unit: 'bar' };
  const contact = { signalType: 'digital-nc', processMin: null, processMax: null, unit: '' };
  const sequence = (linkId, date, settings) => ({ linkId, project: {
    updatedAt: `2026-12-${date}T12:00:00.000Z`,
    instrument: { ...settings, tag: 'Tag', description: 'Other test', digitalStateLabels: ['0', '1'] },
    interlock: { tripValue: 7, expectedActions: 'Old action' }
  } });
  const catalog = {
    links: [
      { id: 'a-first', inputId: 'a', outputId: 'valve' }, { id: 'a-else', inputId: 'a', outputId: 'alarm' },
      { id: 'b-link', inputId: 'b', outputId: 'alarm' }
    ],
    sequences: [
      sequence('a-else', '08', contact), sequence('a-first', '07', pressure),
      sequence('b-link', '10', { ...pressure, processMax: 16 }),
      sequence('a-first', '09', { ...pressure, processMin: null })
    ]
  };
  assert.deepEqual(latestInstrumentSettings(catalog, 'a'), contact);
  assert.deepEqual(latestInstrumentSettings(catalog, 'b'), { ...pressure, processMax: 16 });
  assert.equal(latestInstrumentSettings(catalog, 'alarm'), null);
  assert.equal(latestInstrumentSettings(catalog, 'missing'), null);
});

test('passing opens the next untested point, skipping completed points and returning to earlier gaps', () => {
  const points = [
    { id: 'first', status: 'not-tested' }, { id: 'second', status: 'passed' },
    { id: 'third', status: 'failed' }, { id: 'fourth', status: 'not-tested' }
  ];
  assert.equal(nextUntestedPoint(points, 'second').id, 'fourth');
  assert.equal(nextUntestedPoint(points, 'fourth').id, 'first');
  assert.equal(nextUntestedPoint(points.slice(1, 3), 'second'), undefined);
});

test('technician suggestions come from the most recent named result of the current sequence', () => {
  const points = [
    { testedBy: ' AB ', testedAt: '2026-12-12T10:00:00.000Z' },
    { testedBy: '', testedAt: '2026-12-12T11:00:00.000Z' },
    { testedBy: 'CD', testedAt: '2026-12-12T09:00:00.000Z' }
  ];
  assert.equal(lastTechnician(points), 'AB');
  assert.equal(lastTechnician([{ testedBy: ' Draft entry ', testedAt: '' }]), 'Draft entry');
  assert.equal(lastTechnician([]), '');
});
