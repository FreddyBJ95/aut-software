import { createDrawingEditor, markedImage } from './drawing.js';
import {
  addSurveyTag, createSurvey, listSurveys, loadRecords, MAX_IMPORT_BYTES, MAX_PHOTOS_PER_TAG,
  parseTagExport, saveRecord, SiteTrackError, editSurveyTag, renameSurvey, makeBackup, readBackup
} from './storage.js?v=6';

const $ = id => document.getElementById(id);
const fieldNames = ['floor', 'column', 'nearby', 'location'];
const pageSize = 120;
const dateFormat = new Intl.DateTimeFormat('da', { dateStyle: 'medium' });
const drawing = createDrawingEditor();
const form = $('record-form');
const newTagForm = $('new-tag-form');
const newTagDialog = $('new-tag-dialog');
const roundDialog = $('import-dialog');
const field = name => form.elements.namedItem(name);
const kindName = kind => kind === 'input' ? 'Indgang' : 'Udgang';
const panels = { home: 'home-title', round: 'round-title', tag: 'tag-title', report: 'report-title' };
const importErrors = {
  'invalid-backup': 'Kunne ikke læse sikkerhedskopien. Vælg en komplet .sitetrack-fil.',
  'backup-size': 'Rundgangen indeholder for meget tekst til én sikkerhedskopi.',
  'missing-tag': 'Tagget er ændret. Åbn rundgangen igen.',
  'false-file': 'Filen kunne ikke læses. Vælg den igen fra Filer.',
  'file-too-large': 'Filen er for stor. Vælg en SiteTrack-tagliste på højst 10 MB.',
  'invalid-import': 'Vælg JSON-filen fra “Eksportér tags til SiteTrack” i InterDok.',
  'unsupported-version': 'Denne version af SiteTrack kan ikke læse taglisten.',
  'empty-tags': 'Filen indeholder ingen indgangs- eller udgangstags.',
  'too-many-tags': 'Taglisten indeholder flere end 15.000 tags.',
  'duplicate-tag': 'Taglisten indeholder samme tag flere gange inden for én tagtype.',
  'invalid-survey': 'Indtast et navn på rundgangen.',
  'storage-unavailable': 'Lokal lagring er utilgængelig. Prøv at åbne appen igen.'
};

let surveys = [];
let survey;
let records = new Map();
let selectedFilter = 'all';
let visibleLimit = pageSize;
let view = 'home';
let currentTag;
let draftPhotos = [];
let photoUrls = [];
let dirty = false;
let readingPhotos = false;
let saving = false;
let preparingImport = false;
let creating = false;
let addingTag = false;
let pendingTags;
let pendingBackup;
let renaming = false;
let editingTag = false;
let nextView = 'round';
let reportUrls = [];
let reportBusy = false;
let historyGuard = false;
let roundRequest = 0;
let listScroll = 0;

function element(name, className, content) {
  const result = document.createElement(name);
  if (className) result.className = className;
  if (content) result.textContent = content;
  return result;
}

function message(id, text = '', error = false) {
  const target = $(id);
  target.textContent = text;
  target.classList.toggle('error', error);
  target.hidden = !text;
}

function errorText(error, fallback) {
  if (error?.name === 'QuotaExceededError') return 'Telefonens lager er fyldt. Frigør plads, og prøv igen.';
  return importErrors[error?.code] ?? fallback;
}

