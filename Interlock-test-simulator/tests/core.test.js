import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSimulation,
  calculateFromField,
  calculateFromProcess,
  generateSequence,
  hasConfiguredReset,
  isTripped,
  overallStatus,
  validateProfile
} from '../core.js';

const instrument = {signalType:'4-20mA',processMin:0,processMax:10};

test('9 bar maps to 90% and 18.4 mA with just the process and signal ranges', () => {
  const result = calculateFromProcess(9, instrument);
  assert.equal(result.process, 9);
  assert.equal(result.percent, 90);
  assert.ok(Math.abs(result.signal - 18.4) < 1e-9);
  assert.deepEqual(Object.keys(result), ['process', 'percent', 'signal']);
  const inverse = calculateFromField('signal', result.signal, instrument);
  assert.ok(Math.abs(inverse.process - 9) < 1e-9);
  assert.ok(Math.abs(calculateFromField('percent', 90, instrument).signal - 18.4) < 1e-9);
  assert.ok(Number.isNaN(calculateFromField('raw', 100, instrument).process));
});

test('rising HH sequence crosses trip then reset in the correct direction', () => {
  const points = generateSequence(instrument,{level:'HH',direction:'rising',tripValue:9,resetValue:8.5},1);
  assert.deepEqual(points.map(p=>Number(p.processValue.toFixed(1))),[8.9,9,9.1,8.6,8.5,8.4]);
  assert.ok(points.every(point => !Object.hasOwn(point, 'rawValue')));
});

test('falling LL sequence crosses trip then reset in the correct direction', () => {
  const points = generateSequence(instrument,{level:'LL',direction:'falling',tripValue:1,resetValue:1.5},1);
  assert.deepEqual(points.map(p=>Number(p.processValue.toFixed(1))),[1.1,1,.9,1.4,1.5,1.6]);
});

test('one failed point makes the overall report failed', () => {
  assert.equal(overallStatus([{status:'passed'},{status:'failed'},{status:'not-tested'}]),'failed');
});

const rising = { level: 'HH', direction: 'rising', tripValue: 9, resetValue: 8.5 };

test('analog tests start before the trip and ignore historical normal-range settings', () => {
  const legacyInstrument = { ...instrument, normalMin: 5, normalMax: 6 };
  const lowTrip = { ...rising, tripValue: 4, resetValue: 3.5 };
  const [beforeTrip] = generateSequence(legacyInstrument, lowTrip);
  assert.equal(beforeTrip.label, 'Lige før trip');
  assert.equal(beforeTrip.processValue, 3.9);
  assert.equal(isTripped(beforeTrip.processValue, lowTrip, instrument), false);

  const highTrip = { ...rising, direction: 'falling', tripValue: 6, resetValue: 7 };
  const [beforeLowTrip] = generateSequence(legacyInstrument, highTrip);
  assert.equal(beforeLowTrip.processValue, 6.1);
  assert.equal(isTripped(beforeLowTrip.processValue, highTrip, instrument), false);
});

test('sequence refuses invalid scaling, reset order, and out-of-range test points', () => {
  const invalidCases = [
    [{ ...instrument, processMax: 0 }, rising, 1, /Procesmaksimum/],
    [instrument, { ...rising, resetValue: 9.5 }, 1, /forkerte side/],
    [instrument, { ...rising, tripValue: 10 }, 1, /uden for måleområdet/],
    [instrument, rising, 0, /større end nul/],
    [instrument, rising, 1e-19, /for lille/]
  ];
  for (const [profile, interlock, distance, message] of invalidCases) {
    assert.match(validateProfile(profile, interlock, distance), message);
    assert.throws(() => generateSequence(profile, interlock, distance), message);
  }
  const points = generateSequence(instrument, rising, 10);
  assert.ok(points.every(point => point.signalValue >= 4 && point.signalValue <= 20));
  const approach = points.find(point => point.label === 'Tilbage mod reset');
  assert.ok(approach.processValue > rising.resetValue && approach.processValue < rising.tripValue);
});

test('digital contact state is binary, with opposite NO/NC states', () => {
  const no = { signalType: 'digital-no' };
  const nc = { signalType: 'digital-nc' };
  assert.deepEqual([0, 1].map(value => calculateFromProcess(value, no).signal), [0, 1]);
  assert.deepEqual([0, 1].map(value => calculateFromProcess(value, nc).signal), [1, 0]);
  assert.deepEqual(calculateFromProcess(0, nc), { process: 0, percent: 0, signal: 1 });
  assert.ok(Number.isNaN(calculateFromProcess(0.5, nc).signal));
  assert.equal(calculateFromField('signal', 0, nc).process, 1);
  assert.ok(Number.isNaN(calculateFromField('raw', 1, no).process));
  for (const direction of ['rising', 'falling']) {
    const interlock = { direction, level: 'HH', resetMode: 'automatic' };
    const points = generateSequence(nc, interlock);
    const tripsOn = direction === 'rising' ? 1 : 0;
    assert.deepEqual(points.map(point => point.processValue), [tripsOn, 1 - tripsOn]);
    assert.deepEqual(points.map(point => point.signalValue), [1 - tripsOn, tripsOn]);
    assert.ok(points.every(point => !Object.hasOwn(point, 'rawValue')));
  }
});

