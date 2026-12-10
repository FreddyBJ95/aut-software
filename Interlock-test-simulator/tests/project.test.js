import test from 'node:test';
import assert from 'node:assert/strict';
import { importProject, parseProject } from '../project.js';

const timestamp = '2026-11-24T10:30:00.000Z';

function legacyProject() {
  const instrument = {
    tag: 'PT-101', description: 'Tryktransmitter', location: 'Proceslinje 1', unit: 'bar',
    signalType: '4-20mA', processMin: 0, processMax: 10, rawMin: 0, rawMax: 27648,
    normalMin: 2, normalMax: 8, comment: ''
  };
  const interlock = {
    tag: 'PSHH-101', level: 'HH', direction: 'rising', tripValue: 9, resetValue: 8.5,
    delaySeconds: 2, resetMode: 'manual', expectedAlarm: 'HH alarm',
    expectedActions: 'Stop P-101', testDelta: 1
  };
  return {
    instrument, interlock, instrumentSnapshot: { ...instrument }, interlockSnapshot: { ...interlock },
    points: [{
      id: 'tp-1', order: 1, label: 'På tripgrænsen', processValue: 9, signalValue: 18.4,
      rawValue: 24883.2, expectedResult: 'HH trip forventet', observedResult: 'P-101 stopped',
      status: 'passed', comment: '', testedBy: 'AB', testedAt: timestamp
    }],
    safetyConfirmed: true, simulatorValue: 9, locale: 'no', createdAt: timestamp, updatedAt: timestamp
  };
}

test('removes legacy PLC and normal range fields while preserving results and expected text', () => {
  const project = legacyProject();
  const parsed = parseProject(JSON.stringify(project));
  for (const key of ['instrument', 'instrumentSnapshot']) {
    const { rawMin, rawMax, normalMin, normalMax, ...instrument } = project[key];
    assert.deepEqual(parsed[key], instrument);
  }
  for (const key of ['interlock', 'interlockSnapshot']) {
    const { expectedAlarm, expectedActions, ...settings } = project[key];
    assert.deepEqual(parsed[key], { ...settings, includeReset: true, expectedActions: 'HH alarm\nStop P-101' });
  }
  const { rawValue, ...point } = project.points[0];
  assert.deepEqual(parsed.points, [point]);
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);
});

test('merges expected text in every extra limit and keeps its snapshot separate', () => {
  const project = legacyProject();
  const limit = {
    level: 'H', kind: 'alarm', tag: 'PSH-101', direction: 'rising',
    tripValue: 8, resetValue: 7.5, delaySeconds: 0, resetMode: 'automatic'
  };
  project.interlock.extraLimits = [{ ...limit, expectedAlarm: 'H alarm', expectedActions: 'Registrer alarm\nKontroller lampe' }];
  project.interlockSnapshot.extraLimits = [{ ...limit, expectedAlarm: 'Registreret alarm', expectedActions: '' }];
  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.interlock.extraLimits, [{ ...limit, includeReset: true, expectedActions: 'H alarm\nRegistrer alarm\nKontroller lampe' }]);
  assert.deepEqual(parsed.interlockSnapshot.extraLimits, [{ ...limit, includeReset: true, expectedActions: 'Registreret alarm' }]);
  parsed.interlock.expectedActions = 'Kontroller lampe\n';
  assert.equal(parseProject(JSON.stringify(parsed)).interlock.expectedActions, 'Kontroller lampe\n');
});

test('allows blank or missing interlock IDs and retains saved normal points and reset choices', () => {
  const project = legacyProject();
  delete project.interlock.tag;
  project.interlock.includeReset = false;
  project.interlock.extraLimits = [{
    level: 'H', kind: 'alarm', direction: 'rising', tripValue: 8, resetValue: 7.5,
    resetMode: 'automatic', delaySeconds: 0, includeReset: false
  }];
  Object.assign(project.points[0], { label: 'Normaltilstand', expectedResult: 'Ingen alarm' });
  const parsed = parseProject(JSON.stringify(project));
  assert.equal(parsed.interlock.tag, '');
  assert.equal(parsed.interlock.extraLimits[0].tag, '');
  assert.equal(parsed.interlock.includeReset, false);
  assert.equal(parsed.interlock.extraLimits[0].includeReset, false);
  assert.equal(parsed.interlockSnapshot.tag, 'PSHH-101');
  assert.equal(parsed.interlockSnapshot.includeReset, true);
  assert.equal(parsed.points[0].label, 'Normaltilstand');
  assert.equal(parsed.points[0].status, 'passed');
});

