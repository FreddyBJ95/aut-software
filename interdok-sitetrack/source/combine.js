import { fieldNames, projectIdentity, sameTag, SiteTrackError } from './storage.js?v=11';

async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, n => n.toString(16).padStart(2,'0')).join('');
}

// Compare actual image bytes, captions and drawings, independent of timestamps.
// Read only one image at a time. Keep the original Blob for the selected version.
export async function describeProject(project, stillOpen = () => true) {
  const records = new Map(project.records.map(record => [record.tagKey,record]));
  const entries = new Map();
  for (const tag of project.tags) {
    const record = records.get(tag.key);
    const photos = [];
    for (const photo of record?.photos ?? []) {
      if (!stillOpen()) throw new Error('cancelled');
      // An unreadable old local image must not prevent rescanning a healthy copy.
      const content = photo.unreadable ? 'unreadable' : await digest(await photo.blob.arrayBuffer());
      photos.push([photo.blob.type, content, photo.caption,
        (photo.marks ?? []).map(m => [m.tool,m.color,m.width,m.points])]);
    }
    const signature = JSON.stringify(record ? [fieldNames.map(f => record[f] ?? ''),photos] : null);
    entries.set(tag.key,{tag,record,signature});
  }
  const data = [projectIdentity(project), project.name, project.createdAt,
    Array.from(entries.values(), e => [e.tag.kind,e.tag.tag,e.tag.description,e.signature,e.record?.updatedAt])];
  const hash = await digest(new TextEncoder().encode(JSON.stringify(data)));
  return {project, entries, hash, version:hash.slice(0,10).toUpperCase()};
}

export function compareProjects(local, incoming) {
  const keys = new Set([...local.entries.keys(), ...incoming.entries.keys()]);
  const issues = [];
  const rows = [];
  const counts = {same:0, automatic:0, conflict:0, local:0, incoming:0};
  for (const key of keys) {
    const left = local.entries.get(key);
    const right = incoming.entries.get(key);
    let kind, selected;
    if (!left || !right) kind = left ? 'local' : 'incoming';
    else if (!sameTag(left.tag,right.tag)) kind = 'conflict';
    else if (left.signature === right.signature) {
      kind = 'same';
      selected = left;
    } else if (!left.record || !right.record) {
      kind = 'automatic';
      selected = left.record ? left : right;
    } else kind = 'conflict'; // Includes an explicit clearing on one phone.
    const row = {key,kind,left,right,selected};
    counts[kind]++;
    rows.push(row);
    if (!selected) issues.push(row);
  }
  issues.sort((a,b) => Number(b.kind === 'conflict') - Number(a.kind === 'conflict'));
  return {local,incoming,rows,issues,counts};
}

export function combinedProject(plan, choices) {
  const tags = [], records = [];
  for (const row of plan.rows) {
    let selected = row.selected;
    if (!selected) {
      const choice = choices.get(row.key);
      if (choice === 'omit' && row.kind !== 'conflict') continue;
      if (choice === 'local') selected = row.left;
      if (choice === 'incoming') selected = row.right;
      if (!selected) throw new SiteTrackError('missing-choice');
    }
    tags.push(selected.tag);
    if (selected.record) records.push(selected.record);
  }
  const source = plan.local.project;
  return {name:source.name, createdAt:source.createdAt, projectId:projectIdentity(source), tags, records};
}