function showPanel(id, focus = true) {
  if (view === 'report' && id !== view) clearReport();
  view = id;
  for (const tab of document.querySelectorAll('[data-view]')) {
    tab.disabled = tab.dataset.view !== 'home' && !survey;
    if (tab.dataset.view === (view === 'tag' ? 'round' : view)) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (view !== 'home' && !historyGuard) {
    history.pushState({ siteTrack: true }, '');
    historyGuard = true;
  } else if (view === 'home' && historyGuard) {
    historyGuard = false;
    history.back();
  }
  for (const panel of Object.keys(panels)) $(panel).hidden = panel !== id;
  message('notice');
  window.scrollTo(0, 0);
  if (focus) $(panels[id]).focus({ preventScroll: true });
}

function tagTotal(count) {
  return count === 1 ? '1 tag' : count + ' tags';
}

function row(title, detail, action) {
  const button = element('button', 'row');
  button.type = 'button';
  button.addEventListener('click', action);
  const body = element('span', 'row-main');
  body.append(title);
  if (detail) body.append(element('span', 'row-meta', detail));
  const side = element('span', 'row-side');
  const chevron = element('span', 'chevron');
  chevron.setAttribute('aria-hidden', 'true');
  side.append(chevron);
  button.append(body, side);
  const item = element('li');
  item.append(button);
  return { item, button, body, side };
}

function renderHome() {
  const list = $('rounds');
  list.replaceChildren(...surveys.map(item => row(
    element('span', 'row-title', item.name),
    [tagTotal(item.tags.length), dateFormat.format(new Date(item.createdAt))].join(' · '),
    () => openRound(item)
  ).item));
  list.hidden = !surveys.length;
  $('empty-home').hidden = Boolean(surveys.length);
  $(surveys.length ? 'home-actions' : 'empty-import').append($('import'));
  $(surveys.length ? 'home-actions' : 'empty-new').append($('new-round'));
  $('import').classList.toggle('primary', !surveys.length);
  $('new-round').classList.toggle('primary', !!surveys.length);
}

function hasLocation(record) {
  return Boolean(record && (fieldNames.some(name => record[name]) || record.photos.length));
}

function renderRound() {
  $('round-title').textContent = survey.name;
  const count = {
    all: survey.tags.length,
    input: survey.tags.filter(tag => tag.kind === 'input').length
  };
  count.output = count.all - count.input;
  const empty = !count.all;
  $('coverage')?.toggleAttribute('hidden', empty);
  $('empty-round')?.toggleAttribute('hidden', !empty);
  $('tag-browser')?.toggleAttribute('hidden', empty);
  $('new-tag')?.removeAttribute('disabled');
  if (empty) return;
  for (const span of document.querySelectorAll('[data-count]')) span.textContent = count[span.dataset.count];
  const located = survey.tags.filter(tag => hasLocation(records.get(tag.key))).length;
  $('coverage-label').textContent = located + ' / ' + count.all;
  $('coverage-value').max = count.all;
  $('coverage-value').value = located;
  renderTagList();
}

function renderTagList() {
  const search = $('tag-search').value.trim().toLowerCase();
  const missingOnly = $('unlocated').checked;
  const filtered = survey.tags.filter(tag => {
    const saved = records.get(tag.key);
    return (selectedFilter === 'all' || selectedFilter === tag.kind) &&
      (!missingOnly || !hasLocation(saved)) &&
      (!search || [tag.tag, tag.description, ...fieldNames.map(name => saved?.[name]), ...(saved?.photos.map(photo => photo.caption) ?? [])].join(' ').toLowerCase().includes(search));
  });
  const shown = filtered.slice(0, visibleLimit);
  $('tags').replaceChildren(...shown.map(tag => {
    const saved = records.get(tag.key);
    const title = element('span', 'row-title');
    title.append(element('strong', 'row-tag', tag.tag), element('span', 'kind ' + tag.kind, kindName(tag.kind)));
    const location = [
      saved?.floor && 'Etage ' + saved.floor, saved?.column && 'Søjle ' + saved.column,
      saved?.nearby, saved?.location
    ].filter(Boolean).join(' · ');
    const result = row(title, tag.description, () => openTag(tag, saved));
    result.button.dataset.tagKey = tag.key;
    result.button.dataset.kind = tag.kind;
    result.button.classList.toggle('complete', hasLocation(saved));
    if (saved?.photos.length) {
      result.body.append(element('span', 'row-photo-count', saved.photos.length === 1 ? '1 billede' : saved.photos.length + ' billeder'));
    }
    if (location) result.body.append(element('span', 'row-location', location));
    if (hasLocation(saved)) result.side.prepend(element('span', 'located', 'Registreret'));
    else if (!missingOnly) result.side.prepend(element('span', 'located pending', 'Mangler'));
    return result.item;
  }));
  $('tag-result-count').textContent = shown.length < filtered.length
    ? shown.length + ' af ' + tagTotal(filtered.length)
    : tagTotal(filtered.length);
  $('no-tags').hidden = Boolean(filtered.length);
  $('more-tags').hidden = filtered.length <= visibleLimit;
}

function selectTagFilter(filter) {
  selectedFilter = filter;
  visibleLimit = pageSize;
  for (const button of document.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === selectedFilter));
  }
}

