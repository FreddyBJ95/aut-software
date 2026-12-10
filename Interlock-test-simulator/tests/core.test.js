import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSimulation,
  calculateFromField,
  calculateFromProcess,
  digitalSettingsFor,
  generateSequence,
  hasConfiguredReset,
  isTripped,
  newDigitalSettings,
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
  for (const sensor of [no, nc]) {
    for (const direction of ['rising', 'falling']) {
      const interlock = { direction, level: 'HH', resetMode: 'automatic' };
      const points = generateSequence(sensor, interlock);
      const tripsOn = direction === 'rising' ? 1 : 0;
      const rawTripState = sensor === nc ? 1 - tripsOn : tripsOn;
      assert.equal(digitalSettingsFor(sensor, interlock).tripState, rawTripState);
      assert.deepEqual(points.map(point => point.processValue), [tripsOn, 1 - tripsOn]);
      assert.deepEqual(points.map(point => point.signalValue), [rawTripState, 1 - rawTripState]);
      assert.ok(points.every(point => !Object.hasOwn(point, 'rawValue')));
    }
  }
});

test('new digital profiles generate just the chosen PLC or contact state and its expected action', () => {
  for (const [signalType, defaultState] of [['digital', 1], ['digital-no', 1], ['digital-nc', 0]]) {
    const sensor = { signalType };
    const profile = newDigitalSettings(sensor);
    assert.deepEqual(profile, {
      tripState: defaultState, checkOpposite: false, includeDelay: false, delaySeconds: null,
      includeReset: false, resetMode: 'automatic'
    });
    for (const tripState of [0, 1]) {
      const interlock = { digitalSettings: { ...profile, tripState }, expectedActions: ' Luk ventilen\nKontrollér tilbagemelding ' };
      const points = generateSequence(sensor, interlock);
      assert.equal(points.length, 1);
      const [point] = points;
      assert.equal(point.digitalStep, 'trigger');
      assert.equal(point.expectedResult, 'Luk ventilen\nKontrollér tilbagemelding');
      assert.equal(point.signalValue, tripState);
      assert.equal(point.processValue, signalType === 'digital-nc' ? 1 - tripState : tripState);
      assert.equal(calculateFromField('signal', tripState, sensor).process, point.processValue);
      assert.equal(advanceSimulation(null, 1 - point.processValue, sensor, interlock).phase, 'normal');
      assert.equal(advanceSimulation(null, point.processValue, sensor, interlock).phase, 'tripped');
    }
  }
});

test('optional digital tests verify the opposite state, measure delay, then verify action and manual reset', () => {
  const sensor = { signalType: 'digital-nc' };
  const digitalSettings = {
    ...newDigitalSettings(sensor), tripState: 1, checkOpposite: true, includeDelay: true,
    delaySeconds: 1.25, includeReset: true, resetMode: 'manual'
  };
  const interlock = { digitalSettings, direction: 'rising', delaySeconds: 10, resetMode: 'automatic' };
  const points = generateSequence(sensor, interlock);
  assert.deepEqual(points.map(point => point.digitalStep), ['opposite', 'delay', 'trigger', 'reset']);
  assert.deepEqual(points.map(point => point.signalValue), [0, 1, 1, 0]);
  assert.deepEqual(points.map(point => point.processValue), [1, 0, 0, 1]);
  assert.deepEqual(points.map(point => point.holdSeconds), [undefined, 1.25, undefined, undefined]);
  assert.equal(points[2].expectedResult, 'Trip og forventet handling');
  assert.match(points[3].expectedResult, /manuel reset/);

  const step = (state, value, now, requestReset = false) =>
    advanceSimulation(state, value, sensor, interlock, { now, requestReset });
  let state = step(null, 0, 0);
  assert.deepEqual(state, { phase: 'pending', pendingSince: 0, remainingSeconds: 1.25 });
  state = step(state, 1, 1000);
  assert.equal(state.phase, 'normal');
  state = step(state, 0, 2000);
  state = step(state, 0, 3249);
  assert.equal(state.phase, 'pending');
  state = step(state, 0, 3250, true);
  assert.equal(state.phase, 'tripped');
  state = step(state, 1, 3251);
  assert.equal(state.phase, 'ready-to-reset');
  assert.equal(step(state, 1, 3252, true).phase, 'normal');
});

test('digital delay must be positive when enabled and omitted options do not add sequence points', () => {
  const sensor = { signalType: 'digital' };
  const digitalSettings = newDigitalSettings(sensor);
  const lock = { digitalSettings };
  assert.throws(() => generateSequence(sensor, { digitalSettings: { ...digitalSettings, tripState: '1' } }), /digital testprofil/);
  for (const delaySeconds of [null, 0, -0.1, NaN, Number.MAX_VALUE]) {
    const settings = { ...digitalSettings, delaySeconds };
    assert.deepEqual(generateSequence(sensor, { digitalSettings: settings }).map(point => point.digitalStep), ['trigger']);
    assert.throws(() => generateSequence(sensor, { digitalSettings: { ...settings, includeDelay: true } }), /tripforsinkelse/);
  }
  const immediate = { ...lock, digitalSettings: { ...digitalSettings, delaySeconds: 8 } };
  const tripped = advanceSimulation(null, 1, sensor, immediate, { now: 0 });
  assert.equal(tripped.phase, 'tripped');
  assert.equal(advanceSimulation(tripped, 0, sensor, immediate, { now: 1 }).phase, 'normal');
  const manual = { digitalSettings: { ...digitalSettings, resetMode: 'manual' } };
  assert.equal(advanceSimulation(tripped, 0, sensor, manual, { now: 1 }).phase, 'ready-to-reset');
  assert.deepEqual(generateSequence(sensor, manual).map(point => point.digitalStep), ['trigger']);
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
  const sensor = { signalType: 'digital-nc' };
  const legacy = { ...lock, delaySeconds: 2 };
  const digital = generateSequence(sensor, legacy);
  assert.deepEqual(digital.map(point => point.digitalStep), ['delay', 'trigger']);
  const digitalPending = advanceSimulation(null, 1, sensor, legacy, { now: 0 });
  assert.equal(digitalPending.remainingSeconds, 2);
  const digitalTrip = advanceSimulation(digitalPending, 1, sensor, legacy, { now: 2000 });
  assert.equal(advanceSimulation(digitalTrip, 0, sensor, legacy, { now: 2001 }).phase, 'ready-to-reset');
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
