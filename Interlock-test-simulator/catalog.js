import { parseProject } from './project.js';
import { isReportImage } from './report-branding.js';

export class CatalogError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = 'CatalogError';
    this.code = code;
  }
}

export function emptyCatalog() {
  return { tags: [], links: [], sequences: [], groups: [], tagTests: [] };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export const reportTitleMaxLength = 160;
const defaultReportSettings = Object.freeze({ title: '', logo: null, signatureMode: 'manual', signatureImage: null });

export function reportSettingsFor(catalog) {
  return catalog.reportSettings ?? defaultReportSettings;
}

function readReportSettings(value) {
  const { title, logo, signatureMode, signatureImage } = value;
  if (typeof title !== 'string' || title.length > reportTitleMaxLength ||
      !['manual', 'upload'].includes(signatureMode) ||
      (logo !== null && !isReportImage(logo, 'logo')) ||
      (signatureImage !== null && !isReportImage(signatureImage, 'signature'))) {
    throw new CatalogError('invalid-report-settings');
  }
  return Object.freeze({ title: title.trim(), logo, signatureMode, signatureImage });
}

export function setReportSettings(catalog, changes) {
  if (!isRecord(changes)) throw new CatalogError('invalid-report-settings');
  const current = reportSettingsFor(catalog);
  const reportSettings = readReportSettings({ ...current, ...changes });
  const keys = Object.keys(defaultReportSettings);
  if (keys.every(key => reportSettings[key] === current[key])) return catalog;
  if (keys.every(key => reportSettings[key] === defaultReportSettings[key])) {
    const { reportSettings: removed, ...updated } = catalog;
    return updated;
  }
  return { ...catalog, reportSettings };
}

function readId(value, errorCode) {
  if (typeof value !== 'string' || !value.trim() || /[\u0000-\u0020\u007f]/u.test(value)) {
    throw new CatalogError(errorCode);
  }
  return value;
}

function readLabel(value, errorCode) {
  if (typeof value !== 'string' || !value.trim()) throw new CatalogError(errorCode);
  return value.trim();
}

export function findTag(catalog, id) {
  return catalog.tags.find(tag => tag.id === id);
}

export function linkById(catalog, id) {
  return catalog.links.find(link => link.id === id);
}

export function sequenceById(catalog, id) {
  return catalog.sequences.find(sequence => sequence.id === id);
}

export function linksForTag(catalog, tagId) {
  return catalog.links.filter(link => link.inputId === tagId || link.outputId === tagId);
}

export function sequencesForLink(catalog, linkId) {
  return catalog.sequences.filter(sequence => sequence.linkId === linkId);
}

export function sequencesForTag(catalog, tagId) {
  const ids = new Set(linksForTag(catalog, tagId).map(link => link.id));
  return catalog.sequences.filter(sequence => ids.has(sequence.linkId));
}

function readTag(value, errorCode) {
  if (!isRecord(value)) throw new CatalogError(errorCode);
  const { kind, description = '' } = value;
  const id = readId(value.id, errorCode);
  const tag = readLabel(value.tag, errorCode);
  if (!['input', 'output'].includes(kind) || typeof description !== 'string') {
    throw new CatalogError(errorCode);
  }
  return { id, kind, tag, description: description.trim() };
}

export function addTag(catalog, value) {
  const tag = readTag(value, 'invalid-tag');
  if (findTag(catalog, tag.id)) throw new CatalogError('duplicate-id');
  if (catalog.tags.some(entry => entry.kind === tag.kind && entry.tag.toLowerCase() === tag.tag.toLowerCase())) {
    throw new CatalogError('duplicate-tag');
  }
  return { ...catalog, tags: [...catalog.tags, tag] };
}

export function addLink(catalog, value) {
  if (!isRecord(value)) throw new CatalogError('invalid-link');
  const { inputId, outputId } = value;
  const id = readId(value.id, 'invalid-link');
  if (findTag(catalog, inputId)?.kind !== 'input' || findTag(catalog, outputId)?.kind !== 'output') {
    throw new CatalogError('invalid-link');
  }
  const existing = catalog.links.find(link => link.inputId === inputId && link.outputId === outputId);
  if (existing) return catalog;
  requireOpenTag(catalog, inputId);
  if (linkById(catalog, id)) throw new CatalogError('duplicate-id');
  return { ...catalog, links: [...catalog.links, { id, inputId, outputId }] };
}

function copyLinkedProject(catalog, linkId, source) {
  const link = linkById(catalog, linkId);
  if (!link) throw new CatalogError('invalid-sequence');
  requireOpenTag(catalog, link.inputId);
  const input = findTag(catalog, link.inputId);
  let project;
  try {
    project = parseProject(JSON.stringify(source));
  } catch (error) {
    throw new CatalogError('invalid-sequence', error);
  }
  if (project.instrument.tag !== input?.tag || project.instrumentSnapshot.tag !== input?.tag) {
    throw new CatalogError('invalid-sequence');
  }
  return project;
}

export function addSequence(catalog, value) {
  if (!isRecord(value)) throw new CatalogError('invalid-sequence');
  const { linkId } = value;
  const id = readId(value.id, 'invalid-sequence');
  const name = readLabel(value.name, 'invalid-sequence');
  if (sequenceById(catalog, id)) throw new CatalogError('duplicate-id');
  const project = copyLinkedProject(catalog, linkId, value.project);
  return { ...catalog, sequences: [...catalog.sequences, { id, linkId, name, project }] };
}

export function saveSequence(catalog, id, project) {
  const existing = sequenceById(catalog, id);
  if (!existing) throw new CatalogError('invalid-sequence');
  const validatedProject = copyLinkedProject(catalog, existing.linkId, project);
  const sequences = catalog.sequences.map(sequence => sequence.id === id
    ? { ...sequence, project: validatedProject }
    : sequence);
  return { ...catalog, sequences };
}

export function addGroup(catalog, value) {
  if (!isRecord(value)) throw new CatalogError('invalid-group');
  const id = readId(value.id, 'invalid-group');
  const name = readLabel(value.name, 'invalid-group');
  const groups = catalog.groups ?? [];
  if (groups.some(group => group.id === id)) throw new CatalogError('duplicate-id');
  if (groups.some(group => group.name.toLowerCase() === name.toLowerCase())) {
    throw new CatalogError('duplicate-group');
  }
  return { ...catalog, groups: [...groups, { id, name, tagIds: [] }] };
}

export function assignGroup(catalog, tagIds, groupId) {
  const groups = catalog.groups ?? [];
  if (!Array.isArray(tagIds) || tagIds.some(id => findTag(catalog, id)?.kind !== 'input') ||
      (groupId !== null && !groups.some(group => group.id === groupId))) {
    throw new CatalogError('invalid-group');
  }
  const incoming = new Set(tagIds);
  const updated = groups.map(group => {
    const members = group.tagIds.filter(id => !incoming.has(id));
    if (group.id === groupId) members.push(...incoming);
    if (members.length === group.tagIds.length && members.every((id, index) => id === group.tagIds[index])) return group;
    return { ...group, tagIds: members };
  });
  return updated.some((group, index) => group !== groups[index]) ? { ...catalog, groups: updated } : catalog;
}

function moveOrderedItem(items, index, offset) {
  if (index < 0 || !Number.isSafeInteger(offset)) throw new CatalogError('invalid-group');
  const target = Math.max(0, Math.min(index + offset, items.length - 1));
  if (target === index) return items;
  const updated = [...items];
  const [item] = updated.splice(index, 1);
  updated.splice(target, 0, item);
  return updated;
}

export function moveGroup(catalog, groupId, offset) {
  const groups = catalog.groups ?? [];
  const index = groups.findIndex(group => group.id === groupId);
  const updated = moveOrderedItem(groups, index, offset);
  return updated === groups ? catalog : { ...catalog, groups: updated };
}

export function moveGroupTag(catalog, tagId, offset) {
  const groups = catalog.groups ?? [];
  const group = groups.find(entry => entry.tagIds.includes(tagId));
  if (!group) throw new CatalogError('invalid-group');
  const tagIds = moveOrderedItem(group.tagIds, group.tagIds.indexOf(tagId), offset);
  if (tagIds === group.tagIds) return catalog;
  return { ...catalog, groups: groups.map(entry => entry === group ? { ...group, tagIds } : entry) };
}

export function orderedInputTags(catalog, groupId) {
  const groups = catalog.groups ?? [];
  const inputsById = new Map(catalog.tags.filter(tag => tag.kind === 'input').map(tag => [tag.id, tag]));
  if (groupId !== undefined && groupId !== null) {
    const group = groups.find(entry => entry.id === groupId);
    return group ? group.tagIds.map(id => inputsById.get(id)) : [];
  }
  const ordered = groups.flatMap(group => group.tagIds);
  const grouped = new Set(ordered);
  const ungrouped = [...inputsById.values()].filter(tag => !grouped.has(tag.id));
  return groupId === null ? ungrouped : [...ordered.map(id => inputsById.get(id)), ...ungrouped];
}

export function nextOpenTag(catalog, groupId) {
  const finished = new Set((catalog.tagTests ?? []).filter(test => test.closed).map(test => test.tagId));
  return orderedInputTags(catalog, groupId).find(tag => !finished.has(tag.id));
}

export function tagTestFor(catalog, tagId) {
  return catalog.tagTests?.find(test => test.tagId === tagId) ?? { tagId, closed: false, reports: [] };
}

export function tagTestProgress(catalog, tagId) {
  const sequences = sequencesForTag(catalog, tagId);
  const points = sequences.flatMap(sequence => sequence.project.points);
  return {
    total: points.length,
    done: points.filter(point => point.status !== 'not-tested').length,
    sequences: sequences.length,
    drafts: sequences.filter(sequence => sequence.project.points.length === 0).length
  };
}

function requireOpenTag(catalog, tagId) {
  if (tagTestFor(catalog, tagId).closed) throw new CatalogError('tag-test-closed');
}

function readArchivedProject(source, inputTag) {
  let project;
  try {
    project = parseProject(JSON.stringify(source));
  } catch (error) {
    throw new CatalogError('invalid-tag-test', error);
  }
  if (project.instrument.tag !== inputTag || project.instrumentSnapshot.tag !== inputTag) {
    throw new CatalogError('invalid-tag-test');
  }
  return project;
}

function freezeTree(value) {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) freezeTree(child);
  return Object.freeze(value);
}

