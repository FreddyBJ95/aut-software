import { parseProject } from './project.js';

export class CatalogError extends Error {
  constructor(code, cause) {
    super(code, { cause });
    this.name = 'CatalogError';
    this.code = code;
  }
}

export function emptyCatalog() {
  return { tags: [], links: [], sequences: [] };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

export function addTag(catalog, value) {
  if (!isRecord(value)) throw new CatalogError('invalid-tag');
  const { kind, description = '' } = value;
  const id = readId(value.id, 'invalid-tag');
  const tag = readLabel(value.tag, 'invalid-tag');
  if (!['input', 'output'].includes(kind) || typeof description !== 'string') {
    throw new CatalogError('invalid-tag');
  }
  if (findTag(catalog, id)) throw new CatalogError('duplicate-id');
  if (catalog.tags.some(entry => entry.kind === kind && entry.tag.toLowerCase() === tag.toLowerCase())) {
    throw new CatalogError('duplicate-tag');
  }
  return { ...catalog, tags: [...catalog.tags, { id, kind, tag, description: description.trim() }] };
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
  if (linkById(catalog, id)) throw new CatalogError('duplicate-id');
  return { ...catalog, links: [...catalog.links, { id, inputId, outputId }] };
}

function copyLinkedProject(catalog, linkId, source) {
  const link = linkById(catalog, linkId);
  if (!link) throw new CatalogError('invalid-sequence');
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
  return catalog;
}
