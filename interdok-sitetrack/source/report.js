import { dateFormatter, t } from './i18n.js?v=12';
import { hasLocation } from './storage.js?v=12';
import { markedImage } from './drawing.js?v=12';

const day = dateFormatter({ dateStyle: 'medium' });
const stamp = dateFormatter({ dateStyle: 'short', timeStyle: 'short' });
const kind = tag => tag.kind === 'input' ? t('Indgang') : t('Udgang');
const two = n => String(n).padStart(2, '0');
function box(cls, ...children) {
  const node = document.createElement('div');
  node.className = cls;
  node.append(...children);
  return node;
}

// Preserve the order within each section and the link to the on-screen photos.
export function reportData(tags, records) {
  const located = [], missing = [];
  let photos = 0;
  tags.forEach((tag, index) => {
    const record = records.get(tag.key);
    if (hasLocation(record)) {
      located.push({tag, record, index});
      photos += record.photos.length;
    } else missing.push(tag);
  });
  return {located, missing, photos};
}

function summary({located, missing, photos}) {
  const total = located.length + missing.length;
  const percent = total ? (missing.length ? Math.min(99, Math.round(100 * located.length / total)) : 100) : 0;
  const metric = (label, value, cls = '') => box('pr-metric ' + cls, box('pr-amount', String(value)), label);
  const bar = box('pr-fill');
  bar.style.width = percent + '%';
  return box('pr-summary',
    metric(t('Tags i alt'), total), metric(t('Registreret'), located.length, 'pr-ok'),
    metric(t('Mangler'), missing.length, missing.length ? 'pr-pending' : ''),
    metric(t('Billeder'), photos),
    box('pr-progress', box('pr-rate', t('Registreret'), box('pr-percent', percent + ' %')), box('pr-track', bar))
  );
}

function sheet(survey, now, first) {
  const brand = box('pr-brand', box('brand-mark'), box('pr-logotype', 'Inter', box('pr-dok','Dok')), 'SiteTrack');
  const heading = box('pr-mast', brand, box('pr-doc', t('Rundgangsrapport')));
  const project = box('pr-project', box('pr-title', survey.name),
    box('pr-created', t('Oprettet ') + day.format(new Date(survey.createdAt))));
  const foot = box('pr-foot', box('pr-by', 'BechGate'), t('Udskrevet ') + stamp.format(now),
    box('pr-version', survey.version ? t('Version ') + survey.version : ''), box('pr-page'));
  const body = box('pr-body');
  const page = box('pr-sheet' + (first ? ' pr-first' : ''), heading, project);
  if (first) page.append(summary(first));
  page.append(body, foot);
  return {page, body};
}

// Limit a single paragraph to a printable height even for long imported notes.
// Count hard line breaks too. Keep words intact when a break is available.
function chunks(text, width, lines) {
  const result = [];
  let part = '', used = 0;
  for (const line of text.split(/(\n)/)) {
    if (used >= lines) { result.push(part); part = ''; used = 0; }
    if (line === '\n') {
      part += line;
      used++;
      continue;
    }
    let tail = line;
    while (tail) {
      if (used >= lines) {
        result.push(part);
        part = '';
        used = 0;
      }
      let end = Math.min(tail.length, width * (lines - used));
      if (end < tail.length) {
        const space = tail.lastIndexOf(' ', end - 1);
        if (space > end / 2) end = space + 1;
        if (/[\uD800-\uDBFF]/.test(tail[end - 1])) end--;
      }
      part += tail.slice(0, end);
      used += Math.ceil(end / width);
      tail = tail.slice(end);
    }
  }
  if (part) result.push(part);
  return result;
}

function details(record) {
  const fields = box('pr-fields');
  for (const [value, label] of [[record.floor, t('Etage')], [record.column, t('Søjle')], [record.nearby, t('Tæt på')]]) {
    fields.append(box('pr-field', box('pr-label', label), value || '–'));
  }
  const parts = [];
  if (record.floor || record.column || record.nearby) parts.push(fields);
  for (const text of chunks(record.location || '', 55, 22)) {
    parts.push(box('pr-note', box('pr-label', t('Præcis placering')), box('pr-copy', text)));
  }
  return parts;
}