function resetTagFilters() {
  $('tag-search').value = '';
  $('unlocated').checked = false;
  selectTagFilter('all');
}

function openRoundDialog(tags, fileName = '', backup, rename = false) {
  renaming = rename;
  pendingBackup = backup;
  $('import-title').textContent = rename ? 'Omdøb rundgang' : backup ? 'Åbn sikkerhedskopi' : 'Ny rundgang';
  $('confirm-import').textContent = rename ? 'Gem navn' : backup ? 'Opret kopi' : 'Opret rundgang';
  pendingTags = tags;
  $('import-file')?.toggleAttribute('hidden', !fileName);
  $('import-filename').textContent = fileName;
  const inputCount = tags.filter(tag => tag.kind === 'input').length;
  const outputCount = tags.length - inputCount;
  $('import-summary').textContent = inputCount + ' ' + (inputCount === 1 ? 'indgang' : 'indgange') +
    ' · ' + outputCount + ' ' + (outputCount === 1 ? 'udgang' : 'udgange');
  const proposed = fileName.replace(/\.json$/i, '').replace(/^interdok-sitetrack[-_]?/i, '');
  $('round-name').value = !proposed || /^\d{4}-\d\d-\d\d$/.test(proposed) ? '' : proposed.slice(0, 120);
  if (rename) $('round-name').value = survey.name;
  if (backup) {
    $('round-name').value = backup.name.slice(0, 113) + ' (kopi)';
    const count = backup.records.reduce((sum, record) => sum + record.photos.length, 0);
    $('import-summary').textContent += ' · ' + count + (count === 1 ? ' billede' : ' billeder') + '. Originalen bevares.';
  }
  message('import-error');
  roundDialog.showModal();
  $('round-name').focus();
}

async function openRound(item) {
  const request = ++roundRequest;
  try {
    const saved = await loadRecords(item.id);
    if (request !== roundRequest) return;
    survey = item;
    records = new Map(saved.map(record => [record.tagKey, record]));
    resetTagFilters();
    listScroll = 0;
    renderRound();
    showPanel('round');
  } catch (error) {
    if (request === roundRequest) message('notice', errorText(error, 'Rundgangen kunne ikke åbnes.'), true);
  }
}

function releasePhotoUrls() {
  photoUrls.forEach(url => URL.revokeObjectURL(url));
  photoUrls = [];
}

function updateControls() {
  const full = draftPhotos.length >= MAX_PHOTOS_PER_TAG;
  const busy = saving || readingPhotos;
  $('take-photo').disabled = busy || full;
  $('pick-photo').disabled = busy || full;
  $('back-round').disabled = $('edit-tag').disabled = busy;
  $('save').disabled = busy;
  for (const button of $('photos').querySelectorAll('button')) button.disabled = busy;
  $('save').textContent = saving ? 'Gemmer…' : 'Gem registrering';
  form.setAttribute('aria-busy', String(busy));
  updateSaveStatus();
}

function updateSaveStatus() {
  const saved = hasLocation(records.get(currentTag?.key));
  message('save-status', dirty ? 'Ændringer afventer gemning' : saved ? 'Registrering gemt' : '');
}