function readTagReport(value, tagId, version) {
  if (!isRecord(value) || !Array.isArray(value.sequences) || value.version !== version ||
      typeof value.finishedAt !== 'string' || !Number.isFinite(Date.parse(value.finishedAt))) {
    throw new CatalogError('invalid-tag-test');
  }
  const id = readId(value.id, 'invalid-tag-test');
  const input = readTag(value.input, 'invalid-tag-test');
  if (input.kind !== 'input' || input.id !== tagId) throw new CatalogError('invalid-tag-test');
  const sequenceIds = new Set();
  const sequences = value.sequences.map(item => {
    if (!isRecord(item)) throw new CatalogError('invalid-tag-test');
    const sequenceId = readId(item.sequenceId, 'invalid-tag-test');
    const name = readLabel(item.name, 'invalid-tag-test');
    const output = readTag(item.output, 'invalid-tag-test');
    if (output.kind !== 'output' || sequenceIds.has(sequenceId)) throw new CatalogError('invalid-tag-test');
    sequenceIds.add(sequenceId);
    return { sequenceId, name, output, project: readArchivedProject(item.project, input.tag) };
  });
  if (!sequences.some(sequence => sequence.project.points.length)) throw new CatalogError('invalid-tag-test');
  return freezeTree({ id, version, finishedAt: value.finishedAt, input, sequences });
}