test('copies missing snapshots from the imported configuration', () => {
  const project = legacyProject();
  delete project.instrumentSnapshot;
  delete project.interlockSnapshot;
  project.instrument.tag = 'PT-202';
  project.interlock.tag = 'PSHH-202';

  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.instrumentSnapshot, parsed.instrument);
  assert.deepEqual(parsed.interlockSnapshot, parsed.interlock);
  assert.notEqual(parsed.instrumentSnapshot, parsed.instrument);
  assert.notEqual(parsed.interlockSnapshot, parsed.interlock);
});

test('preserves incomplete draft fields and older measurements with out-of-range values', () => {
  const project = legacyProject();
  project.instrument.processMin = null;
  project.interlock.tripValue = null;
  project.points[0].signalValue = 20.16;
  const parsed = parseProject(JSON.stringify(project));
  assert.equal(parsed.instrument.processMin, null);
  assert.equal(parsed.interlock.tripValue, null);
  assert.equal(parsed.points[0].signalValue, 20.16);
});

test('accepts digital points and positive hold times without PLC fields', () => {
  const project = legacyProject();
  project.instrument.signalType = 'digital-nc';
  project.instrumentSnapshot.signalType = 'digital-no';
  Object.assign(project.points[0], { processValue: 1, signalValue: 1, holdSeconds: 2 });
  delete project.points[0].rawValue;
  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.points, project.points);
});

test('old fractional digital measurements survive a normalized export and reload', () => {
  const project = legacyProject();
  project.instrument.signalType = 'digital-nc';
  project.instrumentSnapshot.signalType = 'digital-no';
  Object.assign(project.points[0], { processValue: 9.25, signalValue: 1 });
  const parsed = parseProject(JSON.stringify(project));
  assert.equal(parsed.points[0].processValue, 9.25);
  assert.equal(parsed.points[0].signalValue, 1);
  assert.equal(parsed.points[0].legacyDigitalPoint, true);
  assert.equal(Object.hasOwn(parsed.points[0], 'rawValue'), false);
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);
});

test('rejects malformed project data before writing or replacing the existing project', () => {
  const saved = JSON.stringify(legacyProject());
  let stored = saved;
  let active = parseProject(stored);
  const rejectedChanges = [
    project => { project.points = [null]; },
    project => {
      project.instrumentSnapshot.signalType = 'digital-no';
      Object.assign(project.points[0], { processValue: 1, signalValue: 2, rawValue: null });
    },
    project => {
      project.instrumentSnapshot.signalType = 'digital-no';
      delete project.points[0].rawValue;
    },
    project => { project.interlock.expectedActions = 123; },
    project => { project.interlock.includeReset = 'false'; },
    project => { project.points[0].status = 'unfinished'; },
    project => { project.points[0].testedAt = 'not a date'; },
    project => { project.points[0].signalValue = '18.4'; },
    project => { project.points[0].holdSeconds = -1; },
    project => { project.points.push({ ...project.points[0] }); },
    project => { project.instrumentSnapshot = []; },
    project => { project.instrument.signalType = 'constructor'; }
  ];

  for (const change of rejectedChanges) {
    const project = legacyProject();
    change(project);
    assert.throws(() => {
      active = importProject(JSON.stringify(project), candidate => { stored = JSON.stringify(candidate); });
    }, TypeError);
    assert.equal(stored, saved);
    assert.deepEqual(active, parseProject(saved));
  }
});

test('returns the replacement only after persistence succeeds', () => {
  let active = legacyProject();
  const replacement = legacyProject();
  replacement.instrument.tag = 'PT-202';
  const jsonText = JSON.stringify(replacement);

  assert.throws(() => {
    active = importProject(jsonText, () => { throw new Error('Storage unavailable'); });
  }, /Storage unavailable/);
  assert.equal(active.instrument.tag, 'PT-101');

  let stored;
  active = importProject(jsonText, candidate => {
    assert.equal(active.instrument.tag, 'PT-101');
    stored = JSON.stringify(candidate);
  });
  assert.equal(active.instrument.tag, 'PT-202');
  assert.deepEqual(parseProject(stored), active);
});
