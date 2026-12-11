import {
  advanceSimulation, calculateFromProcess, generateSequence, signalRanges,
  isTripped, validateInstrument, validateInterlock, validateProfile
} from './core.js';
import { makeValueCheck } from './value-checks.js';

export const levels = ['LL', 'L', 'H', 'HH'];
export const directionFor = level => level.startsWith('H') ? 'rising' : 'falling';
export const kindOf = rule => rule.kind ?? 'trip';
export function rulesFor(instrument, lock) {
  if (signalRanges[instrument.signalType]?.digital) return [lock];
  const extras = lock.extraLimits ?? [];
  return kindOf(lock) === 'measurement' ? [...extras] : [lock, ...extras];
}
export function usesLimitPlan(instrument, lock) {
  return !signalRanges[instrument.signalType]?.digital && (lock.extraLimits?.length > 0 || kindOf(lock) === 'alarm');
}

export function configuredMeasurementsFor(instrument, lock) {
  if (signalRanges[instrument.signalType]?.digital) return [];
  const extras = lock.measurementPoints ?? [];
  return kindOf(lock) === 'measurement' ? [{ id: 'primary', processValue: lock.measurementValue }, ...extras] : [...extras];
}

export function actionExpectationsForPoint(point, instrument, lock) {
  if (point.valueCheck || point.checkType !== undefined) return [];
  // A new digital trigger already stores its expected action in the point itself.
  if (point.digitalStep) return point.digitalStep === 'trigger' ? [{ level: null, text: '' }] : [];
  if (point.levelStates) {
    const overridden = point.expectedEdited || point.expectedResult;
    return rulesFor(instrument, lock).filter(rule => point.activated?.includes(rule.level)).map(rule => ({
      level: rule.level,
      text: overridden ? '' : (rule.expectedActions?.trim() ?? '')
    }));
  }

  // Single-rule points saved before activation metadata are identified by the original generated labels.
  if (!/^tp-\d+-\d+$/.test(point.id)) return [];
  const atBoundary = point.label === 'På tripgrænsen' ||
    (signalRanges[instrument.signalType]?.digital && point.label === 'Skift til triptilstand');
  const activated = lock.delaySeconds > 0 ? point.label === 'Trip efter forsinkelse' : atBoundary;
  if (!activated) return [];

  const overridden = point.expectedEdited || point.expectedResult !== `${lock.level} trip forventet`;
  return [{ level: null, text: overridden ? '' : (lock.expectedActions?.trim() ?? '') }];
}

function betweenLimits(instrument, rules, field) {
  const low = rules.filter(r => r.direction === 'falling').map(r => r[field]);
  const high = rules.filter(r => r.direction === 'rising').map(r => r[field]);
  return [Math.max(instrument.processMin, ...low), Math.min(instrument.processMax, ...high)];
}

function testedResets(rules) {
  return rules.filter(rule => rule.includeReset !== false);
}

export function validateLimitConfiguration(instrument, lock) {
  const instrumentError = validateInstrument(instrument);
  if (instrumentError) return instrumentError;
  const rules = rulesFor(instrument, lock);
  if (!usesLimitPlan(instrument, lock)) return rules.length ? validateInterlock(instrument, rules[0]) : null;
  const active = new Set();
  for (const rule of rules) {
    if (!levels.includes(rule.level) || active.has(rule.level)) return 'Vælg hvert alarmniveau én gang';
    if (!['alarm','trip'].includes(kindOf(rule)) || rule.direction !== directionFor(rule.level)) return 'Kontrollér niveau, funktion og retning';
    active.add(rule.level);
    const error = validateInterlock(instrument, rule);
    if (error) return error;
  }
  const ordered = [...rules].sort((a,b) => levels.indexOf(a.level) - levels.indexOf(b.level));
  if (ordered.some((r,i) => i > 0 && r.tripValue <= ordered[i-1].tripValue)) return 'Grænserne skal stige fra LL til L til H til HH';
  const [min,max] = betweenLimits(instrument, testedResets(rules), 'resetValue');
  return min > max ? 'Resetgrænserne skal have et fælles område' : null;
}

export function validatePlan(instrument, lock, delta = lock.testDelta) {
  const configurationError = validateLimitConfiguration(instrument, lock);
  if (configurationError) return configurationError;
  for (const rule of rulesFor(instrument, lock)) {
    const error = validateProfile(instrument, rule, delta);
    if (error) return error;
  }
  for (const { id, processValue } of configuredMeasurementsFor(instrument, lock)) {
    if (!Number.isFinite(processValue)) return 'Indtast en måleværdi';
    if (!makeValueCheck({ id, processValue, instrument })) return 'Målepunktet skal ligge inden for måleområdet';
  }
  return null;
}

// Every rule sees the same input and clock, but owns its delay, hysteresis and latch.
export function advanceLimits(previous, process, instrument, rules, now, resetLevel) {
  return Object.fromEntries(rules.map(rule => [rule.level, advanceSimulation(
    previous?.[rule.level], process, instrument, rule, {now, requestReset: resetLevel === rule.level}
  )]));
}