function replaceTagTest(catalog, value) {
  const tests = catalog.tagTests ?? [];
  const index = tests.findIndex(test => test.tagId === value.tagId);
  const tagTests = [...tests];
  tagTests[index < 0 ? tagTests.length : index] = Object.freeze(value);
  return { ...catalog, tagTests };
}

export function finishTagTest(catalog, value) {
  if (!isRecord(value)) throw new CatalogError('invalid-tag-test');
  const { tagId, id, finishedAt } = value;
  const input = findTag(catalog, tagId);
  if (input?.kind !== 'input') throw new CatalogError('invalid-tag-test');
  requireOpenTag(catalog, tagId);
  if ((catalog.tagTests ?? []).some(test => test.reports.some(report => report.id === id))) {
    throw new CatalogError('duplicate-id');
  }
  const test = tagTestFor(catalog, tagId);
  const activeSequences = sequencesForTag(catalog, tagId);
  if (!activeSequences.some(sequence => sequence.project.points.length)) throw new CatalogError('no-test-points');
  const sequences = activeSequences.map(sequence => ({
    sequenceId: sequence.id,
    name: sequence.name,
    output: findTag(catalog, linkById(catalog, sequence.linkId).outputId),
    project: sequence.project
  }));
  const version = test.reports.length + 1;
  const report = readTagReport({ id, finishedAt, version, input, sequences }, tagId, version);
  const reports = Object.freeze([...test.reports, report]);
  return replaceTagTest(catalog, { tagId, closed: true, reports });
}

