import { resistance, temperature } from './rtd.js';

export const signalRanges = {
  '4-20mA': { min: 4, max: 20, unit: 'mA', label: '4–20 mA' },
  '0-20mA': { min: 0, max: 20, unit: 'mA', label: '0–20 mA' },
  '0-10V': { min: 0, max: 10, unit: 'V', label: '0–10 V' },
  '2-10V': { min: 2, max: 10, unit: 'V', label: '2–10 V' },
  pt100: { r0: 100, unit: 'Ω', label: 'Pt100' },
  pt1000: { r0: 1000, unit: 'Ω', label: 'Pt1000' },
  digital: { min: 0, max: 1, unit: '', label: 'Digital (0/1)', digital: true },
  'digital-no': { min: 0, max: 1, unit: 'kontakt', label: 'Digital NO', digital: true },
  'digital-nc': { min: 0, max: 1, unit: 'kontakt', label: 'Digital NC', digital: true }
};

export function linearScale(value, inputMin, inputMax, outputMin, outputMax) {
  if (![value, inputMin, inputMax, outputMin, outputMax].every(Number.isFinite) || inputMax === inputMin) return NaN;
  return outputMin + ((value - inputMin) / (inputMax - inputMin)) * (outputMax - outputMin);
}

function isDigital(instrument) {
  return Boolean(signalRanges[instrument?.signalType]?.digital);
}

function digitalMappedValue(value, instrument) {
  return instrument.signalType === 'digital-nc' ? 1 - value : value;
}

function digitalResult(actuation, instrument) {
  return {
    process: actuation,
    percent: actuation * 100,
    signal: digitalMappedValue(actuation, instrument)
  };
}

export function calculateFromProcess(value, instrument) {
  if (isDigital(instrument)) {
    return value === 0 || value === 1
      ? digitalResult(value, instrument)
      : { process: NaN, percent: NaN, signal: NaN };
  }
  const range = signalRanges[instrument.signalType];
  const percent = linearScale(value, instrument.processMin, instrument.processMax, 0, 100);
  if (range?.r0) {
    const signal = resistance(value, range.r0);
    return Number.isFinite(signal)
      ? { process: value, percent, signal }
      : { process: NaN, percent: NaN, signal: NaN };
  }
  return {
    process: value,
    percent,
    signal: linearScale(percent, 0, 100, range?.min, range?.max)
  };
}

export function calculateFromField(field, value, instrument) {
  if (field === 'process') return calculateFromProcess(value, instrument);
  if (isDigital(instrument)) {
    // For contacts, process is actuation and the signal is the contact position.
    if (field === 'signal' && (value === 0 || value === 1)) {
      return digitalResult(digitalMappedValue(value, instrument), instrument);
    }
    return { process: NaN, percent: NaN, signal: NaN };
  }
  const range = signalRanges[instrument.signalType];
  if (range?.r0) {
    const process = field === 'signal' ? temperature(value, range.r0)
      : field === 'percent' ? linearScale(value, 0, 100, instrument.processMin, instrument.processMax) : NaN;
    return calculateFromProcess(process, instrument);
  }
  let percent = NaN;
  if (field === 'percent') percent = value;
  if (field === 'signal') percent = linearScale(value, range?.min, range?.max, 0, 100);
  return {
    process: linearScale(percent, 0, 100, instrument.processMin, instrument.processMax),
    percent,
    signal: linearScale(percent, 0, 100, range?.min, range?.max)
  };
}

function compare(left, right, span = 0) {
  // Tolerate only round-off from inverse scaling, not the UI's display rounding.
  const tolerance = Math.max(Math.abs(left), Math.abs(right), span) * Number.EPSILON * 4;
  return Math.abs(left - right) <= tolerance ? 0 : Math.sign(left - right);
}

function processSpan(instrument) {
  return instrument ? instrument.processMax - instrument.processMin : 0;
}

function comparisonSpan(instrument) {
  // Allow round-off in RTD inverse scaling, including near zero in a narrow process span.
  return signalRanges[instrument?.signalType]?.r0 ? 1050 : processSpan(instrument);
}

export function newDigitalSettings(instrument) {
  return {
    tripState: digitalMappedValue(1, instrument),
    checkOpposite: false,
    includeDelay: false,
    delaySeconds: null,
    includeReset: false,
    resetMode: 'automatic'
  };
}

