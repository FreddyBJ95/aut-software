import { validateInstrument } from './core.js';

export function latestInstrumentSettings(catalog, inputId) {
  const links = new Set(catalog.links.filter(link => link.inputId === inputId).map(link => link.id));
  const usable = catalog.sequences.filter(sequence => links.has(sequence.linkId) && !validateInstrument(sequence.project.instrument));
  const latest = usable.reduce((previous, sequence) => !previous ||
    Date.parse(sequence.project.updatedAt) >= Date.parse(previous.project.updatedAt) ? sequence : previous, null);
  if (!latest) return null;
  const { signalType, processMin, processMax, unit } = latest.project.instrument;
  return { signalType, processMin, processMax, unit };
}

export function nextUntestedPoint(points, pointId) {
  const index = points.findIndex(point => point.id === pointId);
  const untested = point => point.status === 'not-tested';
  return points.slice(index + 1).find(untested) ?? points.slice(0, Math.max(index, 0)).find(untested);
}

export function lastTechnician(points) {
  let latest = '';
  let latestTime = -Infinity;
  for (const point of points) {
    const name = point.testedBy?.trim();
    const time = point.testedAt ? Date.parse(point.testedAt) : -Infinity;
    if (name && time >= latestTime) {
      latest = name;
      latestTime = time;
    }
  }
  return latest;
}