function renderPhotos() {
  releasePhotoUrls();
  $('photo-count').textContent = draftPhotos.length + ' af ' + MAX_PHOTOS_PER_TAG;
  $('photos').replaceChildren(...draftPhotos.map((photo, index) => {
    const number = index + 1;
    const src = URL.createObjectURL(photo.blob);
    photoUrls.push(src);
    const item = element('li');
    const thumb = element('button', 'photo-thumb');
    thumb.type = 'button';
    thumb.setAttribute('aria-label', 'Vis billede ' + number);
    const img = element('img');
    img.src = src;
    img.alt = '';
    img.decoding = 'async';
    thumb.append(markedImage(img, photo.marks));
    const draw = element('button', 'button photo-draw', photo.marks?.length ? 'Ret tegning' : 'Tegn');
    draw.type = 'button';
    draw.setAttribute('aria-label', draw.textContent + ' på billede ' + number);
    function editPhoto() {
      if (saving || readingPhotos) return;
      drawing.open(src, number, photo.marks, marks => {
        if (marks.length) photo.marks = marks;
        else delete photo.marks;
        dirty = true;
        renderPhotos();
        message('photo-status', 'Tryk på Gem registrering for at gemme ændringerne.');
        $('photos').children[index].querySelector('.photo-draw').focus({ preventScroll: true });
      });
    }
    draw.addEventListener('click', editPhoto);
    thumb.addEventListener('click', () => {
      const image = element('img');
      image.src = src;
      image.alt = 'Billede ' + number + ' af placering';
      const frame = markedImage(image, photo.marks);
      $('large-frame').replaceChildren(frame);
      message('large-caption', photo.caption);
      const toggle = $('large-original');
      toggle.hidden = !photo.marks?.length;
      toggle.textContent = 'Vis original';
      toggle.onclick = () => {
        const hidden = frame.classList.toggle('original');
        toggle.textContent = hidden ? 'Vis tegning' : 'Vis original';
      };
      $('large-draw').textContent = draw.textContent;
      $('large-draw').onclick = () => {
        $('photo-dialog').close();
        editPhoto();
      };
      $('photo-dialog').showModal();
    });
    const label = element('label', '', 'Billedtekst');
    const caption = element('input');
    caption.value = photo.caption;
    caption.maxLength = 250;
    caption.placeholder = 'Fx oversigt';
    caption.setAttribute('aria-label', 'Billedtekst til billede ' + number);
    caption.addEventListener('input', () => { photo.caption = caption.value; });
    label.append(caption);
    const remove = element('button', 'button photo-remove', 'Fjern');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Fjern billede ' + number);
    remove.addEventListener('click', () => {
      if (saving || readingPhotos) return;
      draftPhotos.splice(index, 1);
      dirty = true;
      renderPhotos();
      $('pick-photo').focus();
    });
    const actions = element('div', 'image-actions');
    actions.append(draw, remove);
    item.append(thumb, actions, label);
    return item;
  }));
  updateControls();
}

function openTag(tag, record) {
  listScroll = window.scrollY;
  currentTag = tag;
  dirty = false;
  draftPhotos = (record?.photos ?? []).map(photo => ({ ...photo }));
  for (const name of fieldNames) field(name).value = record?.[name] ?? '';
  renderTagHeading();
  message('form-error');
  message('photo-status');
  renderPhotos();
  showPanel('tag');
}

function renderTagHeading() {
  const tag = currentTag;
  $('tag-context').textContent = survey.name;
  $('tag-title').textContent = tag.tag;
  $('tag-kind').textContent = kindName(tag.kind);
  $('tag-kind').className = 'kind ' + tag.kind;
  $('tag-description').textContent = tag.description;
  $('tag-description').hidden = !tag.description;
}

function returnToList() {
  const key = currentTag.key;
  dirty = false;
  draftPhotos = [];
  currentTag = undefined;
  releasePhotoUrls();
  $('photos').replaceChildren();
  renderRound();
  showPanel('round', false);
  window.scrollTo(0, listScroll);
  const row = [...$('tags').querySelectorAll('button')].find(button => button.dataset.tagKey === key);
  (row ?? $('round-title')).focus({ preventScroll: true });
}

async function prepareImport(file, restore = false) {
  if (preparingImport || roundDialog.open || $('tag-file').disabled) return;
  preparingImport = true;
  $('restore').disabled = $('import').disabled = true;
  $('new-round')?.setAttribute('disabled', '');
  message('notice');
  try {
    if (restore) {
      const backup = await readBackup(file);
      openRoundDialog(backup.tags, file.name, backup);
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) throw new SiteTrackError('file-too-large');
    openRoundDialog(parseTagExport(await file.text()), file.name);
  } catch (error) {
    message('notice', errorText(error, importErrors['false-file']), true);
  } finally {
    preparingImport = false;
    $('restore').disabled = $('import').disabled = false;
    $('new-round')?.removeAttribute('disabled');
  }
}

