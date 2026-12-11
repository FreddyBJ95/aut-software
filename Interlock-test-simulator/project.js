import { levels, directionFor } from './limits.js';
import { resistance } from './rtd.js';
import { calculateFromProcess, signalRanges } from './core.js';

const locales = ['da', 'no', 'en'];
export const functionalChecks = Object.freeze({
  openCircuit: 'Ledningsbrud', shortCircuit: 'Kortslutning', acknowledge: 'Alarmkvittering',
  feedback: 'Tilbagemelding', restart: 'Genstartsbetingelse', custom: 'Anden funktionstest'
});

const statuses = ['not-tested', 'passed', 'failed'];
const digitalStates = [0, 1];
const digitalSteps = ['opposite', 'delay', 'trigger', 'reset'];
const resetModes = ['manual', 'automatic'];

function requireField(valid, field) {
  if (!valid) throw new TypeError(`Invalid project field: ${field}`);
}

function readRecord(value, field) {
  requireField(value !== null && typeof value === 'object' && !Array.isArray(value), field);
  return value;
}

function readTextFields(record, names, field) {
  for (const name of names) {
    requireField(typeof record[name] === 'string', `${field}.${name}`);
  }
}

function readNumericFields(record, names, field) {
  for (const name of names) {
    const value = record[name];
    requireField(value === null || Number.isFinite(value), `${field}.${name}`);
  }
}

function isDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isMeasurementId(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function readInstrument(value, field) {
  const { rawMin, rawMax, normalMin, normalMax, ...saved } = readRecord(value, field);
  const instrument = {
    description: '', location: '', unit: '', comment: '',
    ...saved
  };
  readTextFields(instrument, ['tag', 'description', 'location', 'unit', 'comment'], field);
  requireField(typeof instrument.signalType === 'string' && Object.hasOwn(signalRanges, instrument.signalType), `${field}.signalType`);
  if (signalRanges[instrument.signalType].r0) instrument.unit = '°C';
  readNumericFields(instrument, ['processMin', 'processMax'], field);
  if (Object.hasOwn(instrument, 'digitalStateLabels')) {
    const labels = instrument.digitalStateLabels;
    requireField(Array.isArray(labels) && labels.length === 2 &&
      labels.every(label => typeof label === 'string' && label.length <= 80), `${field}.digitalStateLabels`);
    instrument.digitalStateLabels = [...labels];
  }
  return instrument;
}

function readExpectedActions(value, field) {
  const { expectedAlarm = '', expectedActions = '', ...rule } = value;
  readTextFields({ expectedAlarm, expectedActions }, ['expectedAlarm', 'expectedActions'], field);
  const alarm = expectedAlarm.trim();
  if (!alarm || alarm === expectedActions.trim()) return { ...rule, expectedActions };
  return { ...rule, expectedActions: expectedActions.trim() ? `${alarm}\n${expectedActions}` : alarm };
}

function readResetSettings(rule, field) {
  requireField(typeof rule.includeReset === 'boolean', `${field}.includeReset`);
  if (!rule.includeReset) {
    // Keep an omitted threshold blank. Only supply a dormant default for the mode selector.
    if (rule.resetValue === undefined) rule.resetValue = null;
    if (rule.resetMode === undefined) rule.resetMode = rule.kind === 'alarm' ? 'automatic' : 'manual';
  }
  requireField(resetModes.includes(rule.resetMode), `${field}.resetMode`);
  readNumericFields(rule, ['resetValue'], field);
}

function readDigitalSettings(value, field) {
  const settings = readRecord(value, field);
  requireField(digitalStates.includes(settings.tripState), `${field}.tripState`);
  for (const name of ['checkOpposite', 'includeDelay', 'includeReset']) {
    requireField(typeof settings[name] === 'boolean', `${field}.${name}`);
  }
  readNumericFields(settings, ['delaySeconds'], field);
  requireField(resetModes.includes(settings.resetMode), `${field}.resetMode`);
  return { ...settings };
}

function readMeasurementPoints(value, field) {
  requireField(Array.isArray(value), field);
  const ids = new Set(['primary']);
  return value.map((entry, index) => {
    const key = `${field}[${index}]`;
    const point = readRecord(entry, key);
    requireField(isMeasurementId(point.id) && !ids.has(point.id), `${key}.id`);
    ids.add(point.id);
    readNumericFields(point, ['processValue'], key);
    return { ...point };
  });
}

function readInterlock(value, field) {
  const saved = readExpectedActions(readRecord(value, field), field);
  const dormant = saved.kind === 'measurement' ? {
    level: 'HH', direction: directionFor(levels.includes(saved.level) ? saved.level : 'HH'),
    tripValue: null, resetValue: null, resetMode: 'manual', testDelta: 1
  } : {};
  const interlock = { tag: '', includeReset: true, delaySeconds: null, ...dormant, ...saved };
  readTextFields(interlock, ['tag'], field);
  requireField(['L', 'LL', 'H', 'HH'].includes(interlock.level), `${field}.level`);
  requireField(['rising', 'falling'].includes(interlock.direction), `${field}.direction`);
  readResetSettings(interlock, field);
  readNumericFields(interlock, ['tripValue', 'delaySeconds', 'testDelta'], field);
  if (interlock.kind !== undefined) requireField(['alarm', 'trip', 'measurement'].includes(interlock.kind), `${field}.kind`);
  if (Object.hasOwn(interlock, 'measurementValue')) readNumericFields(interlock, ['measurementValue'], field);
  if (Object.hasOwn(interlock, 'measurementPoints')) {
    interlock.measurementPoints = readMeasurementPoints(interlock.measurementPoints, `${field}.measurementPoints`);
  }
  if (Object.hasOwn(interlock, 'digitalSettings')) {
    interlock.digitalSettings = readDigitalSettings(interlock.digitalSettings, `${field}.digitalSettings`);
  }
  if (interlock.extraLimits !== undefined) {
    requireField(Array.isArray(interlock.extraLimits) && interlock.extraLimits.length <= levels.length, field + '.extraLimits');
    interlock.extraLimits = interlock.extraLimits.map((entry,index) => {
      const key = field + '.extraLimits[' + index + ']';
      const rule = { tag: '', includeReset: true, ...readExpectedActions(readRecord(entry,key), key) };
      requireField(levels.includes(rule.level) && ['trip','alarm'].includes(rule.kind) && rule.direction === directionFor(rule.level), key);
      readResetSettings(rule, key);
      readNumericFields(rule,['tripValue','delaySeconds'],key);
      readTextFields(rule,['tag'],key);
      return rule;
    });
  }
  return interlock;
}

function readPreparation(point, instrument, field) {
  const reset = Object.hasOwn(point, 'prepareResetLevels');
  const inactivity = Object.hasOwn(point, 'prepareInactiveLevels');
  if (!reset && !inactivity && !Object.hasOwn(point, 'prepareProcessValue')) return;
  requireField(reset !== inactivity, `${field}.prepareProcessValue`);

  const sourceField = reset ? 'prepareResetLevels' : 'prepareInactiveLevels';
  const sources = point[sourceField];
  requireField(Number.isFinite(point.prepareProcessValue) && Array.isArray(sources)
    && sources.length > 0 && new Set(sources).size === sources.length
    && sources.every(level => levels.includes(level) && Object.hasOwn(point.levelStates ?? {}, level)),
  `${field}.${sourceField}`);
  if (inactivity) {
    requireField(!signalRanges[instrument.signalType].digital
      && Number.isFinite(instrument.processMin) && Number.isFinite(instrument.processMax)
      && point.prepareProcessValue >= instrument.processMin && point.prepareProcessValue <= instrument.processMax,
    `${field}.prepareProcessValue`);
  }
}

function readDigitalPointFields(point, instrument, field) {
  const { digital } = signalRanges[instrument.signalType];
  if (Object.hasOwn(point, 'observedDigitalState')) {
    requireField(digital && (point.observedDigitalState === null || digitalStates.includes(point.observedDigitalState)),
      `${field}.observedDigitalState`);
  }
  if (Object.hasOwn(point, 'digitalStep')) {
    requireField(digital && digitalSteps.includes(point.digitalStep) && point.checkType === undefined &&
      digitalStates.includes(point.processValue) &&
      point.signalValue === calculateFromProcess(point.processValue, instrument).signal, `${field}.digitalStep`);
  }
}

function readPoints(value, instrument) {
  requireField(Array.isArray(value), 'points');
  const range = signalRanges[instrument.signalType];
  const ids = new Set();
  return value.map((entry, index) => {
    const field = `points[${index}]`;
    const { rawValue, legacyDigitalPoint, ...saved } = readRecord(entry, field);
    const point = { observedResult: '', comment: '', testedBy: '', testedAt: '', ...saved };
    readTextFields(point, ['id', 'label', 'expectedResult', 'observedResult', 'comment', 'testedBy'], field);
    requireField(point.id.trim() && !ids.has(point.id), `${field}.id`);
    ids.add(point.id);
    requireField(Number.isSafeInteger(point.order) && point.order > 0, `${field}.order`);
    if (Object.hasOwn(point, 'valueCheck')) {
      requireField(point.valueCheck === true && point.checkType === undefined && !range.digital, `${field}.valueCheck`);
    }
    if (Object.hasOwn(point, 'measurementId')) {
      requireField(point.valueCheck === true && isMeasurementId(point.measurementId), `${field}.measurementId`);
    }
    if (point.checkType !== undefined) {
      requireField(Object.hasOwn(functionalChecks, point.checkType), field + '.checkType');
      requireField(point.processValue === null && point.signalValue === null, field);
      requireField(point.levelStates === undefined, field + '.levelStates');
    } else {
      requireField(Number.isFinite(point.processValue), `${field}.processValue`);
      requireField(Number.isFinite(point.signalValue), `${field}.signalValue`);
      if (range.r0) {
        const nominal = resistance(point.processValue, range.r0);
        requireField(Math.abs(point.signalValue - nominal) <= 0.005001, field);
      }
      if (range.digital) {
        const binary = digitalStates.includes(point.processValue) && digitalStates.includes(point.signalValue);
        const legacy = Number.isFinite(rawValue) || legacyDigitalPoint === true;
        requireField(binary || legacy, field);
        // Older digital plans used analog process values. Keep them readable on later imports.
        if (!binary) point.legacyDigitalPoint = true;
      }
    }
    if (point.levelStates !== undefined) {
      const states = readRecord(point.levelStates, field + '.levelStates');
      requireField(Object.keys(states).length > 0 && Object.entries(states).every(([level,phase]) =>
        levels.includes(level) && ['normal','pending','tripped','ready-to-reset'].includes(phase)),field);
      readTextFields(point,['focusLevel'],field);
      requireField(Array.isArray(point.activated) && point.activated.every(level => Object.hasOwn(states,level)),field);
    }
    for (const name of ['observedProcess','observedSignal','observedDelay']) {
      if (Object.hasOwn(point,name)) readNumericFields(point,[name],field);
    }
    requireField(point.observedDelay == null || point.observedDelay >= 0,field);
    requireField(statuses.includes(point.status), `${field}.status`);
    requireField(point.testedAt === '' || isDate(point.testedAt), `${field}.testedAt`);
    if (Object.hasOwn(point, 'holdSeconds')) {
      requireField(Number.isFinite(point.holdSeconds) && point.holdSeconds > 0, `${field}.holdSeconds`);
    }
    readDigitalPointFields(point, instrument, field);
    readPreparation(point, instrument, field);
    return point;
  });
}

export function parseProject(jsonText) {
  const data = readRecord(JSON.parse(jsonText), 'project');
  const instrument = readInstrument(data.instrument, 'instrument');
  const interlock = readInterlock(data.interlock, 'interlock');
  const instrumentSnapshot = readInstrument(data.instrumentSnapshot ?? instrument, 'instrumentSnapshot');
  const interlockSnapshot = readInterlock(data.interlockSnapshot ?? interlock, 'interlockSnapshot');
  const points = readPoints(data.points, instrumentSnapshot);
  const {
    safetyConfirmed = false,
    simulatorValue = instrument.processMin ?? 0,
    locale = 'da',
    createdAt = new Date().toISOString(),
    updatedAt = createdAt
  } = data;
  requireField(typeof safetyConfirmed === 'boolean', 'safetyConfirmed');
  requireField(Number.isFinite(simulatorValue) || simulatorValue === null, 'simulatorValue');
  requireField(locales.includes(locale), 'locale');
  requireField(isDate(createdAt), 'createdAt');
  requireField(isDate(updatedAt), 'updatedAt');
  if (Object.hasOwn(data, 'exportedAt')) requireField(isDate(data.exportedAt), 'exportedAt');

  return {
    ...data,
    instrument, interlock, instrumentSnapshot, interlockSnapshot, points,
    safetyConfirmed, simulatorValue, locale, createdAt, updatedAt
  };
}

export function importProject(jsonText, persist) {
  const project = parseProject(jsonText);
  project.updatedAt = new Date().toISOString();
  persist(project);
  return project;
}