function pictures(record, row) {
  const strips = [];
  const images = row.querySelectorAll('img');
  const count = record.photos.length;
  if (count !== images.length) throw new Error('Missing report photo');
  let i = 0;
  while (i < count) {
    const cols = [3, 5, 6].includes(count - i) ? 3 : Math.min(2, count - i);
    const strip = box('pr-photos pr-cols-' + cols);
    for (let col = 0; col < cols; col++, i++) {
      const photo = record.photos[i];
      // Reuse the decoded local source, including the fallback for iOS.
      const img = images[i].cloneNode();
      img.loading = 'eager';
      const label = box('pr-caption', box('pr-index', t('Billede ') + two(i + 1)), photo.caption);
      strip.append(box('pr-photo', markedImage(img, photo.marks), label));
    }
    strips.push(strip);
  }
  return strips;
}

function registration({tag, record, index}, rows) {
  const heading = box('pr-tag', box('pr-code', tag.tag), box('pr-kind', kind(tag)),
    box('pr-stamp', t('Registreret'), record.updatedAt ? '  ·  ' + stamp.format(new Date(record.updatedAt)) : ''));
  const notes = chunks(tag.description, 55, 22).map(text => box('pr-description pr-copy', text));
  const fields = details(record);
  const strips = pictures(record, rows[index]);
  // Place a single portrait alongside the location instead of centering it
  // between large empty gutters. Very long entries use the full page width.
  const single = strips.length === 1 && record.photos.length === 1 && rows[index].querySelector('img');
  if (single && single.naturalWidth < single.naturalHeight &&
      fields.length && (record.location || '').length < 220 && !(record.location || '').includes('\n') &&
      [record.floor, record.column, record.nearby].every(value => !value || value.length < 45)) {
    return {heading, parts:[...notes, box('pr-pair', box('pr-info', ...fields), strips[0])]};
  }
  return {heading, parts:[...notes, ...fields, ...strips]};
}

function checklist(tags) {
  const heading = box('pr-check', box('pr-section', t('Mangler placering'), box('pr-total', String(tags.length))),
    box('pr-line pr-label', box(''), box('', t('Tag')), box('', t('Tagtype')), box('', t('Beskrivelse'))));
  const parts = [];
  for (const tag of tags) {
    const lines = chunks(tag.description, 26, 20);
    if (!lines.length) lines.push('');
    lines.forEach((text, i) => parts.push(box('pr-line', box(i ? '' : 'pr-square'),
      box('pr-code', tag.tag), kind(tag), box('pr-copy', text))));
  }
  return {heading, parts, checklist:true};
}

// Measurements are taken in the exact print width. Keep a registration in
// one piece when it fits a fresh page. Repeat its identity across photo rows.
export function paginate(groups, first, next) {
  const pages = [[]];
  let room = first;
  for (const {heading, parts, checklist} of groups) {
    const total = heading + parts.reduce((a, b) => a + b, 0);
    let start = 0;
    while (start < parts.length) {
      const minimum = heading + parts[start];
      if (minimum > next) throw new Error('Report row exceeds page');
      if (minimum > room || (!checklist && !start && total > room && total <= next && pages.at(-1).length)) {
        pages.push([]);
        room = next;
      }
      const from = start;
      room -= heading;
      while (start < parts.length && parts[start] <= room) room -= parts[start++];
      pages.at(-1).push({from, to:start});
    }
  }
  return pages;
}

export function buildReport(survey, records, rows, now = new Date()) {
  const data = reportData(survey.tags, records);
  const root = box('pr-document');
  root.id = 'print-pages';
  root.setAttribute('aria-hidden', 'true');
  const first = sheet(survey, now, data);
  const other = sheet(survey, now);
  const stage = box('pr-stage');
  const groups = data.located.map(item => registration(item, rows));
  if (data.missing.length) groups.push(checklist(data.missing));
  for (const {heading, parts} of groups) {
    stage.append(heading);
    for (const part of parts) stage.append(part);
  }
  root.append(first.page, other.page, stage);
  document.body.append(root);
  try {
    const height = node => node.getBoundingClientRect().height;
    const sizes = groups.map(({heading, parts, checklist}) => ({
      heading:height(heading), parts:parts.map(height), checklist
    }));
    const pages = paginate(sizes, height(first.body) - 3, height(other.body) - 3);
    other.page.remove();
    let index = 0;
    pages.forEach((items, i) => {
      const {page, body} = i ? sheet(survey, now) : first;
      page.querySelector('.pr-page').textContent = t('Side ') + two(i + 1) + ' / ' + two(pages.length);
      for (const {from, to} of items) {
        const {heading, parts} = groups[index];
        body.append(heading.cloneNode(true), ...parts.slice(from, to));
        if (to === parts.length) index++;
      }
      if (i) root.append(page);
    });
    stage.remove();
    return root;
  } catch (error) {
    root.remove();
    throw error;
  }
}
