import { calculateFromProcess, signalRanges, validateInstrument } from './core.js';

const generated = point => !point.valueCheck && point.id.startsWith('tp-');
const sameStep = (left, right) =>
  left.label === right.label && (left.focusLevel || '') === (right.focusLevel || '');

function nominalSignal(processValue, instrument) {
  if (validateInstrument(instrument) || signalRanges[instrument.signalType].digital ||
      !Number.isFinite(processValue) || processValue < instrument.processMin || processValue > instrument.processMax) return null;
  const signal = calculateFromProcess(processValue, instrument).signal;
  return Number.isFinite(signal) ? signal : null;
}

export function makeValueCheck({ id, processValue, instrument, label = 'Value check' }) {
  const signalValue = nominalSignal(processValue, instrument);
  if (signalValue === null) return null;
  return {
    id, label, valueCheck: true, processValue, signalValue,
    expectedResult: '', observedResult: '', status: 'not-tested', comment: '', testedBy: '', testedAt: ''
  };
}

export function retainValueChecks(previous, next, previousInstrument, instrument) {
  const previousGenerated = previous.filter(generated);
  const inserts = Array.from({ length: next.length + 1 }, () => []);
  let preceding = 0;
  let excluded = 0;
  let retained = 0;

  for (const point of previous) {
    if (generated(point)) preceding++;
    if (!point.valueCheck) continue;
    const signal = nominalSignal(point.processValue, instrument);
    // A new profile must not silently attach an old reading to a different nominal signal.
    if (previousInstrument.signalType !== instrument.signalType || previousInstrument.unit !== instrument.unit ||
        signal === null || Math.abs(point.signalValue - signal) > 0.000001) {
      excluded++;
      continue;
    }
    let insertAt = next.length;
    if (preceding === 0 && previousGenerated.length) insertAt = 0;
    else if (preceding < previousGenerated.length) {
      const anchor = previousGenerated[preceding - 1];
      const occurrence = previousGenerated.slice(0, preceding).filter(step => sameStep(step, anchor)).length;
      const candidates = next.map((step, index) => sameStep(step, anchor) ? index : -1).filter(index => index >= 0);
      if (candidates[occurrence - 1] !== undefined) insertAt = candidates[occurrence - 1] + 1;
    }
    inserts[insertAt].push(point);
    retained++;
  }
  const points = inserts.flatMap((checks, index) => index < next.length ? [...checks, next[index]] : checks);
  return { points: points.map((point, index) => ({ ...point, order: index + 1 })), retained, excluded };
}