async function compressPhoto(file) {
  if (file.size > 40 * 1024 * 1024) throw new Error('Image too large');
  const original = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = original;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('No image context');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .84));
    if (!blob?.size) throw new Error('Image could not be compressed');
    return { id: crypto.randomUUID(), blob, caption: '' };
  } finally {
    URL.revokeObjectURL(original);
  }
}

async function addPhotos(files) {
  if (readingPhotos || saving || !currentTag || !files.length) return;
  const remaining = MAX_PHOTOS_PER_TAG - draftPhotos.length;
  readingPhotos = true;
  updateControls();
  message('photo-status', 'Behandler billeder…');
  let failed = 0;
  for (const file of files.slice(0, remaining)) {
    try {
      draftPhotos.push(await compressPhoto(file));
      dirty = true;
    } catch {
      failed++;
    }
  }
  readingPhotos = false;
  renderPhotos();
  if (failed) message('photo-status', 'Nogle billeder kunne ikke læses. Prøv med JPG eller PNG.', true);
  else if (files.length > remaining) message('photo-status', 'Der er plads til ' + MAX_PHOTOS_PER_TAG + ' billeder pr. tag.');
  else message('photo-status');
}

$('import').addEventListener('click', () => $('tag-file').click());
$('new-round')?.addEventListener('click', () => {
  if (!preparingImport && !roundDialog.open) openRoundDialog([]);
});
$('tag-file').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) prepareImport(file);
});
$('cancel-import').addEventListener('click', () => roundDialog.close());
roundDialog.addEventListener('cancel', event => { if (creating) event.preventDefault(); });
roundDialog.addEventListener('close', () => {
  if (!roundDialog.open) pendingTags = pendingBackup = undefined;
});
$('rename-round').addEventListener('click', () => openRoundDialog([], '', null, true));
$('restore').addEventListener('click', () => {
  $('menu').open = false;
  if (view === 'tag' && (dirty || readingPhotos || saving)) {
    message('notice', 'Gem eller afslut registreringen, før du åbner en kopi.', true);
    return;
  }
  $('backup-file').click();
});
$('backup-file').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) prepareImport(file, true);
});
$('import-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (creating || !pendingTags) return;
  creating = true;
  $('cancel-import').disabled = $('confirm-import').disabled = true;
  try {
    if (renaming) {
      survey = await renameSurvey(survey.id, $('round-name').value);
      surveys = surveys.map(item => item.id === survey.id ? survey : item);
      renderHome();
      renderRound();
      roundDialog.close();
      return;
    }
    const item = await createSurvey($('round-name').value, pendingTags, pendingBackup);
    if (view === 'tag') returnToList();
    surveys.unshift(item);
    renderHome();
    roundDialog.close();
    await openRound(item);
    navigator.storage?.persist?.().catch(() => {});
  } catch (error) {
    message('import-error', errorText(error, 'Rundgangen kunne ikke gemmes.'), true);
  } finally {
    creating = false;
    $('cancel-import').disabled = $('confirm-import').disabled = false;
  }
});
function tagDialog(edit) {
  editingTag = edit;
  newTagForm.reset();
  $('new-tag-title').textContent = edit ? 'Ret tag' : 'Nyt tag';
  $('confirm-new-tag').textContent = edit ? 'Gem tag' : 'Tilføj tag';
  if (edit) {
    for (const name of ['tag', 'description', 'kind']) newTagForm.elements.namedItem(name).value = currentTag[name];
  }
  message('new-tag-error');
  newTagDialog.showModal();
}
$('new-tag').addEventListener('click', () => tagDialog(false));
$('edit-tag').addEventListener('click', () => tagDialog(true));
$('cancel-new-tag')?.addEventListener('click', () => newTagDialog.close());
newTagDialog?.addEventListener('cancel', event => { if (addingTag) event.preventDefault(); });
newTagForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (view !== (editingTag ? 'tag' : 'round') || addingTag) return;
  addingTag = true;
  $('cancel-new-tag').disabled = $('confirm-new-tag').disabled = true;
  message('new-tag-error');
  try {
    const draft = Object.fromEntries(new FormData(newTagForm));
    const result = editingTag ? await editSurveyTag(survey.id, currentTag.key, draft) : await addSurveyTag(survey.id, draft);
    survey = result.survey;
    surveys = surveys.map(item => item.id === survey.id ? survey : item);
    renderHome();
    newTagDialog.close();
    if (editingTag) {
      const previous = records.get(currentTag.key);
      if (previous) {
        records.delete(currentTag.key);
        records.set(result.tag.key, { ...previous, tagKey: result.tag.key });
      }
      if (currentTag.key !== result.tag.key) resetTagFilters();
      currentTag = result.tag;
      renderTagHeading();
    } else {
      resetTagFilters();
      openTag(result.tag);
    }
  } catch (error) {
    const feedback = {
      'duplicate-tag': 'Der findes allerede et tag med dette navn og denne type i rundgangen.',
      'invalid-tag': 'Indtast et gyldigt tag, og vælg en tagtype.',
      'too-many-tags': 'Rundgangen kan højst indeholde 15.000 tags.'
    };
    message('new-tag-error', feedback[error.code] ?? errorText(error, 'Tagget kunne ikke gemmes.'), true);
  } finally {
    addingTag = false;
    $('cancel-new-tag').disabled = $('confirm-new-tag').disabled = false;
  }
});
function navigate(target) {
  if (saving || readingPhotos || preparingImport || creating || addingTag || reportBusy || view === target) return;
  if (view === 'tag') {
    if (dirty) {
      nextView = target;
      $('leave-dialog').returnValue = '';
      $('leave-dialog').showModal();
      return;
    }
    returnToList();
    if (target === 'round') return;
  }
  if (target === 'home') {
    roundRequest++;
    showPanel('home');
  } else if (target === 'report') {
    renderReport();
    showPanel('report');
  } else {
    renderRound();
    showPanel('round');
  }
}
for (const tab of document.querySelectorAll('[data-view]')) {
  tab.addEventListener('click', () => navigate(tab.dataset.view));
}
$('back-round').addEventListener('click', () => navigate('round'));
window.addEventListener('popstate', () => {
  if (!historyGuard) return;
  historyGuard = false;
  if (view === 'round' && !document.querySelector('dialog[open]') && !preparingImport) {
    navigate('home');
    return;
  }
  history.pushState({ siteTrack: true }, '');
  historyGuard = true;
  const dialog = document.querySelector('dialog[open]');
  if (dialog) {
    if (dialog.id === 'drawing-dialog') drawing.requestClose();
    else if (!creating && !addingTag) dialog.close('stay');
  } else if (view !== 'home') navigate('round');
});
$('photos-shortcut').addEventListener('click', () => {
  $('photos-title').focus({ preventScroll: true });
  $('photos-title').closest('section').scrollIntoView({ block: 'start' });
});
$('leave-dialog').addEventListener('close', event => {
  if (event.currentTarget.returnValue === 'leave') {
    dirty = false;
    navigate(nextView);
  }
});
$('large-close').addEventListener('click', () => $('photo-dialog').close());
$('photo-dialog').addEventListener('close', () => {
  $('large-frame').replaceChildren();
  $('large-draw').onclick = $('large-original').onclick = null;
});
$('tag-search').addEventListener('input', () => { visibleLimit = pageSize; renderTagList(); });
$('unlocated').addEventListener('change', () => { visibleLimit = pageSize; renderTagList(); });
$('reset-filters').addEventListener('click', () => {
  resetTagFilters();
  renderTagList();
  $('tag-search').focus();
});
$('more-tags').querySelector('button').addEventListener('click', () => {
  const oldCount = visibleLimit;
  visibleLimit += pageSize;
  renderTagList();
  $('tags').children[oldCount]?.firstElementChild?.focus();
});
for (const button of document.querySelectorAll('[data-filter]')) {
  button.addEventListener('click', () => {
    selectTagFilter(button.dataset.filter);
    renderTagList();
  });
}
for (const [button, input] of [['take-photo', 'camera-file'], ['pick-photo', 'photo-file']]) {
  $(button).addEventListener('click', () => $(input).click());
  $(input).addEventListener('change', event => {
    const files = [...event.target.files];
    event.target.value = '';
    addPhotos(files);
  });
}

