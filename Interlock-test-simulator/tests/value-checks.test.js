import assert from 'node:assert/strict';
import test from 'node:test';
import { makeValueCheck, retainValueChecks } from '../value-checks.js';

const temperature = { signalType: 'pt100', processMin: 0, processMax: 200, unit: '°C' };
const pressure = { signalType: '4-20mA', processMin: 0, processMax: 10, unit: 'bar' };
const generated = (label, id, focusLevel) => ({ label, id: 'tp-' + id, focusLevel });
const configured = (measurementId, processValue, instrument = pressure) => ({
  ...makeValueCheck({ id: `measurement-${measurementId}`, processValue, instrument }), measurementId
});

test('spot-check values use the instrument signal range without an interlock expectation', () => {
  const icePoint = makeValueCheck({ id: 'custom-zero', processValue: 0, instrument: temperature });
  const hotPoint = makeValueCheck({ id: 'custom-hot', processValue: 200, instrument: temperature, label: 'High point' });
  const pressurePoint = makeValueCheck({ id: 'custom-pressure', processValue: 5, instrument: pressure });

  assert.equal(icePoint.signalValue, 100);
  assert.ok(Math.abs(hotPoint.signalValue - 175.856) < 0.000001);
  assert.equal(hotPoint.label, 'High point');
  assert.equal(pressurePoint.signalValue, 12);
  assert.equal(pressurePoint.valueCheck, true);
  assert.equal(pressurePoint.expectedResult, '');
  assert.equal(pressurePoint.status, 'not-tested');
  assert.equal(makeValueCheck({ id: 'custom-outside', processValue: 11, instrument: pressure }), null);
});

test('compatible checks keep measured results and their order when interlock points are regenerated', () => {
  const zero = { ...makeValueCheck({ id: 'custom-zero', processValue: 0, instrument: temperature }),
    observedProcess: 0.3, observedSignal: 100.1, status: 'passed' };
  const hot = makeValueCheck({ id: 'custom-hot', processValue: 200, instrument: temperature });
  const newStart = generated('Normaltilstand', 'new-1');
  const newTrip = generated('På tripgrænsen', 'new-2', 'HH');
  const newEnd = generated('Efter reset', 'new-3');
  const old = [zero, generated('Normaltilstand', 'old-1'), generated('På tripgrænsen', 'old-2', 'HH'),
    hot, generated('Efter reset', 'old-3')];
  const { points, retained, excluded } = retainValueChecks(old, [newStart, newTrip, newEnd], temperature, temperature);

  assert.deepEqual(points.map(point => point.id), [zero.id, newStart.id, newTrip.id, hot.id, newEnd.id]);
  assert.deepEqual(points.map(point => point.order), [1, 2, 3, 4, 5]);
  assert.equal(points[0].observedProcess, 0.3);
  assert.equal(points[0].observedSignal, 100.1);
  assert.equal(points[0].status, 'passed');
  assert.equal(retained, 2);
  assert.equal(excluded, 0);
});

test('a change in nominal signal excludes the check from the regenerated sequence', () => {
  const check = makeValueCheck({ id: 'custom-pressure', processValue: 5, instrument: pressure });
  const result = retainValueChecks([check], [], pressure, { ...pressure, processMax: 20 });

  assert.deepEqual(result, { points: [], retained: 0, excluded: 1 });
});

test('regeneration retains configured observations by measurement ID and legacy checks by their anchors', () => {
  const primary = configured('primary', 5);
  const duplicateValue = configured('other', 5);
  const savedPrimary = Object.freeze({ ...primary, status: 'passed', testedBy: 'F', observedProcess: 5.1, observedSignal: 12.06 });
  const manual = { ...makeValueCheck({ id: 'custom-old', processValue: 3, instrument: pressure, label: 'Start' }), status: 'failed' };
  const previous = [generated('På tripgrænsen', 'old'), savedPrimary, manual, duplicateValue];
  const next = [generated('På tripgrænsen', 'new'), primary, duplicateValue];
  const { points, retained, excluded } = retainValueChecks(previous, next, pressure, pressure);

  assert.deepEqual(points.map(p => [p.id, p.order, p.status]), [
    ['tp-new', 1, undefined], ['measurement-primary', 2, 'passed'],
    ['custom-old', 3, 'failed'], ['measurement-other', 4, 'not-tested']
  ]);
  assert.deepEqual([points[1].testedBy, points[1].observedProcess, points[1].observedSignal], ['F', 5.1, 12.06]);
  assert.equal(primary.status, 'not-tested');
  assert.equal(retained, 3);
  assert.equal(excluded, 0);
});

test('changed or removed configured checks exclude recordings and discard empty drafts without confirmation', () => {
  const previous = [
    { ...configured('changed', 8), status: 'passed' },
    { ...configured('removed-recorded', 0), observedProcess: 0 },
    configured('removed-draft', 6),
    configured('changed-draft', 4)
  ];
  const next = [configured('changed', 7), configured('changed-draft', 3)];
  const { points, retained, excluded } = retainValueChecks(previous, next, pressure, pressure);
  assert.deepEqual(points.map(p => [p.measurementId, p.processValue, p.status]), [
    ['changed', 7, 'not-tested'], ['changed-draft', 3, 'not-tested']
  ]);
  assert.equal(retained, 0);
  assert.equal(excluded, 2);
});

test('configured readings are excluded when their measurement path has changed', () => {
  const saved = { ...configured('primary', 5), observedSignal: 12 };
  const newScale = { ...pressure, processMax: 20 };
  const newUnit = { ...pressure, unit: 'kPa' };
  for (const instrument of [newScale, newUnit]) {
    const fresh = configured('primary', 5, instrument);
    const result = retainValueChecks([saved], [fresh], pressure, instrument);
    assert.deepEqual(result, { points: [{ ...fresh, order: 1 }], retained: 0, excluded: 1 });
  }
});