export function digitalSettingsFor(instrument, interlock) {
  if (interlock.digitalSettings) return interlock.digitalSettings;
  return {
    tripState: digitalMappedValue(Number(interlock.direction === 'rising'), instrument),
    checkOpposite: false,
    includeDelay: interlock.delaySeconds > 0,
    delaySeconds: interlock.delaySeconds ?? null,
    includeReset: interlock.includeReset !== false,
    resetMode: interlock.resetMode ?? 'automatic'
  };
}

export function isTripped(value, interlock, instrument) {
  if (isDigital(instrument)) {
    return calculateFromProcess(value, instrument).signal === digitalSettingsFor(instrument, interlock).tripState;
  }
  const comparison = compare(value, interlock.tripValue, comparisonSpan(instrument));
  return interlock.direction === 'rising' ? comparison >= 0 : comparison <= 0;
}

function inMeasurementRange(value, instrument) {
  return Number.isFinite(value) && value >= instrument.processMin && value <= instrument.processMax;
}

function validResetMode(interlock) {
  return ['automatic', 'manual'].includes(interlock.resetMode ?? 'automatic');
}

export function hasConfiguredReset(instrument, interlock) {
  if (isDigital(instrument)) return validResetMode(digitalSettingsFor(instrument, interlock));
  return validResetMode(interlock) && inMeasurementRange(interlock.tripValue, instrument)
    && inMeasurementRange(interlock.resetValue, instrument) && !isTripped(interlock.resetValue, interlock, instrument);
}

function canReset(value, interlock, instrument) {
  if (!hasConfiguredReset(instrument, interlock)) return false;
  if (isDigital(instrument)) {
    return calculateFromProcess(value, instrument).signal === 1 - digitalSettingsFor(instrument, interlock).tripState;
  }
  const comparison = compare(value, interlock.resetValue, comparisonSpan(instrument));
  return interlock.direction === 'rising' ? comparison <= 0 : comparison >= 0;
}

export function validateInstrument(instrument) {
  if (!instrument || !Object.hasOwn(signalRanges, instrument.signalType)) return 'Vælg en gyldig signaltype';
  if (isDigital(instrument)) return null;
  const { processMin, processMax } = instrument;
  if (!Number.isFinite(processMax - processMin) || !(processMin < processMax)
    || ![processMin, processMax].every(Number.isFinite)) {
    return 'Procesmaksimum skal være større end procesminimum';
  }
  if (signalRanges[instrument.signalType].r0) {
    return processMin >= -200 && processMax <= 850 ? null : 'Temperaturområdet skal ligge mellem −200 og 850 °C';
  }
  return null;
}

function validateDigitalInterlock(interlock) {
  if (!interlock) return 'Vælg en gyldig digital testprofil';
  if (interlock.digitalSettings === undefined) {
    if (!['rising', 'falling'].includes(interlock.direction) || !validResetMode(interlock)) {
      return 'Vælg en gyldig tripretning og resettype';
    }
    const delay = interlock.delaySeconds ?? 0;
    return Number.isFinite(delay) && Number.isFinite(delay * 1000) && delay >= 0
      ? null : 'Forsinkelsen må ikke være negativ';
  }
  const settings = interlock.digitalSettings;
  if (!settings || ![0, 1].includes(settings.tripState)
    || !['checkOpposite', 'includeDelay', 'includeReset'].every(key => typeof settings[key] === 'boolean')
    || !['automatic', 'manual'].includes(settings.resetMode)) {
    return 'Vælg en gyldig digital testprofil';
  }
  const { includeDelay, delaySeconds } = settings;
  if (includeDelay && !(Number.isFinite(delaySeconds) && delaySeconds > 0 && Number.isFinite(delaySeconds * 1000))) {
    return 'Indtast en tripforsinkelse større end nul';
  }
  return null;
}

