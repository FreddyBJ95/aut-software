import { buildReport } from './report.js?v=13';
import { t, initLanguage, dateFormatter, translateStatus } from './i18n.js?v=12';
import { checkPictures, displayPhoto } from './photos.js?v=12';
import { initTeam } from './team.js?v=16';
import { describeProject } from './combine.js?v=12';
import { initWifi } from './wifi.js?v=18';
import { initSharing } from './sharing.js?v=18';
import { createDrawingEditor, markedImage } from './drawing.js?v=12';
import {
  fieldNames, hasLocation, registrationMode, sameTag,
  addSurveyTag, createSurvey, listSurveys, loadSurvey, projectIdentity, updateTrash, MAX_IMPORT_BYTES, MAX_PHOTOS_PER_TAG,
  parseTagExport, saveRecord, SiteTrackError, replaceTag, renameSurvey, makeBackup, readBackup
} from './storage.js?v=12';

const $ = id => document.getElementById(id);
const savedDate = dateFormatter({ dateStyle: 'medium', timeStyle: 'short' });
const pageSize = 120;
const dateFormat = dateFormatter({ dateStyle: 'medium' });
const drawing = createDrawingEditor();
const form = $('record-form');
const newTagForm = $('new-tag-form');
const newTagDialog = $('new-tag-dialog');
const roundDialog = $('import-dialog');
const field = name => form.elements.namedItem(name);
const kindName = kind => kind === 'input' ? t('Indgang') : t('Udgang');
const panels = { home: 'home-title', round: 'round-title', tag: 'tag-title', report: 'report-title' };
const importErrors = () => ({
  'invalid-photo': t('Et billede kunne ikke åbnes. Behold originalen, og send projektet igen.'),
  'missing-choice': t('Vælg, hvad der skal med for hvert tag.'),
  'invalid-backup': t('Kunne ikke læse sikkerhedskopien. Vælg en komplet .sitetrack-fil.'),
  'backup-size': t('Rundgangen indeholder for meget tekst til én sikkerhedskopi.'),
  'stale-record': t('Tagget er ændret i et andet vindue. Dine ændringer er ikke gemt. Genindlæs appen for at se den nyeste registrering.'),
  'missing-survey': t('Projektet er flyttet eller slettet. Tjek Papirkurv i menuen.'),
  'stale-survey': t('Projektet er ændret i et andet vindue. Åbn listen igen.'),
  'missing-tag': t('Tagget er ændret. Åbn rundgangen igen.'),
  'false-file': t('Filen kunne ikke læses. Vælg den igen fra Filer.'),
  'file-too-large': t('Filen er for stor. Vælg en SiteTrack-tagliste på højst 10 MB.'),
  'invalid-import': t('Vælg JSON-filen fra “Eksportér tags til SiteTrack” i InterDok.'),
  'unsupported-version': t('Denne version af SiteTrack kan ikke læse taglisten.'),
  'empty-tags': t('Filen indeholder ingen indgangs- eller udgangstags.'),
  'too-many-tags': t('Taglisten indeholder flere end 15.000 tags.'),
  'duplicate-tag': t('Taglisten indeholder samme tag flere gange inden for én tagtype.'),
  'invalid-survey': t('Indtast et navn på rundgangen.'),
  'storage-unavailable': t('Lokal lagring er utilgængelig. Prøv at åbne appen igen.')
});

let surveys = [];
let survey;
let records = new Map();
let selectedFilter = 'all';
let visibleLimit = pageSize;
let view = 'home';
let currentTag;
let draftTag;
let mode;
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

const dynamicMessages = new Map();
function message(id, text = '', error = false) {
  if (typeof text === 'function') {
    dynamicMessages.set(id,text);
    text = text();
  } else dynamicMessages.delete(id);
  const target = $(id);
  target.textContent = text;
  target.classList.toggle('error', error);
  target.hidden = !text;
}

function errorText(error, fallback) {
  if (error?.name === 'QuotaExceededError') return t('Telefonens lager er fyldt. Frigør plads, og prøv igen.');
  return importErrors()[error?.code] ?? fallback;
}