export function buildSequence(instrument, lock, delta = lock.testDelta) {
  const error = validatePlan(instrument, lock, delta);
  if (error) throw new RangeError(error);
  const rules = rulesFor(instrument, lock);
  const points = usesLimitPlan(instrument, lock) ? buildLimitSequence(instrument, rules, delta)
    : rules.length ? generateSequence(instrument, rules[0], delta) : [];
  for (const { id: measurementId, processValue } of configuredMeasurementsFor(instrument, lock)) {
    const point = makeValueCheck({ id: `measurement-${measurementId}`, processValue, instrument });
    points.push({ ...point, order: points.length + 1, measurementId });
  }
  return points;
}

function buildLimitSequence(instrument, rules, delta = 1) {
  const [inactiveMin, inactiveMax] = betweenLimits(instrument, rules, 'tripValue');
  const [resetMin, resetMax] = betweenLimits(instrument, testedResets(rules), 'resetValue');
  const low = Math.max(inactiveMin, resetMin);
  const high = Math.min(inactiveMax, resetMax);
  const resetBasedBaseline = low + (high - low) / 2;
  // A selected reset may be past an unchecked limit's trip. The starting point still needs all limits inactive.
  const baseline = low <= high && rules.every(rule => !isTripped(resetBasedBaseline, rule, instrument))
    ? resetBasedBaseline : inactiveMin + (inactiveMax - inactiveMin) / 2;
  const boundaries = [
    instrument.processMin, instrument.processMax, baseline, ...rules.map(rule => rule.tripValue),
    ...testedResets(rules).map(rule => rule.resetValue)
  ];
  const nominalOffset = (instrument.processMax - instrument.processMin) * delta / 100;
  function offset(value) {
    const distances = boundaries.filter(other => other !== value).map(other => Math.abs(value - other));
    return Math.min(nominalOffset, ...distances.map(distance => distance / 3));
  }
  const points = [];
  const run = Date.now();
  let now = 0;
  let states = advanceLimits({}, baseline, instrument, rules, now);
  function append(value, label, focusLevel = '', holdSeconds = 0, resetLevel, omittedLevels = []) {
    const previous = states;
    now += holdSeconds * 1000;
    states = advanceLimits(states, value, instrument, rules, now, resetLevel);
    const calc = calculateFromProcess(value, instrument);
    const reportedRules = rules.filter(rule => !omittedLevels.includes(rule.level));
    points.push({
      id: 'tp-' + run + '-' + points.length, order: points.length + 1, label, focusLevel,
      processValue: value, signalValue: calc.signal,
      levelStates: Object.fromEntries(reportedRules.map(r => [r.level, states[r.level].phase])),
      activated: reportedRules.filter(r => states[r.level].phase === 'tripped' && !['tripped','ready-to-reset'].includes(previous[r.level]?.phase)).map(r => r.level),
      expectedResult:'', observedResult:'', status:'not-tested', comment:'', testedBy:'', testedAt:'',
      ...(holdSeconds ? {holdSeconds} : {})
    });
  }
  let preparation;
  for (const direction of ['rising','falling']) {
    const sign = direction === 'rising' ? 1 : -1;
    const leg = rules.filter(r => r.direction === direction).sort((a,b) => sign * (a.tripValue - b.tripValue));
    if (!leg.length) continue;
    const firstPoint = points.length;
    for (const rule of leg) {
      const v = rule.tripValue, d = offset(v);
      append(v - sign*d, 'Før aktivering', rule.level);
      append(v, 'På aktiveringsgrænsen', rule.level);
      if (rule.delaySeconds) append(v, 'Efter forsinkelse', rule.level, rule.delaySeconds);
      append(v + sign*d, 'Efter aktivering', rule.level);
    }
    if (preparation) Object.assign(points[firstPoint], preparation);
    // Equal return thresholds can clear multiple rules on the same input.
    const resetRules = testedResets(leg);
    const omittedLevels = leg.filter(r => r.includeReset === false).map(r => r.level);
    const resets = [...new Set(resetRules.map(r => r.resetValue))].sort((a,b) => sign * (b-a));
    for (const v of resets) {
      const group = resetRules.filter(r => r.resetValue === v);
      const focus = group.map(r => r.level).join(' / ');
      const d = offset(v);
      append(v + sign*d, 'Tilbage mod reset', focus, 0, undefined, omittedLevels);
      append(v, 'På resetgrænsen', focus, 0, undefined, omittedLevels);
      for (const rule of group.filter(r => r.resetMode === 'manual')) {
        append(v, 'Manuel reset', rule.level, 0, rule.level, omittedLevels);
      }
      append(v - sign*d, 'Efter reset', focus, 0, undefined, omittedLevels);
    }
    if (resetRules.length) append(baseline, 'Tilbage til normalværdi', '', 0, undefined, omittedLevels);
    if (direction === 'rising' && rules.some(rule => rule.direction === 'falling')) {
      const inactiveLevels = rules.filter(rule => omittedLevels.includes(rule.level) || states[rule.level].phase !== 'normal')
        .map(rule => rule.level);
      if (inactiveLevels.length) {
        // The opposite excursion starts from independently verified inactive states.
        states = advanceLimits({}, baseline, instrument, rules, now);
        preparation = { prepareInactiveLevels: inactiveLevels, prepareProcessValue: baseline };
      }
    }
  }
  return points;
}
