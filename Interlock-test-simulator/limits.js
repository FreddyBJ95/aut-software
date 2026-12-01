import {advanceSimulation, calculateFromProcess, generateSequence, signalRanges, validateProfile} from './core.js';

export const levels = ['LL', 'L', 'H', 'HH'];
export const directionFor = level => level.startsWith('H') ? 'rising' : 'falling';
export const kindOf = rule => rule.kind ?? 'trip';
export function rulesFor(instrument, lock) {
  return signalRanges[instrument.signalType]?.digital ? [lock] : [lock, ...(lock.extraLimits ?? [])];
}
export function usesLimitPlan(instrument, lock) {
  return !signalRanges[instrument.signalType]?.digital && (lock.extraLimits?.length > 0 || kindOf(lock) === 'alarm');
}

function normalRange(instrument, rules) {
  const low = rules.filter(r => r.direction === 'falling').map(r => r.resetValue);
  const high = rules.filter(r => r.direction === 'rising').map(r => r.resetValue);
  return [Math.max(instrument.normalMin ?? instrument.processMin, ...low),
    Math.min(instrument.normalMax ?? instrument.processMax, ...high)];
}

export function validatePlan(instrument, lock, delta = lock.testDelta) {
  if (!usesLimitPlan(instrument, lock)) return validateProfile(instrument, lock, delta);
  const rules = rulesFor(instrument, lock);
  const active = new Set();
  for (const rule of rules) {
    if (!levels.includes(rule.level) || active.has(rule.level)) return 'Vælg hvert alarmniveau én gang';
    if (!['alarm','trip'].includes(kindOf(rule)) || rule.direction !== directionFor(rule.level)) return 'Kontrollér niveau, funktion og retning';
    active.add(rule.level);
    const error = validateProfile(instrument, rule, delta);
    if (error) return error;
  }
  const ordered = [...rules].sort((a,b) => levels.indexOf(a.level) - levels.indexOf(b.level));
  if (ordered.some((r,i) => i > 0 && r.tripValue <= ordered[i-1].tripValue)) return 'Grænserne skal stige fra LL til L til H til HH';
  const [min,max] = normalRange(instrument, rules);
  return min > max ? 'Vælg et normalområde hvor alle niveauer kan nulstilles' : null;
}

// Every rule sees the same input and clock, but owns its delay, hysteresis and latch.
export function advanceLimits(previous, process, instrument, rules, now, resetLevel) {
  return Object.fromEntries(rules.map(rule => [rule.level, advanceSimulation(
    previous?.[rule.level], process, instrument, rule, {now, requestReset: resetLevel === rule.level}
  )]));
}

export function buildSequence(instrument, lock, delta = lock.testDelta) {
  if (!usesLimitPlan(instrument, lock)) return generateSequence(instrument, lock, delta);
  const error = validatePlan(instrument, lock, delta);
  if (error) throw new RangeError(error);
  const rules = rulesFor(instrument, lock);
  const [low, high] = normalRange(instrument, rules);
  const baseline = low + (high - low) / 2;
  const boundaries = [instrument.processMin, instrument.processMax, baseline, ...rules.flatMap(rule => [rule.tripValue, rule.resetValue])];
  const nominalOffset = (instrument.processMax - instrument.processMin) * delta / 100;
  function offset(value) {
    const distances = boundaries.filter(other => other !== value).map(other => Math.abs(value - other));
    return Math.min(nominalOffset, ...distances.map(distance => distance / 3));
  }
  const points = [];
  const run = Date.now();
  let now = 0;
  let states = {};
  function append(value, label, focusLevel = '', holdSeconds = 0, resetLevel) {
    const previous = states;
    now += holdSeconds * 1000;
    states = advanceLimits(states, value, instrument, rules, now, resetLevel);
    const calc = calculateFromProcess(value, instrument);
    points.push({
      id: 'tp-' + run + '-' + points.length, order: points.length + 1, label, focusLevel,
      processValue: value, signalValue: calc.signal, rawValue: calc.raw,
      levelStates: Object.fromEntries(rules.map(r => [r.level, states[r.level].phase])),
      activated: rules.filter(r => states[r.level].phase === 'tripped' && !['tripped','ready-to-reset'].includes(previous[r.level]?.phase)).map(r => r.level),
      expectedResult:'', observedResult:'', status:'not-tested', comment:'', testedBy:'', testedAt:'',
      ...(holdSeconds ? {holdSeconds} : {})
    });
  }
  append(baseline, 'Normaltilstand');
  for (const direction of ['rising','falling']) {
    const sign = direction === 'rising' ? 1 : -1;
    const leg = rules.filter(r => r.direction === direction).sort((a,b) => sign * (a.tripValue - b.tripValue));
    if (!leg.length) continue;
    for (const rule of leg) {
      const v = rule.tripValue, d = offset(v);
      append(v - sign*d, 'Før aktivering', rule.level);
      append(v, 'På aktiveringsgrænsen', rule.level);
      if (rule.delaySeconds) append(v, 'Efter forsinkelse', rule.level, rule.delaySeconds);
      append(v + sign*d, 'Efter aktivering', rule.level);
    }
    // Equal return thresholds can clear multiple rules on the same input.
    const resets = [...new Set(leg.map(r => r.resetValue))].sort((a,b) => sign * (b-a));
    for (const v of resets) {
      const group = leg.filter(r => r.resetValue === v);
      const focus = group.map(r => r.level).join(' / ');
      const d = offset(v);
      append(v + sign*d, 'Tilbage mod reset', focus);
      append(v, 'På resetgrænsen', focus);
      for (const rule of group.filter(r => r.resetMode === 'manual')) append(v, 'Manuel reset', rule.level, 0, rule.level);
      append(v - sign*d, 'Efter reset', focus);
    }
    append(baseline, 'Tilbage til normalværdi');
  }
  return points;
}