export function reopenTagTest(catalog, tagId) {
  if (findTag(catalog, tagId)?.kind !== 'input') throw new CatalogError('invalid-tag-test');
  const test = tagTestFor(catalog, tagId);
  if (!test.closed) return catalog;
  return replaceTagTest(catalog, { ...test, closed: false });
}

function readGroups(catalog, value) {
  if (!Array.isArray(value)) throw new CatalogError('invalid-group');
  const assigned = new Set();
  for (const group of value) {
    catalog = addGroup(catalog, group);
    if (!Array.isArray(group.tagIds)) throw new CatalogError('invalid-group');
    for (const id of group.tagIds) {
      if (assigned.has(id)) throw new CatalogError('invalid-group');
      assigned.add(id);
    }
    catalog = assignGroup(catalog, group.tagIds, group.id);
  }
  return catalog;
}

function readTagTests(catalog, value) {
  if (!Array.isArray(value)) throw new CatalogError('invalid-tag-test');
  const tagIds = new Set();
  const reportIds = new Set();
  return value.map(test => {
    if (!isRecord(test) || findTag(catalog, test.tagId)?.kind !== 'input' || tagIds.has(test.tagId) ||
        typeof test.closed !== 'boolean' || !Array.isArray(test.reports) || (test.closed && !test.reports.length)) {
      throw new CatalogError('invalid-tag-test');
    }
    tagIds.add(test.tagId);
    const reports = test.reports.map((entry, index) => {
      const report = readTagReport(entry, test.tagId, index + 1);
      if (reportIds.has(report.id)) throw new CatalogError('duplicate-id');
      reportIds.add(report.id);
      return report;
    });
    return Object.freeze({ tagId: test.tagId, closed: test.closed, reports: Object.freeze(reports) });
  });
}

export function parseCatalog(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new CatalogError('invalid-catalog', error);
  }
  if (!isRecord(data) || ![data.tags, data.links, data.sequences].every(Array.isArray)) {
    throw new CatalogError('invalid-catalog');
  }
  let catalog = emptyCatalog();
  for (const tag of data.tags) catalog = addTag(catalog, tag);
  for (const link of data.links) {
    const updated = addLink(catalog, link);
    if (updated === catalog) throw new CatalogError('invalid-link');
    catalog = updated;
  }
  for (const sequence of data.sequences) catalog = addSequence(catalog, sequence);
  if (Object.hasOwn(data, 'groups')) catalog = readGroups(catalog, data.groups);
  if (Object.hasOwn(data, 'tagTests')) catalog.tagTests = readTagTests(catalog, data.tagTests);
  if (Object.hasOwn(data, 'reportSettings')) catalog = setReportSettings(catalog, data.reportSettings);
  return catalog;
}