form.addEventListener('input', event => {
  if (dirty || event.target.type === 'file') return;
  dirty = true;
  updateSaveStatus();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!currentTag || saving || readingPhotos) return;
  const draft = Object.fromEntries(fieldNames.map(name => [name, field(name).value.trim()]));
  const record = { ...draft, tagKey: currentTag.key, photos: draftPhotos };
  if (!hasLocation(record) && !records.has(currentTag.key)) {
    message('form-error', 'Tilføj en placering eller et billede.', true);
    field('floor').focus();
    return;
  }
  saving = true;
  updateControls();
  for (const input of form.querySelectorAll('input, textarea')) input.readOnly = true;
  message('form-error');
  try {
    const saved = await saveRecord(survey.id, record);
    records.set(saved.tagKey, saved);
    returnToList();
    message('notice', hasLocation(saved) ? 'Placering gemt.' : 'Placering ryddet.');
  } catch (error) {
    const photoStorageBlocked = error?.name === 'UnknownError' && /Blob\/File data/.test(error.message);
    const fallback = photoStorageBlocked
      ? 'Browseren kunne ikke gemme billederne. Brug den installerede app eller en almindelig browserfane.'
      : 'Placeringen kunne ikke gemmes. Dine ændringer er stadig åbne.';
    message('form-error', errorText(error, fallback), true);
  } finally {
    saving = false;
    for (const input of form.querySelectorAll('input, textarea')) input.readOnly = false;
    updateControls();
  }
});
window.addEventListener('beforeunload', event => {
  if (view !== 'tag' || (!dirty && !saving && !readingPhotos && !drawing.changed)) return;
  event.preventDefault();
  event.returnValue = true;
});

