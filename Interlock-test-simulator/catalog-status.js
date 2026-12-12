export const catalogStatusLabels = Object.freeze({
  'not-started': 'Ikke startet',
  running: 'I gang',
  passed: 'Bestået',
  failed: 'Fejlet'
});

export function sequenceProgress(sequence) {
  const points = sequence.project.points;
  const total = points.length;
  const done = points.filter(point => point.status !== 'not-tested').length;
  const complete = total > 0 && done === total;
  const status = points.some(point => point.status === 'failed') ? 'failed'
    : complete ? 'passed' : done ? 'running' : 'not-started';
  return { total, done, complete, status };
}

function tagStatus(sequences) {
  if (sequences.some(sequence => sequence.status === 'failed')) return 'failed';
  if (sequences.length && sequences.every(sequence => sequence.status === 'passed')) return 'passed';
  return sequences.some(sequence => sequence.done) ? 'running' : 'not-started';
}

export function buildCatalogStatus(catalog) {
  const tags = new Map(catalog.tags.map(tag => [tag.id, { tag, linkCount: 0, sequences: [] }]));
  const links = new Map(catalog.links.map(link => [link.id, link]));
  const byStatus = Object.fromEntries(Object.keys(catalogStatusLabels).map(status => [status, []]));

  for (const { inputId, outputId } of catalog.links) {
    tags.get(inputId).linkCount += 1;
    tags.get(outputId).linkCount += 1;
  }

  let done = 0;
  for (const sequence of catalog.sequences) {
    const link = links.get(sequence.linkId);
    const input = tags.get(link.inputId);
    const output = tags.get(link.outputId);
    const progress = sequenceProgress(sequence);
    const entry = { sequence, link, input: input.tag, output: output.tag, ...progress };
    byStatus[entry.status].push(entry);
    input.sequences.push(entry);
    output.sequences.push(entry);
    if (entry.complete) done += 1;
  }

  const byTag = new Map([...tags].map(([id, { linkCount, sequences }]) => [id, { linkCount, status: tagStatus(sequences) }]));
  return { done, total: catalog.sequences.length, byTag, byStatus };
}