export function validateInterlock(instrument, interlock) {
  if (isDigital(instrument)) return validateDigitalInterlock(interlock);
  if (!interlock || !['rising', 'falling'].includes(interlock.direction)
    || (interlock.includeReset !== false && !validResetMode(interlock))) {
    return 'Vælg en gyldig tripretning og resettype';
  }
  const delay = interlock.delaySeconds ?? 0;
  if (!Number.isFinite(delay) || !Number.isFinite(delay * 1000) || delay < 0) return 'Forsinkelsen må ikke være negativ';
  const { tripValue, resetValue } = interlock;
  if (interlock.includeReset === false) return inMeasurementRange(tripValue, instrument)
    ? null : 'Tripgrænsen skal ligge inden for måleområdet';
  if (!inMeasurementRange(tripValue, instrument) || !inMeasurementRange(resetValue, instrument)) {
    return 'Trip- og resetgrænsen skal ligge inden for måleområdet';
  }
  if (isTripped(resetValue, interlock, instrument)) return 'Resetgrænsen ligger på den forkerte side af tripgrænsen';
  return null;
}

function sequenceValues(instrument, interlock, deltaPercent) {
  const { tripValue, resetValue } = interlock;
  const sign = interlock.direction === 'rising' ? 1 : -1;
  const offset = processSpan(instrument) * (deltaPercent / 100);
  const tripPoints = { beforeTrip: tripValue - sign * offset, afterTrip: tripValue + sign * offset };
  if (interlock.includeReset === false) return tripPoints;
  const resetApproach = Math.min(offset, Math.abs(tripValue - resetValue) / 2);
  return {
    ...tripPoints,
    beforeReset: resetValue + sign * resetApproach,
    afterReset: resetValue - sign * offset
  };
}

export function validateProfile(instrument, interlock, deltaPercent = 1) {
  const configError = validateInstrument(instrument) || validateInterlock(instrument, interlock);
  if (configError || isDigital(instrument)) return configError;
  const { processMin, processMax } = instrument;
  const { tripValue, resetValue } = interlock;
  if (!Number.isFinite(deltaPercent) || deltaPercent <= 0) return 'Indtast en afstand større end nul';
  const { beforeTrip, afterTrip, beforeReset, afterReset } = sequenceValues(instrument, interlock, deltaPercent);
  const checkReset = interlock.includeReset !== false;
  const testValues = checkReset ? [beforeTrip, afterTrip, beforeReset, afterReset] : [beforeTrip, afterTrip];
  if (testValues.some(value =>
    !Number.isFinite(value) || compare(value, processMin) < 0 || compare(value, processMax) > 0
  )) return 'Testpunkterne ligger uden for måleområdet. Justér grænserne eller testafstanden';
  const span = processSpan(instrument);
  if (compare(beforeTrip, tripValue, span) === 0 || compare(afterTrip, tripValue, span) === 0
    || (checkReset && (compare(beforeReset, resetValue, span) === 0
      || compare(afterReset, resetValue, span) === 0 || isTripped(beforeReset, interlock, instrument)))) {
    return 'Testafstanden er for lille til at skelne testpunkterne';
  }
  return null;
}

export function advanceSimulation(previous, process, instrument, interlock, options = {}) {
  const now = options.now ?? Date.now();
  const digital = isDigital(instrument) ? digitalSettingsFor(instrument, interlock) : null;
  const delaySeconds = digital ? (digital.includeDelay ? digital.delaySeconds : 0) : interlock.delaySeconds;
  const delayMs = (delaySeconds ?? 0) * 1000;
  const pendingSince = previous?.phase === 'pending' ? previous.pendingSince : now;
  const elapsed = Math.max(0, now - pendingSince);
  const latched = previous?.phase === 'tripped' || previous?.phase === 'ready-to-reset'
    || (previous?.phase === 'pending' && elapsed >= delayMs);

  // Once the trip is latched, the reset condition and mode govern its release.
  if (latched) {
    if (!canReset(process, interlock, instrument)) return { phase: 'tripped', pendingSince: null, remainingSeconds: 0 };
    if ((digital ?? interlock).resetMode === 'manual' && !options.requestReset) {
      return { phase: 'ready-to-reset', pendingSince: null, remainingSeconds: 0 };
    }
  } else if (isTripped(process, interlock, instrument)) {
    if (elapsed < delayMs) return { phase: 'pending', pendingSince, remainingSeconds: (delayMs - elapsed) / 1000 };
    return { phase: 'tripped', pendingSince: null, remainingSeconds: 0 };
  }
  return { phase: 'normal', pendingSince: null, remainingSeconds: 0 };
}