async function waitForOfflineControl() {
  const worker = navigator.serviceWorker;
  if (!worker) throw new Error('Offlinebrug kræver en service worker.');
  if (worker.controller) return;

  await worker.register('./sw.js');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      worker.removeEventListener('controllerchange', check);
      reject(new Error('Offlinebeskyttelsen blev ikke aktiv.'));
    }, 15000);
    function check() {
      if (!worker.controller) return;
      clearTimeout(timeout);
      worker.removeEventListener('controllerchange', check);
      resolve();
    }
    worker.addEventListener('controllerchange', check);
    check();
  });
}

async function startApp() {
  try {
    if (!navigator.serviceWorker?.controller) message('notice', 'Klargør SiteTrack til offlinebrug…');
    await waitForOfflineControl();
  } catch {
    message('notice', 'SiteTrack kunne ikke blive klar til offlinebrug. Åbn appen online i Safari eller Chrome, og prøv igen.', true);
    return;
  }
  try {
    surveys = await listSurveys();
    renderHome();
    message('notice');
    $('restore').disabled = $('import').disabled = $('tag-file').disabled = false;
    $('new-round')?.removeAttribute('disabled');
  } catch (error) {
    message('notice', errorText(error, 'Lokal lagring kunne ikke åbnes i denne browser.'), true);
  }
}

if (navigator.serviceWorker) {
  const worker = navigator.serviceWorker;
  let controller = worker.controller;
  worker.addEventListener('controllerchange', () => {
    const next = worker.controller;
    if (controller && next && next !== controller) $('app-update').hidden = false;
    controller = next;
  });
}
$('reload-app').addEventListener('click', () => {
  if (reportBusy || dirty || readingPhotos || saving || preparingImport || creating || addingTag || document.querySelector('dialog[open]')) {
    $('app-update-message').textContent = 'Afslut eller gem dine ændringer, før du genindlæser.';
    return;
  }
  window.location.reload();
});

