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

function digitalProject() {
  const project = legacyProject();
  Object.assign(project.instrument, { signalType: 'digital', digitalStateLabels: [' Fra ', 'Til'] });
  Object.assign(project.instrumentSnapshot, { signalType: 'digital', digitalStateLabels: ['Åben', 'Lukket'] });
  project.interlock.digitalSettings = {
    tripState: 0, checkOpposite: false, includeDelay: false, delaySeconds: null, includeReset: false, resetMode: 'automatic'
  };
  project.interlockSnapshot.digitalSettings = {
    tripState: 1, checkOpposite: true, includeDelay: true, delaySeconds: 2, includeReset: true, resetMode: 'manual'
  };
  const { rawValue, ...legacyPoint } = project.points[0];
  project.points = ['opposite', 'delay', 'trigger', 'reset'].map((digitalStep, index) => {
    const expectedState = Number(digitalStep === 'delay' || digitalStep === 'trigger');
    return {
      ...legacyPoint, id: `tp-${index + 1}`, order: index + 1, digitalStep,
      processValue: expectedState, signalValue: expectedState, observedDigitalState: expectedState,
      ...(digitalStep === 'delay' ? { holdSeconds: 2, observedDelay: 2.1 } : {})
    };
  });
  project.points[3].observedDigitalState = null;
  return project;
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

test('normalizes omitted disabled reset settings in a draft and keeps snapshot choices', () => {
  const project = legacyProject();
  const alarm = {
    level: 'H', kind: 'alarm', direction: 'rising', tripValue: 8,
    delaySeconds: null, includeReset: false
  };
  project.interlock.includeReset = false;
  delete project.interlock.resetValue;
  delete project.interlock.resetMode;
  project.interlock.extraLimits = [{ ...alarm, resetValue: null }];
  project.interlockSnapshot.includeReset = false;
  project.interlockSnapshot.extraLimits = [{ ...alarm, resetValue: 7.5, resetMode: 'manual' }];

  const parsed = parseProject(JSON.stringify(project));
  assert.equal(parsed.interlock.resetValue, null);
  assert.equal(parsed.interlock.resetMode, 'manual');
  assert.equal(parsed.interlock.extraLimits[0].resetValue, null);
  assert.equal(parsed.interlock.extraLimits[0].resetMode, 'automatic');
  assert.equal(parsed.interlockSnapshot.resetValue, 8.5);
  assert.equal(parsed.interlockSnapshot.resetMode, 'manual');
  assert.equal(parsed.interlockSnapshot.extraLimits[0].resetValue, 7.5);
  assert.equal(parsed.interlockSnapshot.extraLimits[0].resetMode, 'manual');
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);
});

test('continues to accept a blank threshold in an enabled reset draft', () => {
  const project = legacyProject();
  project.interlock.resetValue = null;
  project.interlock.extraLimits = [{
    level: 'H', kind: 'alarm', direction: 'rising', tripValue: 8,
    resetValue: null, resetMode: 'automatic', delaySeconds: 0
  }];

  const parsed = parseProject(JSON.stringify(project));
  assert.equal(parsed.interlock.includeReset, true);
  assert.equal(parsed.interlock.resetValue, null);
  assert.equal(parsed.interlock.extraLimits[0].includeReset, true);
  assert.equal(parsed.interlock.extraLimits[0].resetValue, null);
});

test('preserves old reset preparation and new inactive preparation on separate points', () => {
  const project = legacyProject();
  // Archived point metadata belongs to the snapshot even if the draft span changes.
  project.instrument.processMin = 8;
  const { rawValue, ...point } = project.points[0];
  const combinedPoint = { ...point, levelStates: { HH: 'normal', LL: 'normal' }, focusLevel: 'LL', activated: [] };
  project.points = [
    { ...combinedPoint, prepareResetLevels: ['HH'], prepareProcessValue: 6 },
    { ...combinedPoint, id: 'tp-2', order: 2, prepareInactiveLevels: ['HH'], prepareProcessValue: 6 }
  ];

  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.points, project.points);
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);
});

test('rejects inconsistent inactive preparation metadata', () => {
  const changes = [
    { prepareResetLevels: ['HH'] },
    { prepareInactiveLevels: [] },
    { prepareInactiveLevels: ['HH', 'HH'] },
    { prepareInactiveLevels: ['L'] },
    { prepareProcessValue: undefined },
    { prepareProcessValue: 11 }
  ];
  for (const change of changes) {
    const project = legacyProject();
    Object.assign(project.points[0], {
      levelStates: { HH: 'normal', LL: 'normal' }, focusLevel: 'LL', activated: [],
      prepareInactiveLevels: ['HH'], prepareProcessValue: 6,
      ...change
    });
    assert.throws(() => parseProject(JSON.stringify(project)), /Invalid project field: points\[0\]\.prepare/);
  }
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

test('round-trips generic digital labels, settings, steps and observations alongside dormant analog fields', () => {
  const project = digitalProject();
  const parsed = parseProject(JSON.stringify(project));
  for (const [instrument, interlock] of [['instrument', 'interlock'], ['instrumentSnapshot', 'interlockSnapshot']]) {
    assert.equal(parsed[instrument].signalType, 'digital');
    assert.deepEqual(parsed[instrument].digitalStateLabels, project[instrument].digitalStateLabels);
    assert.deepEqual(parsed[interlock].digitalSettings, project[interlock].digitalSettings);
    assert.equal(parsed[interlock].tripValue, project[interlock].tripValue);
    assert.equal(parsed[interlock].resetValue, project[interlock].resetValue);
  }
  assert.deepEqual(parsed.points, project.points);
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);

  parsed.instrument.signalType = '4-20mA';
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);
});