function digitalSequenceEntries(instrument, interlock) {
  const profile = digitalSettingsFor(instrument, interlock);
  const trip = digitalMappedValue(profile.tripState, instrument);
  const opposite = 1 - trip;
  const entries = [];
  if (profile.checkOpposite) entries.push({
    value: opposite, digitalStep: 'opposite', label: 'Kontrollér modsat signal',
    expectedResult: 'Dette signal udløser ikke forriglingen'
  });
  if (profile.includeDelay) entries.push({
    value: trip, digitalStep: 'delay', label: 'Mål tripforsinkelsen',
    expectedResult: 'Trip efter forsinkelse', holdSeconds: profile.delaySeconds
  });
  entries.push({
    value: trip, digitalStep: 'trigger', label: 'Kontrollér tripsignal',
    expectedResult: interlock.expectedActions?.trim() || 'Trip og forventet handling'
  });
  if (profile.includeReset) entries.push({
    value: opposite, digitalStep: 'reset', label: 'Kontrollér reset',
    expectedResult: profile.resetMode === 'manual'
      ? 'Udfør manuel reset og kontrollér, at interlock nulstilles' : 'Interlock reset'
  });
  return entries;
}

function analogSequenceEntries(instrument, interlock, deltaPercent) {
  const trip = interlock.tripValue;
  const automatic = interlock.resetMode !== 'manual';
  const delaySeconds = interlock.delaySeconds ?? 0;
  const expectedTrip = `${interlock.level} trip forventet`;
  const expectedReset = automatic ? 'Interlock reset' : 'Reset mulig — afventer manuel reset';
  const values = sequenceValues(instrument, interlock, deltaPercent);
  const entries = [{ value: values.beforeTrip, label: 'Lige før trip', expectedResult: 'Ingen alarm' }, {
    value: trip,
    label: 'På tripgrænsen',
    expectedResult: delaySeconds ? 'Forsinkelse aktiv — intet trip endnu' : expectedTrip
  }];
  if (delaySeconds) {
    entries.push({ value: trip, label: 'Trip efter forsinkelse', expectedResult: expectedTrip, holdSeconds: delaySeconds });
  }
  entries.push({
    value: values.afterTrip, label: 'Lige efter trip', expectedResult: `${interlock.level} aktiv — handlinger udført`
  });
  if (interlock.includeReset !== false) {
    entries.push(
      { value: values.beforeReset, label: 'Tilbage mod reset', expectedResult: `${interlock.level} fortsat aktiv` },
      { value: interlock.resetValue, label: 'På resetgrænsen', expectedResult: expectedReset }
    );
    entries.push({
      value: values.afterReset,
      label: automatic ? 'Efter reset' : 'Forbi resetgrænsen',
      expectedResult: expectedReset
    });
    if (!automatic) entries.push({ value: values.afterReset, label: 'Manuel reset', expectedResult: 'Interlock reset' });
  }
  return entries;
}

export function generateSequence(instrument, interlock, deltaPercent = 1) {
  const error = validateProfile(instrument, interlock, deltaPercent);
  if (error) throw new RangeError(error);
  const digital = isDigital(instrument);
  const entries = digital ? digitalSequenceEntries(instrument, interlock) : analogSequenceEntries(instrument, interlock, deltaPercent);
  const timestamp = Date.now();
  return entries.map(({ value, label, expectedResult, holdSeconds, digitalStep }, index) => {
    // Clamp round-off at the nominal span endpoints, after validating every offset.
    const processValue = digital ? value : Math.min(instrument.processMax, Math.max(instrument.processMin, value));
    const calc = calculateFromProcess(processValue, instrument);
    return {
      id: `tp-${timestamp}-${index}`,
      order: index + 1,
      label,
      processValue,
      signalValue: calc.signal,
      expectedResult,
      ...(holdSeconds === undefined ? {} : { holdSeconds }),
      ...(digitalStep === undefined ? {} : { digitalStep }),
      observedResult: '',
      status: 'not-tested',
      comment: '',
      testedBy: '',
      testedAt: ''
    };
  });
}

export function overallStatus(points) {
  if (points.some(point => point.status === 'failed')) return 'failed';
  if (points.length && points.every(point => point.status === 'passed')) return 'passed';
  return 'not-tested';
}