const appearance = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const selection = $('theme').value;
  const dark = selection === 'dark' || (selection === 'system' && appearance.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
try {
  const theme = localStorage.getItem('sitetrack-theme');
  if (['system','light','dark'].includes(theme)) $('theme').value = theme;
} catch { /* A blocked preference store need not block the app. */ }
applyTheme();
appearance.addEventListener('change', applyTheme);
$('theme').addEventListener('change', () => {
  applyTheme();
  try { localStorage.setItem('sitetrack-theme', $('theme').value); } catch { /* Session only. */ }
});
document.addEventListener('click', event => {
  if (!$('menu').contains(event.target)) $('menu').open = false;
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && $('menu').open) {
    $('menu').open = false;
    $('menu').querySelector('summary').focus();
  }
});
startApp();

function clearReport() {
  $('report-rows').replaceChildren();
  for (const url of reportUrls) URL.revokeObjectURL(url);
  reportUrls = [];
}

function renderReport() {
  clearReport();
  const list = document.createDocumentFragment();
  let complete = 0;
  for (const tag of survey.tags) {
    const record = records.get(tag.key);
    const found = hasLocation(record);
    if (found) complete++;
    const item = element('li', 'report-item');
    const heading = element('div', 'row-title');
    heading.append(element('strong', 'row-tag', tag.tag), element('span', 'kind ' + tag.kind, kindName(tag.kind)));
    heading.append(element('span', found ? 'located' : 'located pending', found ? 'Registreret' : 'Mangler placering'));
    item.append(heading);
    if (tag.description) item.append(element('p', 'row-meta', tag.description));
    if (found) {
      const details = element('dl');
      for (const [name, title] of [['floor', 'Etage'], ['column', 'Søjle'], ['nearby', 'Tæt på'], ['location', 'Placering']]) {
        if (record[name]) details.append(element('dt', '', title), element('dd', '', record[name]));
      }
      if (details.children.length) item.append(details);
      if (record.photos.length) {
        const gallery = element('div', 'report-photos');
        for (const photo of record.photos) {
          const figure = element('figure');
          const img = element('img');
          img.alt = photo.caption || tag.tag;
          img.loading = 'lazy';
          img.src = URL.createObjectURL(photo.blob);
          reportUrls.push(img.src);
          figure.append(markedImage(img, photo.marks));
          if (photo.caption) figure.append(element('figcaption', '', photo.caption));
          gallery.append(figure);
        }
        item.append(gallery);
      }
    }
    list.append(item);
  }
  $('report-name').textContent = survey.name;
  $('report-count').textContent = [dateFormat.format(new Date(survey.createdAt)), complete + ' af ' + tagTotal(survey.tags.length) +
    ' med placering', (survey.tags.length - complete) + ' mangler', reportUrls.length + (reportUrls.length === 1 ? ' billede' : ' billeder')].join(' · ');
  $('report-rows').append(list);
  $('print-report').disabled = !survey.tags.length;
}

$('print-report').addEventListener('click', async () => {
  if (reportBusy) return;
  reportBusy = true;
  const button = $('print-report');
  button.disabled = true;
  button.textContent = 'Klargør…';
  try {
    const images = [...$('report-rows').querySelectorAll('img')];
    // Print must also include images that have not yet scrolled into view.
    for (let index = 0; index < images.length; index += 6) {
      await Promise.all(images.slice(index, index + 6).map(image => {
        image.loading = 'eager';
        return image.decode();
      }));
    }
    window.print();
  } catch {
    message('notice', 'Rapporten kunne ikke klargøres. Kontrollér, at alle billeder kan åbnes.', true);
  } finally {
    button.textContent = 'Udskriv / PDF';
    button.disabled = reportBusy = false;
  }
});

$('download-backup').addEventListener('click', () => {
  try {
    const backup = makeBackup(survey, records.values());
    const link = element('a');
    const safeName = survey.name.replace(/[^a-z0-9æøå_-]+/gi, '-').slice(0, 70);
    link.download = 'SiteTrack-' + safeName + '-' + new Date().toISOString().slice(0, 10) + '.sitetrack';
    link.href = URL.createObjectURL(backup);
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  } catch (error) {
    message('notice', errorText(error, 'Sikkerhedskopien kunne ikke oprettes.'), true);
  }
});