test('omitting reset removes only its test points and keeps live reset behavior', () => {
  const lock = { ...rising, resetValue: 0.05, resetMode: 'manual', includeReset: false };
  assert.match(validateProfile(instrument, { ...lock, includeReset: true }), /uden for måleområdet/);
  const points = generateSequence(instrument, lock);
  assert.deepEqual(points.map(point => point.label), ['Lige før trip', 'På tripgrænsen', 'Lige efter trip']);
  const trip = advanceSimulation(null, 9, instrument, lock, { now: 1 });
  const returnState = advanceSimulation(trip, 0.05, instrument, lock, { now: 2 });
  assert.equal(returnState.phase, 'ready-to-reset');
  assert.equal(advanceSimulation(returnState, 0.05, instrument, lock, { now: 3, requestReset: true }).phase, 'normal');
  const digital = generateSequence({ signalType: 'digital-nc' }, { ...lock, delaySeconds: 2 });
  assert.deepEqual(digital.map(point => point.label), ['Skift til triptilstand', 'Trip efter forsinkelse']);
});

test('a skipped reset accepts missing or unusable thresholds and keeps the live trip latched', () => {
  for (const resetValue of [undefined, null, 9.5, -0.1]) {
    const lock = { ...rising, resetValue, resetMode: 'manual', includeReset: false };
    assert.equal(validateProfile(instrument, lock), null);
    assert.ok(validateProfile(instrument, { ...lock, includeReset: true }));
    assert.equal(hasConfiguredReset(instrument, lock), false);
    const points = generateSequence(instrument, lock);
    assert.deepEqual(points.map(point => point.label), ['Lige før trip', 'På tripgrænsen', 'Lige efter trip']);
    const trip = advanceSimulation(null, 9, instrument, lock, { now: 1 });
    const after = advanceSimulation(trip, 0, instrument, lock, { now: 2, requestReset: true });
    assert.equal(after.phase, 'tripped');
  }
  const valid = { ...rising, resetMode: 'automatic', includeReset: false };
  assert.equal(hasConfiguredReset(instrument, valid), true);
  const trip = advanceSimulation(null, 9, instrument, valid, { now: 1 });
  assert.equal(advanceSimulation(trip, 8.5, instrument, valid, { now: 2 }).phase, 'normal');
});

test('the live simulator honors trip delay, hysteresis and a separate manual reset', () => {
  const interlock = { ...rising, resetMode: 'manual', delaySeconds: 2 };
  const step = (state, value, now, requestReset = false) =>
    advanceSimulation(state, value, instrument, interlock, { now, requestReset });
  let state = step(null, 9, 0);
  assert.deepEqual(state, { phase: 'pending', pendingSince: 0, remainingSeconds: 2 });
  state = step(state, 8.9, 1900);
  assert.equal(state.phase, 'normal');
  state = step(state, 9, 2000);
  state = step(state, 9.1, 3999);
  assert.equal(state.phase, 'pending');
  state = step(state, 9.1, 4000);
  assert.equal(state.phase, 'tripped');
  state = step(state, 8.7, 4001, true);
  assert.equal(state.phase, 'tripped');
  state = step(state, 8.5, 4002);
  assert.equal(state.phase, 'ready-to-reset');
  state = step(state, 8.4, 4003, true);
  assert.equal(state.phase, 'normal');
});

test('automatic reset releases at the falling reset boundary', () => {
  const falling = { direction: 'falling', tripValue: 1, resetValue: 1.5, resetMode: 'automatic' };
  let state = advanceSimulation(null, 1, instrument, falling, { now: 0 });
  assert.equal(state.phase, 'tripped');
  state = advanceSimulation(state, 1.49, instrument, falling, { now: 1 });
  assert.equal(state.phase, 'tripped');
  state = advanceSimulation(state, 1.5, instrument, falling, { now: 2 });
  assert.equal(state.phase, 'normal');
});

test('simulation tolerates floating-point round-off at thresholds only', () => {
  const interlock = { ...rising, tripValue: 0.3, resetValue: 0.2 };
  assert.equal(isTripped(0.1 * 3, interlock, instrument), true);
  assert.equal(isTripped(0.3 - Number.EPSILON / 2, interlock, instrument), true);
  assert.equal(isTripped(0.2999999, interlock, instrument), false);
  const zeroBasedTrip = { ...interlock, tripValue: 0, resetValue: -0.2 };
  const bipolar = { ...instrument, processMin: -1, processMax: 2 };
  const signalAtTrip = calculateFromProcess(0, bipolar).signal;
  const inferredProcess = calculateFromField('signal', signalAtTrip, bipolar).process;
  assert.equal(isTripped(inferredProcess, zeroBasedTrip, bipolar), true);
  assert.equal(isTripped(-1e-7, zeroBasedTrip, bipolar), false);
});

test('plan separates the immediate trip condition, elapsed delay and manual reset', () => {
  const points = generateSequence(instrument, { ...rising, delaySeconds: 2, resetMode: 'manual' });
  const boundary = points.find(point => point.label === 'På tripgrænsen');
  const delayed = points.find(point => point.label === 'Trip efter forsinkelse');
  const ready = points.find(point => point.label === 'På resetgrænsen');
  assert.equal(boundary.processValue, delayed.processValue);
  assert.equal(boundary.expectedResult, 'Forsinkelse aktiv — intet trip endnu');
  assert.equal(delayed.holdSeconds, 2);
  assert.equal(delayed.expectedResult, 'HH trip forventet');
  assert.equal(ready.expectedResult, 'Reset mulig — afventer manuel reset');
  assert.equal(points.at(-1).label, 'Manuel reset');
  assert.equal(points.at(-1).expectedResult, 'Interlock reset');
});