test('digital settings and labels remain optional and fallback snapshots get independent copies', () => {
  const project = digitalProject();
  delete project.instrumentSnapshot;
  delete project.interlockSnapshot;
  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.instrumentSnapshot.digitalStateLabels, parsed.instrument.digitalStateLabels);
  assert.notEqual(parsed.instrumentSnapshot.digitalStateLabels, parsed.instrument.digitalStateLabels);
  assert.deepEqual(parsed.interlockSnapshot.digitalSettings, parsed.interlock.digitalSettings);
  assert.notEqual(parsed.interlockSnapshot.digitalSettings, parsed.interlock.digitalSettings);

  delete project.instrument.digitalStateLabels;
  delete project.interlock.digitalSettings;
  const withoutSettings = parseProject(JSON.stringify(project));
  assert.equal(Object.hasOwn(withoutSettings.instrument, 'digitalStateLabels'), false);
  assert.equal(Object.hasOwn(withoutSettings.interlock, 'digitalSettings'), false);
});

test('legacy NC uses inverted raw signal for canonical digital steps', () => {
  const project = digitalProject();
  project.instrumentSnapshot.signalType = 'digital-nc';
  for (const point of project.points) point.signalValue = 1 - point.processValue;
  assert.deepEqual(parseProject(JSON.stringify(project)).points, project.points);

  project.points[0].signalValue = project.points[0].processValue;
  assert.throws(() => parseProject(JSON.stringify(project)), /\.digitalStep/);
});

test('rejects invalid digital profile shapes and step metadata', () => {
  const changes = [
    [p => { p.instrument.digitalStateLabels = ['Only one']; }, /\.digitalStateLabels/],
    [p => { p.instrument.digitalStateLabels = ['A'.repeat(81), '']; }, /\.digitalStateLabels/],
    [p => { p.instrumentSnapshot.digitalStateLabels = ['', 1]; }, /\.digitalStateLabels/],
    [p => { p.interlock.digitalSettings.tripState = '1'; }, /\.tripState/],
    [p => { p.interlock.digitalSettings.checkOpposite = 0; }, /\.checkOpposite/],
    [p => { p.interlockSnapshot.digitalSettings.includeDelay = null; }, /\.includeDelay/],
    [p => { p.interlockSnapshot.digitalSettings.delaySeconds = '2'; }, /\.delaySeconds/],
    [p => { p.interlock.digitalSettings.includeReset = 'false'; }, /\.includeReset/],
    [p => { p.interlockSnapshot.digitalSettings.resetMode = 'other'; }, /\.resetMode/],
    [p => { p.points[1].observedDigitalState = 2; }, /\.observedDigitalState/],
    [p => { p.points[1].digitalStep = 'unknown'; }, /\.digitalStep/],
    [p => { p.points[1].signalValue = 0; }, /\.digitalStep/],
    [p => { Object.assign(p.points[1], { processValue: 3.25, rawValue: 1 }); }, /\.digitalStep/],
    [p => { Object.assign(p.points[1], { checkType: 'openCircuit', processValue: null, signalValue: null }); }, /\.digitalStep/],
    [p => { p.instrumentSnapshot.signalType = '4-20mA'; }, /\.observedDigitalState/],
    [p => {
      p.instrumentSnapshot.signalType = '4-20mA';
      delete p.points[0].observedDigitalState;
    }, /\.digitalStep/]
  ];
  for (const [change, error] of changes) {
    const project = digitalProject();
    change(project);
    assert.throws(() => parseProject(JSON.stringify(project)), error);
  }
});

test('round-trips a numeric value check and its measured readings', () => {
  const project = legacyProject();
  const { rawValue, ...point } = project.points[0];
  const valueCheck = {
    ...point, id: 'custom-value-check', label: 'Value check', valueCheck: true,
    processValue: 3, signalValue: 8.8, expectedResult: '', observedProcess: 3.1, observedSignal: 8.9
  };
  project.points = [valueCheck];
  const parsed = parseProject(JSON.stringify(project));
  assert.deepEqual(parsed.points, [valueCheck]);
  assert.deepEqual(parseProject(JSON.stringify(parsed)), parsed);

  project.points[0] = { ...valueCheck, checkType: 'custom', processValue: null, signalValue: null };
  assert.throws(() => parseProject(JSON.stringify(project)), /\.valueCheck/);
  project.points[0] = { ...valueCheck, processValue: 0, signalValue: 0 };
  project.instrumentSnapshot.signalType = 'digital-no';
  assert.throws(() => parseProject(JSON.stringify(project)), /\.valueCheck/);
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
