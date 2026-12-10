import { orderedInputTags, tagTestFor } from './catalog.js';
import { overallStatus } from './core.js';

function summarizeSequence({ id, name, project, input, output }, index) {
  const { points } = project;
  const counts = { points: points.length, passed: 0, failed: 0, untested: 0 };
  for (const point of points) {
    const key = point.status === 'not-tested' ? 'untested' : point.status;
    counts[key]++;
  }
  return { id, name, project, input, output, order: index + 1, status: overallStatus(points), counts };
}

function emptyCounts() {
  return { sequences: 0, drafts: 0, unfinishedSequences: 0, points: 0, passed: 0, failed: 0, untested: 0 };
}

function summarizeTag(sequences) {
  const counts = emptyCounts();
  counts.sequences = sequences.length;
  for (const { counts: sequenceCounts } of sequences) {
    const draft = sequenceCounts.points === 0;
    counts.drafts += Number(draft);
    counts.unfinishedSequences += Number(draft || sequenceCounts.untested > 0);
    counts.points += sequenceCounts.points;
    counts.passed += sequenceCounts.passed;
    counts.failed += sequenceCounts.failed;
    counts.untested += sequenceCounts.untested;
  }
  return counts;
}

function combinedStatus(counts, unfinished) {
  if (counts.failed) return 'failed';
  return counts.passed && !unfinished ? 'passed' : 'not-tested';
}

export function buildProjectReport(catalog) {
  const links = new Map(catalog.links.map(link => [link.id, link]));
  const tagsById = new Map(catalog.tags.map(tag => [tag.id, tag]));
  const groupByTagId = new Map((catalog.groups ?? []).flatMap(group => group.tagIds.map(id => [id, group])));
  const sequencesByInputId = new Map();
  for (const sequence of catalog.sequences) {
    const { inputId, outputId } = links.get(sequence.linkId);
    const sequences = sequencesByInputId.get(inputId) ?? [];
    sequences.push({ ...sequence, input: tagsById.get(inputId), output: tagsById.get(outputId) });
    sequencesByInputId.set(inputId, sequences);
  }

  const coveredOutputIds = new Set();
  const counts = { tags: 0, closedTags: 0, missingTags: 0, unfinishedTags: 0, ...emptyCounts() };
  const tags = orderedInputTags(catalog).map((tag, index) => {
    const { closed, reports } = tagTestFor(catalog, tag.id);
    const archivedReport = closed ? reports.at(-1) : null;
    const input = archivedReport?.input ?? tag;
    const source = archivedReport
      ? archivedReport.sequences.map(sequence => ({ ...sequence, id: sequence.sequenceId, input }))
      : (sequencesByInputId.get(tag.id) ?? []);
    const sequences = source.map(summarizeSequence);
    for (const sequence of sequences) coveredOutputIds.add(sequence.output.id);
    const tagCounts = summarizeTag(sequences);
    const missing = sequences.length === 0;
    const unfinished = missing || tagCounts.unfinishedSequences > 0;
    counts.tags++;
    counts.closedTags += Number(closed);
    counts.missingTags += Number(missing);
    counts.unfinishedTags += Number(unfinished);
    for (const [key, value] of Object.entries(tagCounts)) counts[key] += value;
    return {
      input,
      group: groupByTagId.get(tag.id) ?? null,
      order: index + 1,
      closed,
      archivedReport,
      missing,
      status: combinedStatus(tagCounts, unfinished),
      counts: tagCounts,
      sequences
    };
  });
  const untestedOutputs = catalog.tags.filter(tag => tag.kind === 'output' && !coveredOutputIds.has(tag.id));
  counts.untestedOutputs = untestedOutputs.length;
  const status = combinedStatus(counts, counts.unfinishedTags > 0 || untestedOutputs.length > 0);
  return { status, counts, tags, untestedOutputs };
}