function showPanel(id, focus = true) {
  if (view === 'report' && id !== view) clearReport();
  view = id;
  $('trash-project').hidden = id === 'home' || !survey;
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
  return count === 1 ? t('1 tag') : count + t(' tags');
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

const trashDialog = $('trash-dialog');
let trashTarget;
let trashBusy = false;

function setSurveyLists({active, trashed}, switching = false) {
  surveys = active;
  if (!switching && survey && !dirty && !active.some(item => item.id === survey.id)) clearOpenSurvey();
  $('open-trash').textContent = trashed.length ? 'Papirkurv (' + trashed.length + ')' : 'Papirkurv';
  renderHome();
}

function clearOpenSurvey() {
  roundRequest++;
  survey = currentTag = draftTag = mode = undefined;
  draftPhotos = [];
  releasePhotoUrls();
  records.clear();
  form.reset();
  for (const id of ['photos', 'tags', 'location-summary']) $(id).replaceChildren();
  showPanel('home');
}

function trashDetails(item) {
  return tagTotal(item.tags.length) + (item.trash.beforeMerge ? t(' · Før sammenlægning · ') : t(' · Slettet ')) + savedDate.format(new Date(item.trash.at));
}

function showTrash(trashed) {
  trashTarget = undefined;
  $('trash-title').textContent = 'Papirkurv';
  $('trash-confirm').hidden = true;
  $('trash-browse').hidden = $('close-trash').hidden = false;
  $('trash-empty').hidden = trashed.length > 0;
  $('trash-list').replaceChildren(...trashed.map(item => {
    const entry = element('li');
    const actions = element('div', 'dialog-footer');
    const restore = element('button', 'button primary', t('Gendan'));
    const purge = element('button', 'button danger-button', t('Slet permanent'));
    restore.type = purge.type = 'button';
    restore.addEventListener('click', () => commitTrash(item, 'restore'));
    purge.addEventListener('click', () => confirmTrash(item));
    actions.append(restore, purge);
    entry.append(element('strong', '', item.name), element('span', 'row-meta', trashDetails(item)), actions);
    return entry;
  }));
  message('trash-status');
  trashDialog.scrollTop = 0;
  $('trash-title').focus({preventScroll:true});
}

function confirmTrash(item) {
  if (trashBusy) return;
  trashTarget = item;
  const purge = Boolean(item.trash);
  $('trash-title').textContent = purge ? t('Slet permanent?') : t('Slet projekt?');
  $('trash-browse').hidden = $('close-trash').hidden = true;
  $('trash-confirm').hidden = false;
  $('trash-name').textContent = item.name;
  if (purge) {
    $('trash-summary').textContent = trashDetails(item);
  } else {
    const count = [...records.values()].reduce((sum, record) => sum + record.photos.length, 0);
    $('trash-summary').textContent = tagTotal(item.tags.length) + ' · ' + count + (count === 1 ? t(' billede') : t(' billeder'));
  }
  $('trash-explanation').textContent = purge
    ? t('Alle tags, registreringer, billeder og tegninger i projektet slettes permanent fra denne enhed. Andre kopier bevares.')
    : t('Projektet flyttes til papirkurven på denne enhed. Du kan gendanne det med alle registreringer, billeder og tegninger. Andre kopier bevares.');
  $('purge-check').hidden = !purge;
  $('purge-consent').checked = false;
  $('trash-accept').textContent = purge ? t('Slet permanent') : t('Flyt til papirkurv');
  $('trash-accept').disabled = purge;
  message('trash-status');
  if (!trashDialog.open) trashDialog.showModal();
  trashDialog.scrollTop = 0;
  $('trash-cancel').focus({preventScroll:true});
}

function readyForProjectAction() {
  $('menu').open = false;
  if (trashBusy) return false;
  if (!dirty && !saving && !readingPhotos && !addingTag && !creating && !preparingImport && !reportBusy) return true;
  message('notice', dirty ? t('Gem eller annullér dine ændringer, før du fortsætter.') : t('Vent, til den igangværende handling er færdig.'), true);
  window.scrollTo(0, 0);
  return false;
}

function lockTrash(busy) {
  trashBusy = busy;
  for (const control of trashDialog.querySelectorAll('button, input')) control.disabled = busy;
  if (!busy && trashTarget?.trash) $('trash-accept').disabled = !$('purge-consent').checked;
}

async function openTrash() {
  if (!readyForProjectAction()) return;
  roundRequest++;
  message('notice');
  if (!trashDialog.open) {
    $('trash-title').textContent = 'Papirkurv';
    $('trash-browse').hidden = $('trash-confirm').hidden = true;
    $('close-trash').hidden = false;
    message('trash-status', t('Åbner papirkurven…'));
    trashDialog.showModal();
  }
  lockTrash(true);
  try {
    const lists = await listSurveys();
    setSurveyLists(lists);
    showTrash(lists.trashed);
  } catch (error) {
    $('close-trash').hidden = false;
    message('trash-status', errorText(error, t('Papirkurven kunne ikke åbnes.')), true);
  } finally {
    lockTrash(false);
  }
}

async function commitTrash(item, action) {
  if (!readyForProjectAction()) return;
  if (action === 'trash' && (survey?.id !== item.id || view === 'home')) return;
  if (action === 'purge' && !$('purge-consent').checked) return;
  lockTrash(true);
  try {
    const lists = await updateTrash(item, action);
    setSurveyLists(lists);
    if (action === 'trash') {
      trashDialog.close();
      const name = item.name;
      message('notice', () => '“' + name + t('” er flyttet til papirkurven. Gendan via Menu → Papirkurv.'));
    } else {
      showTrash(lists.trashed);
      const name = item.name;
      const text = () => '“' + name + '”' + (action === 'restore' ? t(' er gendannet under Rundgange.') : ' er slettet permanent.');
      message('trash-status', text());
      message('notice', text);
    }
  } catch (error) {
    message('trash-status', errorText(error, t('Ændringen kunne ikke gemmes. Prøv igen.')), true);
  } finally {
    lockTrash(false);
  }
}

$('trash-project').addEventListener('click', () => {
  if (readyForProjectAction() && survey && view !== 'home') confirmTrash(survey);
});
$('open-trash').addEventListener('click', openTrash);
$('close-trash').addEventListener('click', () => trashDialog.close());
$('trash-cancel').addEventListener('click', () => trashTarget?.trash ? openTrash() : trashDialog.close());
$('purge-consent').addEventListener('change', () => {
  $('trash-accept').disabled = !$('purge-consent').checked;
});
$('trash-accept').addEventListener('click', () => {
  if (trashTarget) commitTrash(trashTarget, trashTarget.trash ? 'purge' : 'trash');
});
trashDialog.addEventListener('cancel', event => { if (trashBusy) event.preventDefault(); });
trashDialog.addEventListener('close', () => {
  if (trashDialog.open) return;
  trashTarget = undefined;
  $('trash-list').replaceChildren();
  $('menu').querySelector('summary').focus({preventScroll:true});
});

function renderRound() {
  $('round-title').textContent = survey.name;
  message('round-version', survey.version ? t('Version ') + survey.version : '');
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
      saved?.floor && t('Etage ') + saved.floor, saved?.column && t('Søjle ') + saved.column,
      saved?.nearby, saved?.location
    ].filter(Boolean).join(' · ');
    const result = row(title, tag.description, () => openTag(tag));
    result.button.dataset.tagKey = tag.key;
    result.button.dataset.kind = tag.kind;
    result.button.classList.toggle('complete', hasLocation(saved));
    if (saved?.photos.length) {
      result.body.append(element('span', 'row-photo-count', saved.photos.length === 1 ? t('1 billede') : saved.photos.length + t(' billeder')));
    }
    if (location) result.body.append(element('span', 'row-location', location));
    if (hasLocation(saved)) result.side.prepend(element('span', 'located', t('Registreret')));
    else if (!missingOnly) result.side.prepend(element('span', 'located pending', 'Mangler'));
    return result.item;
  }));
  $('tag-result-count').textContent = shown.length < filtered.length
    ? shown.length + t(' af ') + tagTotal(filtered.length)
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
  $('import-title').textContent = rename ? t('Omdøb rundgang') : backup ? t('Åbn sikkerhedskopi') : t('Ny rundgang');
  $('confirm-import').textContent = rename ? t('Gem navn') : backup ? t('Opret kopi') : t('Opret rundgang');
  pendingTags = tags;
  $('import-file')?.toggleAttribute('hidden', !fileName && !tags.length);
  $('import-filename').textContent = fileName || (tags.length ? t('Fra InterDok på pc') : '');
  const inputCount = tags.filter(tag => tag.kind === 'input').length;
  const outputCount = tags.length - inputCount;
  $('import-summary').textContent = inputCount + ' ' + (inputCount === 1 ? t('indgang') : t('indgange')) +
    ' · ' + outputCount + ' ' + (outputCount === 1 ? t('udgang') : t('udgange'));
  const proposed = fileName.replace(/\.json$/i, '').replace(/^interdok-sitetrack[-_]?/i, '');
  $('round-name').value = !proposed || /^\d{4}-\d\d-\d\d$/.test(proposed) ? '' : proposed.slice(0, 120);
  if (rename) $('round-name').value = survey.name;
  if (backup) {
    $('round-name').value = backup.name.slice(0, 113) + ' (kopi)';
    const count = backup.records.reduce((sum, record) => sum + record.photos.length, 0);
    $('import-summary').textContent += ' · ' + count + (count === 1 ? t(' billede') : t(' billeder')) + t('. Originalen bevares.');
  }
  message('import-error');
  roundDialog.showModal();
  $('round-name').focus();
}

