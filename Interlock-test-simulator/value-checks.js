import { calculateFromProcess, signalRanges, validateInstrument } from './core.js';

const isConfigured = point => point.valueCheck && point.measurementId !== undefined;
const generated = point => isConfigured(point) || (!point.valueCheck && point.id.startsWith('tp-'));
const sameStep = (left, right) =>
  isConfigured(left) || isConfigured(right) ? left.measurementId === right.measurementId
    : left.label === right.label && (left.focusLevel || '') === (right.focusLevel || '');

function hasRecording(point) {
  return point.status !== 'not-tested' || Boolean(point.expectedResult || point.expectedEdited ||
    point.observedResult || point.comment || point.testedBy || point.testedAt) ||
    ['observedProcess', 'observedSignal', 'observedDelay', 'observedDigitalState'].some(key => Number.isFinite(point[key]));
}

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
  const configured = new Map(next.filter(isConfigured).map(point => [point.measurementId, point]));
  const replacements = new Map();
  const sameInstrument = previousInstrument.signalType === instrument.signalType && previousInstrument.unit === instrument.unit;
  const inserts = Array.from({ length: next.length + 1 }, () => []);
  let preceding = 0;
  let excluded = 0;
  let retained = 0;

  for (const point of previous) {
    if (generated(point)) preceding++;
    if (!point.valueCheck) continue;
    if (isConfigured(point)) {
      const fresh = configured.get(point.measurementId);
      const compatible = sameInstrument && fresh && fresh.processValue === point.processValue &&
        Math.abs(point.signalValue - fresh.signalValue) <= 0.000001;
      if (compatible && !replacements.has(point.measurementId)) {
        // Keep the recorded result on the same configured point with its current nominal fields.
        replacements.set(point.measurementId, { ...point, id: fresh.id, label: fresh.label, signalValue: fresh.signalValue });
        retained++;
      } else if (hasRecording(point)) {
        excluded++;
      }
      continue;
    }
    const signal = nominalSignal(point.processValue, instrument);
    // A new profile must not silently attach an old reading to a different nominal signal.
    if (!sameInstrument || signal === null || Math.abs(point.signalValue - signal) > 0.000001) {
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
  const points = next.flatMap((point, index) => [...inserts[index], replacements.get(point.measurementId) ?? point]);
  points.push(...inserts[next.length]);
  return { points: points.map((point, index) => ({ ...point, order: index + 1 })), retained, excluded };
}
