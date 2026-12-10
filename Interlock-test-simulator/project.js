import { levels, directionFor } from './limits.js';
import { resistance } from './rtd.js';
import { signalRanges } from './core.js';

const locales = ['da', 'no', 'en'];
export const functionalChecks = Object.freeze({
  openCircuit: 'Ledningsbrud', shortCircuit: 'Kortslutning', acknowledge: 'Alarmkvittering',
  feedback: 'Tilbagemelding', restart: 'Genstartsbetingelse', custom: 'Anden funktionstest'
});

const statuses = ['not-tested', 'passed', 'failed'];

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
  return instrument;
}

function readExpectedActions(value, field) {
  const { expectedAlarm = '', expectedActions = '', ...rule } = value;
  readTextFields({ expectedAlarm, expectedActions }, ['expectedAlarm', 'expectedActions'], field);
  const alarm = expectedAlarm.trim();
  if (!alarm || alarm === expectedActions.trim()) return { ...rule, expectedActions };
  return { ...rule, expectedActions: expectedActions.trim() ? `${alarm}\n${expectedActions}` : alarm };
}

function readInterlock(value, field) {
  const interlock = { tag: '', includeReset: true, delaySeconds: null, ...readExpectedActions(readRecord(value, field), field) };
  readTextFields(interlock, ['tag'], field);
  requireField(typeof interlock.includeReset === 'boolean', `${field}.includeReset`);
  requireField(['L', 'LL', 'H', 'HH'].includes(interlock.level), `${field}.level`);
  requireField(['rising', 'falling'].includes(interlock.direction), `${field}.direction`);
  requireField(['manual', 'automatic'].includes(interlock.resetMode), `${field}.resetMode`);
  readNumericFields(interlock, ['tripValue', 'resetValue', 'delaySeconds', 'testDelta'], field);
  if (interlock.kind !== undefined) requireField(['alarm','trip'].includes(interlock.kind), field + '.kind');
  if (interlock.extraLimits !== undefined) {
    requireField(Array.isArray(interlock.extraLimits) && interlock.extraLimits.length <= 3, field + '.extraLimits');
    interlock.extraLimits = interlock.extraLimits.map((entry,index) => {
      const key = field + '.extraLimits[' + index + ']';
      const rule = { tag: '', includeReset: true, ...readExpectedActions(readRecord(entry,key), key) };
      requireField(levels.includes(rule.level) && ['trip','alarm'].includes(rule.kind) && rule.direction === directionFor(rule.level), key);
      requireField(['manual','automatic'].includes(rule.resetMode),key);
      readNumericFields(rule,['tripValue','resetValue','delaySeconds'],key);
      readTextFields(rule,['tag'],key);
      requireField(typeof rule.includeReset === 'boolean', key + '.includeReset');
      return rule;
    });
  }
  return interlock;
}

function readPoints(value, range) {
  requireField(Array.isArray(value), 'points');
  const ids = new Set();
  return value.map((entry, index) => {
    const field = `points[${index}]`;
    const { rawValue, legacyDigitalPoint, ...saved } = readRecord(entry, field);
    const point = { observedResult: '', comment: '', testedBy: '', testedAt: '', ...saved };
    readTextFields(point, ['id', 'label', 'expectedResult', 'observedResult', 'comment', 'testedBy'], field);
    requireField(point.id.trim() && !ids.has(point.id), `${field}.id`);
    ids.add(point.id);
    requireField(Number.isSafeInteger(point.order) && point.order > 0, `${field}.order`);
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
        const binary = [0, 1].includes(point.processValue) && [0, 1].includes(point.signalValue);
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
    if (Object.hasOwn(point, 'prepareResetLevels') || Object.hasOwn(point, 'prepareProcessValue')) {
      const sources = point.prepareResetLevels;
      requireField(Number.isFinite(point.prepareProcessValue) && Array.isArray(sources)
        && sources.length > 0 && new Set(sources).size === sources.length
        && sources.every(level => levels.includes(level) && Object.hasOwn(point.levelStates ?? {}, level)),
      `${field}.prepareResetLevels`);
    }
    return point;
  });
}

export function parseProject(jsonText) {
  const data = readRecord(JSON.parse(jsonText), 'project');
  const instrument = readInstrument(data.instrument, 'instrument');
  const interlock = readInterlock(data.interlock, 'interlock');
  const instrumentSnapshot = readInstrument(data.instrumentSnapshot ?? instrument, 'instrumentSnapshot');
  const interlockSnapshot = readInterlock(data.interlockSnapshot ?? interlock, 'interlockSnapshot');
  const points = readPoints(data.points, signalRanges[instrumentSnapshot.signalType]);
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