async function openRound(item) {
  const request = ++roundRequest;
  try {
    const loaded = await loadSurvey(item.id);
    if (request !== roundRequest) return;
    survey = loaded.survey;
    records = new Map(loaded.records.map(record => [record.tagKey, record]));
    resetTagFilters();
    listScroll = 0;
    renderRound();
    showPanel('round');
  } catch (error) {
    if (request !== roundRequest) return;
    if (error.code === 'missing-survey') {
      try {
        const lists = await listSurveys();
        if (request !== roundRequest) return;
        setSurveyLists(lists);
      } catch { /* Keep the original error. */ }
    }
    message('notice', errorText(error, t('Rundgangen kunne ikke åbnes.')), true);
  }
}

function releasePhotoUrls() {
  photoUrls.forEach(url => URL.revokeObjectURL(url));
  photoUrls = [];
}

function canEdit() {
  return mode === 'new' || mode === 'edit';
}

function updateControls() {
  const full = draftPhotos.length >= MAX_PHOTOS_PER_TAG;
  const busy = saving || readingPhotos;
  $('take-photo').disabled = $('pick-photo').disabled = !canEdit() || busy || full;
  $('back-round').disabled = busy;
  $('cancel-edit').disabled = $('edit-tag').disabled = !canEdit() || busy;
  for (const button of $('photos').querySelectorAll('button')) button.disabled = busy;
  $('save').textContent = saving ? t('Gemmer…') : mode === 'edit' ? t('Gem ændringer') : t('Gem registrering');
  form.setAttribute('aria-busy', String(busy));
  updateSaveStatus();
}

function updateSaveStatus() {
  $('save').disabled = !canEdit() || saving || readingPhotos || (mode === 'edit' && !dirty);
  message('save-status', dirty ? t('Ugemte ændringer') : mode === 'edit' ? t('Redigerer registrering') : '');
}

function renderPhotos() {
  releasePhotoUrls();
  const count = draftPhotos.length;
  $('photo-count').textContent = canEdit() ? count + t(' af ') + MAX_PHOTOS_PER_TAG : String(count);
  $('photos-shortcut').hidden = !canEdit() && !count;
  $('photo-help').textContent = canEdit()
    ? t('Vælg Tegn under billedet for at markere en placering. Originalen bevares.')
    : count ? t('Tryk på et billede for at forstørre det.') : t('Ingen billeder.');
  $('photos').replaceChildren(...draftPhotos.map((photo, index) => {
    const number = index + 1;
    const item = element('li');
    const thumb = element('button', 'photo-thumb');
    thumb.type = 'button';
    thumb.setAttribute('aria-label', t('Vis billede ') + number);
    const img = element('img');
    displayPhoto(img, photo, photoUrls, () => message('photo-status', t('Et billede kunne ikke åbnes. Hent en ny fil fra den oprindelige telefon.'), true));
    img.alt = '';
    img.decoding = 'async';
    thumb.append(markedImage(img, photo.marks));
    if (!canEdit()) {
      thumb.addEventListener('click', () => drawing.open(img.src, number, photo.marks));
      item.append(thumb);
      if (photo.caption) item.append(element('p', 'photo-caption', photo.caption));
      return item;
    }
    const draw = element('button', 'button photo-draw', photo.marks?.length ? t('Ret tegning') : 'Tegn');
    draw.type = 'button';
    draw.setAttribute('aria-label', draw.textContent + t(' på billede ') + number);
    function editPhoto() {
      if (!canEdit() || saving || readingPhotos) return;
      drawing.open(img.src, number, photo.marks, marks => {
        if (marks.length) photo.marks = marks;
        else delete photo.marks;
        dirty = true;
        renderPhotos();
        message('photo-status', t('Tegningen gemmes sammen med registreringen.'));
        $('photos').children[index].querySelector('.photo-draw').focus({ preventScroll: true });
      });
    }
    draw.addEventListener('click', editPhoto);
    thumb.addEventListener('click', () => {
      const image = element('img');
      image.src = img.src;
      image.alt = t('Billede ') + number + t(' af placering');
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
    const label = element('label', '', t('Billedtekst'));
    const caption = element('input');
    caption.value = photo.caption;
    caption.maxLength = 250;
    caption.placeholder = t('Fx oversigt');
    caption.setAttribute('aria-label', t('Billedtekst til billede ') + number);
    caption.addEventListener('input', () => { photo.caption = caption.value; });
    label.append(caption);
    const remove = element('button', 'button photo-remove', 'Fjern');
    remove.type = 'button';
    remove.setAttribute('aria-label', t('Fjern billede ') + number);
    remove.addEventListener('click', () => {
      if (!canEdit() || saving || readingPhotos) return;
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

function openTag(tag) {
  listScroll = window.scrollY;
  currentTag = tag;
  showRegistration();
}

function showRegistration(editRequested = false) {
  const record = records.get(currentTag.key);
  mode = registrationMode(record, editRequested);
  dirty = false;
  draftTag = currentTag;
  draftPhotos = (record?.photos ?? []).map(photo => ({ ...photo }));
  const preview = mode === 'view';
  for (const id of ['edit-tag', 'location-inputs', 'photo-actions', 'save-bar']) $(id).hidden = preview;
  for (const id of ['edit-record', 'registration-state', 'location-summary']) $(id).hidden = !preview;
  for (const input of form.querySelectorAll('input, textarea')) input.disabled = preview;
  for (const name of fieldNames) field(name).value = record?.[name] ?? '';
  if (preview) {
    const time = $('registration-time');
    const date = new Date(record.updatedAt);
    time.hidden = !Number.isFinite(date.getTime());
    if (!time.hidden) {
      time.dateTime = record.updatedAt;
      time.textContent = t('Senest gemt ') + savedDate.format(date);
    }
    const summary = $('location-summary');
    summary.replaceChildren();
    for (const name of fieldNames) {
      if (!record[name]) continue;
      const row = element('div', name === 'nearby' || name === 'location' ? 'wide' : '');
      row.append(element('dt', '', field(name).labels[0].textContent), element('dd', '', record[name]));
      summary.append(row);
    }
    if (!summary.childElementCount) {
      const row = element('div', 'wide');
      row.append(element('dt', 'sr-only', t('Placering')), element('dd', '', record.photos.length === 1 ? t('Se billedet.') : t('Se billederne.')));
      summary.append(row);
    }
  }
  renderTagHeading();
  message('form-error');
  message('photo-status');
  renderPhotos();
  showPanel('tag');
}

function renderTagHeading() {
  const tag = draftTag;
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
  currentTag = draftTag = mode = undefined;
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
  $('receive').disabled = $('restore').disabled = $('import').disabled = true;
  $('new-round')?.setAttribute('disabled', '');
  message('notice');
  try {
    if (restore) {
      const backup = await readBackup(file);
      await checkPictures(backup.records);
      openRoundDialog(backup.tags, file.name, backup);
      return;
    }
    if (file.size > MAX_IMPORT_BYTES) throw new SiteTrackError('file-too-large');
    openRoundDialog(parseTagExport(await file.text()), file.name);
  } catch (error) {
    message('notice', errorText(error, importErrors()['false-file']), true);
  } finally {
    preparingImport = false;
    $('receive').disabled = $('restore').disabled = $('import').disabled = false;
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
  if (readingPhotos || saving || !canEdit() || !files.length) return;
  const remaining = MAX_PHOTOS_PER_TAG - draftPhotos.length;
  readingPhotos = true;
  updateControls();
  message('photo-status', t('Behandler billeder…'));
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
  if (failed) message('photo-status', t('Nogle billeder kunne ikke læses. Prøv med JPG eller PNG.'), true);
  else if (files.length > remaining) message('photo-status', () => t('Der er plads til ') + MAX_PHOTOS_PER_TAG + t(' billeder pr. tag.'));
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
    message('notice', t('Gem eller afslut registreringen, før du åbner en kopi.'), true);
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
    message('import-error', errorText(error, t('Rundgangen kunne ikke gemmes.')), true);
  } finally {
    creating = false;
    $('cancel-import').disabled = $('confirm-import').disabled = false;
  }
});
function tagDialog(edit) {
  if (edit && (!canEdit() || saving || readingPhotos)) return;
  editingTag = edit;
  newTagForm.reset();
  $('new-tag-title').textContent = edit ? t('Ret tag') : t('Nyt tag');
  $('confirm-new-tag').textContent = edit ? t('Anvend') : t('Tilføj tag');
  if (edit) {
    for (const name of ['tag', 'description', 'kind']) newTagForm.elements.namedItem(name).value = draftTag[name];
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
  if (view !== (editingTag ? 'tag' : 'round') || addingTag || (editingTag && !canEdit())) return;
  addingTag = true;
  $('cancel-new-tag').disabled = $('confirm-new-tag').disabled = true;
  message('new-tag-error');
  try {
    const draft = Object.fromEntries(new FormData(newTagForm));
    if (editingTag) {
      const next = replaceTag(survey, currentTag.key, draft).tag;
      if (!sameTag(next, draftTag)) {
        draftTag = next;
        dirty = true;
        renderTagHeading();
        updateSaveStatus();
      }
      newTagDialog.close();
      return;
    }
    const result = await addSurveyTag(survey.id, draft);
    survey = result.survey;
    surveys = surveys.map(item => item.id === survey.id ? survey : item);
    renderHome();
    newTagDialog.close();
    resetTagFilters();
    openTag(result.tag);
  } catch (error) {
    const feedback = {
      'duplicate-tag': t('Der findes allerede et tag med dette navn og denne type i rundgangen.'),
      'invalid-tag': t('Indtast et gyldigt tag, og vælg en tagtype.'),
      'too-many-tags': t('Rundgangen kan højst indeholde 15.000 tags.')
    };
    message('new-tag-error', feedback[error.code] ?? errorText(error, t('Tagget kunne ikke gemmes.')), true);
  } finally {
    addingTag = false;
    $('cancel-new-tag').disabled = $('confirm-new-tag').disabled = false;
  }
});
function navigate(target) {
  if (trashBusy || saving || readingPhotos || preparingImport || creating || addingTag || reportBusy || view === target) return;
  if (view === 'tag') {
    if (dirty) {
      nextView = target;
      $('leave-dialog').returnValue = '';
      $('leave-dialog').showModal();
      return;
    }
    if (target === 'saved') return showRegistration();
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
$('edit-record').addEventListener('click', () => {
  if (mode === 'view') showRegistration(true);
});
$('cancel-edit').addEventListener('click', () => navigate(mode === 'edit' ? 'saved' : 'round'));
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
  const dialog = $('drawing-dialog').open ? $('drawing-dialog') : document.querySelector('dialog[open]');
  if (dialog) {
    if (dialog.id === 'drawing-dialog') drawing.requestClose();
    else if (!creating && !addingTag && !trashBusy && !dialog.hasAttribute('aria-busy')) dialog.close('stay');
  } else if (view !== 'home') navigate(mode === 'edit' ? 'saved' : 'round');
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
  $(button).addEventListener('click', () => { if (canEdit()) $(input).click(); });
  $(input).addEventListener('change', event => {
    const files = [...event.target.files];
    event.target.value = '';
    addPhotos(files);
  });
}

form.addEventListener('input', event => {
  if (!canEdit() || dirty || event.target.type === 'file') return;
  dirty = true;
  updateSaveStatus();
});
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!canEdit() || saving || readingPhotos || (mode === 'edit' && !dirty)) return;
  const editing = mode === 'edit';
  const draft = Object.fromEntries(fieldNames.map(name => [name, field(name).value.trim()]));
  const record = { ...draft, tagKey: currentTag.key, photos: draftPhotos };
  if (!hasLocation(record) && !editing && sameTag(currentTag, draftTag)) {
    message('form-error', t('Tilføj en placering eller et billede.'), true);
    field('floor').focus();
    return;
  }
  if (editing && !hasLocation(record) &&
      !window.confirm(t('Fjern hele registreringen? Tagget bliver markeret som “Mangler” i taglisten.'))) return;
  saving = true;
  updateControls();
  for (const input of form.querySelectorAll('input, textarea')) input.readOnly = true;
  message('form-error');
  try {
    const result = await saveRecord(survey.id, record, {
      original: currentTag, tag: draftTag, updatedAt: records.get(currentTag.key)?.updatedAt
    });
    if (currentTag.key !== result.tag.key) {
      records.delete(currentTag.key);
      resetTagFilters();
    }
    survey = result.survey;
    surveys = surveys.map(item => item.id === survey.id ? survey : item);
    currentTag = result.tag;
    records.set(currentTag.key, result.record);
    renderHome();
    if (editing && hasLocation(result.record)) {
      showRegistration();
      message('notice', t('Ændringerne er gemt.'));
    } else {
      returnToList();
      message('notice', hasLocation(result.record) ? t('Placering gemt.') : editing ? t('Placering ryddet.') : t('Tagoplysninger gemt.'));
    }
  } catch (error) {
    const photoStorageBlocked = error?.name === 'UnknownError' && /Blob\/File data/.test(error.message);
    const fallback = photoStorageBlocked
      ? t('Browseren kunne ikke gemme billederne. Brug den installerede app eller en almindelig browserfane.')
      : t('Placeringen kunne ikke gemmes. Dine ændringer er stadig åbne.');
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
  if (!worker) throw new Error(t('Offlinebrug kræver en service worker.'));
  if (worker.controller) return;

  await worker.register('./sw.js');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      worker.removeEventListener('controllerchange', check);
      reject(new Error(t('Offlinebeskyttelsen blev ikke aktiv.')));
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
    if (!navigator.serviceWorker?.controller) message('notice', t('Klargør SiteTrack til offlinebrug…'));
    await waitForOfflineControl();
  } catch {
    message('notice', t('SiteTrack kunne ikke blive klar til offlinebrug. Åbn appen online i Safari eller Chrome, og prøv igen.'), true);
    return;
  }
  try {
    setSurveyLists(await listSurveys());
    $('wifi-home').disabled = $('open-trash').disabled = false;
    message('notice');
    $('receive').disabled = $('restore').disabled = $('import').disabled = $('tag-file').disabled = false;
    $('new-round')?.removeAttribute('disabled');
  } catch (error) {
    message('notice', errorText(error, t('Lokal lagring kunne ikke åbnes i denne browser.')), true);
  }
}

$('app-source').textContent = location.hostname === 'freddybj95.github.io' ? 'GitHub Pages'
  : location.hostname.endsWith('.chatgpt.site') ? 'ChatGPT Sites' : location.hostname;

function updateReady() {
  $('app-update').hidden = false;
  $('check-update').hidden = true;
  $('apply-update').hidden = false;
  message('update-status', t('En opdatering er klar.'));
}

if (navigator.serviceWorker) {
  const worker = navigator.serviceWorker;
  let controller = worker.controller;
  worker.addEventListener('controllerchange', () => {
    const next = worker.controller;
    if (controller && next && next !== controller) updateReady();
    controller = next;
  });
}

// update() checks the worker script. Only offer a reload once the complete
// offline app has been cached and the new worker controls this window.
async function checkForUpdate() {
  const worker = navigator.serviceWorker;
  const previous = worker?.controller;
  if (!previous) throw new Error('No active app');
  const registration = await worker.getRegistration();
  if (registration?.scope !== new URL('./', location.href).href) throw new Error('Wrong scope');
  await registration.update();
  if (previous !== worker.controller) return;
  const next = registration.installing || registration.waiting || registration.active;
  if (!next || next === previous) return;
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(false), 30000);
    function finish(ok) {
      clearTimeout(timeout);
      worker.removeEventListener('controllerchange', check);
      next.removeEventListener('statechange', check);
      if (ok) resolve();
      else reject(new Error('Update unavailable'));
    }
    function check() {
      if (worker.controller === next) finish(true);
      else if (next.state === 'redundant') finish(false);
    }
    worker.addEventListener('controllerchange', check);
    next.addEventListener('statechange', check);
    check();
  });
}

$('check-update').addEventListener('click', async () => {
  if (navigator.onLine === false) {
    message('update-status', t('Gå online for at søge efter opdateringer.'));
    return;
  }
  $('check-update').disabled = true;
  message('update-status', t('Søger efter opdatering…'));
  try {
    await checkForUpdate();
    if ($('app-update').hidden) message('update-status', t('Du har den nyeste version.'));
  } catch {
    if ($('app-update').hidden) message('update-status', t('Kunne ikke opdatere. Prøv igen senere.'), true);
  } finally {
    $('check-update').disabled = false;
  }
});

function reloadApp() {
  if (reportBusy || dirty || readingPhotos || saving || preparingImport || creating || addingTag || document.querySelector('dialog[open]')) {
    const warning = t('Afslut eller gem dine ændringer, før du genindlæser.');
    message('app-update-message', warning, true);
    message('update-status', warning, true);
    return;
  }
  window.location.reload();
}
$('reload-app').addEventListener('click', reloadApp);
$('apply-update').addEventListener('click', reloadApp);

initLanguage(() => {
  // Re-render dynamic labels without navigation or a reload. Edit buffers and
  // photo captions stay in memory, including an unfinished registration.
  const y = window.scrollY;
  if (!$('open-trash').disabled) renderHome();
  if (survey) renderRound();
  if (view === 'report') renderReport();
  if (view === 'tag') {
    if (mode === 'view') showRegistration();
    else {
      renderTagHeading();
      renderPhotos();
    }
  }
  for (const id of ['notice','form-error','photo-status','app-update-message','update-status']) {
    const el = $(id);
    if (el.textContent) el.textContent = dynamicMessages.get(id)?.() ?? translateStatus(el.textContent);
  }
  window.scrollTo(0,y);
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
async function activateProject(item) {
  // Switching to the merged revision must not pop the current navigation entry.
  setSurveyLists(await listSurveys(), true);
  await openRound(item);
  if (survey?.id !== item.id) throw new SiteTrackError('missing-survey');
}

async function receiveProjectCopy(backup, targetId) {
  const lists = await listSurveys();
  const matches = lists.active.filter(item => targetId ? item.id === targetId : projectIdentity(item) === projectIdentity(backup));
  if (matches.length) return () => team.review(backup,matches);
  if (targetId) throw new SiteTrackError('stale-survey');
  const {version} = await describeProject(backup);
  const item = await createSurvey(backup.name,backup.tags,backup,version);
  return async () => {
    try { await activateProject(item); }
    catch { return message('notice',t('Projektet er gemt. Åbn det under Rundgange.'),true); }
    message('notice',t('Projektet er modtaget og gemt som en ny rundgang.'));
    navigator.storage?.persist?.().catch(() => {});
  };
}

const sharing = initSharing(
  () => (view === 'round' || view === 'report') && !reportBusy && !preparingImport ? {survey, records} : null,
  receiveProjectCopy,
  tags => openRoundDialog(tags)
);
const wifi = initWifi({
  getRounds: () => surveys, getCurrent: () => survey, canStart: readyForProjectAction,
  receive: receiveProjectCopy, tagTotal, errorText, sharing
});
const team = initTeam({element, message, errorText, drawing, sharing, wifi, getProject:() => survey, activate:activateProject});
startApp();

function clearPrint() {
  $('print-pages')?.remove();
}

function printPages() {
  return buildReport(survey, records, $('report-rows').children);
}

window.addEventListener('beforeprint', () => {
  if (view !== 'report' || $('print-pages') || !survey?.tags.length) return;
  for (const image of $('report-rows').querySelectorAll('img')) image.loading = 'eager';
  printPages();
});
window.addEventListener('afterprint', clearPrint);

function clearReport() {
  clearPrint();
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
    heading.append(element('span', found ? 'located' : 'located pending', found ? t('Registreret') : t('Mangler placering')));
    item.append(heading);
    if (tag.description) item.append(element('p', 'row-meta', tag.description));
    if (found) {
      const details = element('dl');
      for (const [name, title] of [['floor', t('Etage')], ['column', t('Søjle')], ['nearby', t('Tæt på')], ['location', t('Placering')]]) {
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
          displayPhoto(img, photo, reportUrls, () => message('notice', t('Et billede kunne ikke åbnes. Hent en ny fil fra den oprindelige telefon.'), true));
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
  $('report-count').textContent = (survey.version ? t('Version ') + survey.version + ' · ' : '') + [dateFormat.format(new Date(survey.createdAt)), complete + t(' af ') + tagTotal(survey.tags.length) +
    t(' med placering'), (survey.tags.length - complete) + t(' mangler'), reportUrls.length + (reportUrls.length === 1 ? t(' billede') : t(' billeder'))].join(' · ');
  $('report-rows').append(list);
  $('print-report').disabled = !survey.tags.length;
}

$('print-report').addEventListener('click', async () => {
  if (reportBusy) return;
  reportBusy = true;
  const button = $('print-report');
  button.disabled = true;
  button.textContent = t('Klargør…');
  try {
    const images = [...$('report-rows').querySelectorAll('img')];
    // Print must also include images that have not yet scrolled into view.
    for (let index = 0; index < images.length; index += 6) {
      await Promise.all(images.slice(index, index + 6).map(image => {
        image.loading = 'eager';
        return image.decode();
      }));
    }
    if (view !== 'report') return;
    clearPrint();
    const pages = printPages();
    const copies = [...pages.querySelectorAll('img')];
    for (let index = 0; index < copies.length; index += 6) {
      await Promise.all(copies.slice(index, index + 6).map(image => image.decode()));
    }
    if (pages.isConnected) window.print();
  } catch {
    clearPrint();
    message('notice', t('Rapporten kunne ikke klargøres. Kontrollér, at alle billeder kan åbnes.'), true);
  } finally {
    button.textContent = t('Udskriv / PDF');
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
    message('notice', errorText(error, t('Sikkerhedskopien kunne ikke oprettes.')), true);
  }
});
