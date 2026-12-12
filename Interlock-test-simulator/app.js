import {
  signalRanges, calculateFromField, calculateFromProcess, generateSequence,
  overallStatus, digitalSettingsFor, newDigitalSettings, validateInstrument, validateInterlock,
  validateProfile as validateRuleProfile
} from './core.js';
import { addTranslations, setLocale, getLocale, t, translateDom } from './i18n.js';
import {
  levels, directionFor, kindOf, rulesFor, usesLimitPlan, validatePlan, buildSequence,
  actionExpectationsForPoint, configuredMeasurementsFor
} from './limits.js';
import { functionalChecks, importProject, parseProject } from './project.js';
import {
  addSequence, emptyCatalog, findTag, finishTagTest, linkById, parseCatalog,
  reopenTagTest, reportSettingsFor, saveSequence, sequenceById, setReportSettings, tagTestFor, tagTestProgress
} from './catalog.js';
import { catalogTranslations, mountCatalog, mountTestGroups } from './catalog-ui.js';
import { actionsFromCatalog, renderActionList } from './action-list.js';
import { retainValueChecks } from './value-checks.js';
import { buildProjectReport } from './project-report.js';
import { bindProjectReportSettings } from './project-report-settings.js';
import { lastTechnician, latestInstrumentSettings, nextUntestedPoint } from './sequence-workflow.js';

const STORAGE_KEY = 'interlock-test-simulator-v1';
const CATALOG_KEY = 'interlock-test-catalog-v1';
const LOCALE_KEY = 'interlock-test-locale';
const THEME_KEY = 'interlock-test-theme';
const RELEASE = new URL(import.meta.url).searchParams.get('v');
const defaultInstrument = {tag:'PT-101',description:'Tryktransmitter',location:'Proceslinje 1',signalType:'4-20mA',processMin:0,processMax:10,unit:'bar',comment:''};
const defaultInterlock = {tag:'PSHH-101',level:'HH',direction:'rising',tripValue:9,resetValue:8.5,delaySeconds:2,resetMode:'manual',includeReset:true,expectedActions:'Højt tryk — HH alarm\nStop P-101, luk XV-101, blokér genstart',testDelta:1};

function initialState(){
  const base={instrument:{...defaultInstrument},interlock:{...defaultInterlock},points:[],safetyConfirmed:false,locale:'da',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
  base.points=generateSequence(base.instrument,base.interlock,1); base.instrumentSnapshot={...base.instrument}; base.interlockSnapshot={...base.interlock}; return base;
}
function load(){
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === null ? initialState() : parseProject(saved);
  } catch {
    return initialState();
  }
}
let standalone = load();
let state = standalone;
let activeSequenceId = null;
let activeSequenceTimestamp = null;
let activeTagReportId = null;
let activeProjectReport = false;
let saveFailed = false;
let openTestPointId = null;
let profileSubmitted = false;
const profileEdited = new Set();
const profileBlurred = new Set();
let catalog = emptyCatalog();
let catalogStorage = null;
let catalogUi;
let testGroupsUi;
let projectReportSettingsUi;
let toastTimer;
let deferredInstall;
let importAttempt = 0;
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const numericValue = input => Number.isFinite(input.valueAsNumber) ? input.valueAsNumber : null;
const numberLocale = () => ({ da: 'da-DK', no: 'nb-NO', en: 'en-GB' })[getLocale()];
const fmt=(value,digits=2,maxDigits=digits)=>Number.isFinite(value)
  ? value.toLocaleString(numberLocale(), {minimumFractionDigits:digits,maximumFractionDigits:maxDigits})
  : '—';
const formatDate=value=>value?new Intl.DateTimeFormat(numberLocale(),{dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'—';
const translateExpected=text=>t(text).replace('trip forventet',t('trip forventet')).replace('aktiv — handlinger udført',t('aktiv — handlinger udført')).replace('fortsat aktiv',t('fortsat aktiv'));
const actionLines=text=>String(text??'').split('\n').map(t);
const reportAction=text=>actionLines(text).map(esc).join('<br>');
const translate = (key, replacements = {}) =>
  t(key).replace(/\{(\w+)\}/g, (match, name) => String(replacements[name] ?? match));

function readCatalog() {
  const stored = localStorage.getItem(CATALOG_KEY);
  if (stored !== catalogStorage) {
    catalog = stored === null ? emptyCatalog() : parseCatalog(stored);
    catalogStorage = stored;
  }
  return catalog;
}

function writeCatalog(next) {
  const serialized = JSON.stringify(next);
  localStorage.setItem(CATALOG_KEY, serialized);
  catalog = next;
  catalogStorage = serialized;
}

function updateCatalog(transform) {
  const current = readCatalog();
  const next = transform(current);
  if (next !== current) writeCatalog(next);
  $('saveState').textContent = t('Gemt lokalt');
  return next;
}

function linkedContext() {
  const sequence = sequenceById(catalog, activeSequenceId);
  if (!sequence) return null;
  const link = linkById(catalog, sequence.linkId);
  return { sequence, input: findTag(catalog, link.inputId), output: findTag(catalog, link.outputId) };
}

function actionOutputTag(project, context) {
  const outputTag = context?.output?.tag ?? project.association?.outputTag;
  return typeof outputTag === 'string' ? outputTag.trim() : '';
}

function expectedActionLabel(outputTag) {
  return outputTag ? translate('Forventet handling for {tag}', { tag: outputTag }) : t('Forventet handling');
}

function renderContext(view) {
  const context = linkedContext();
  const closed = context ? tagTestFor(catalog, context.input.id).closed : false;
  const catalogReport = activeProjectReport || Boolean(activeTagReportId);
  const inSequence = view !== 'catalog' && view !== 'actions' && !catalogReport;
  $('sequenceContext').classList.toggle('hidden', !inSequence);
  document.querySelector('.main-nav').setAttribute('aria-label', t('Hovednavigation'));
  document.querySelector('.sequence-steps').setAttribute('aria-label', t('Sekvenstrin'));
  $('appVersion').textContent = RELEASE ? translate('Version {version}', { version: RELEASE }) : '';
  $('sequenceContextTitle').textContent = context?.sequence.name ?? t('Enkeltstående test');
  $('sequenceContextTags').textContent = context ? `${context.input.tag} → ${context.output.tag}` : '';
  $('sequenceContextTags').hidden = !context;
  $('sequenceClosed').classList.toggle('hidden', !closed);
  document.querySelectorAll('.instrument-workspace, .sequence-workspace')
    .forEach(workspace => { workspace.inert = closed; });
  $('tag').readOnly = Boolean(context);
  $('standaloneImport').classList.toggle('hidden', activeSequenceId !== null || catalogReport);
  renderActiveTagWorkflow();
}

function activateProject(project, view) {
  ++importAttempt;
  state = project;
  saveFailed = false;
  openTestPointId = null;
  profileSubmitted = false;
  profileEdited.clear();
  profileBlurred.clear();
  $('safetyConfirm').classList.remove('safety-attention');
  state.locale = getLocale();
  $('customForm').reset();
  $('customForm').closest('details').open = false;
  populateForms();
  renderAll();
  showView(view);
  $(view).querySelector('h1[tabindex]')?.focus({preventScroll:true});
}

function openSequence(id, view = 'sequence') {
  const current = readCatalog();
  const sequence = sequenceById(current, id);
  if (!sequence) throw new Error('Missing sequence');
  const {closed, reports} = tagTestFor(current, linkById(current, sequence.linkId).inputId);
  if (closed) return openTagReport(reports.at(-1).id);
  activeSequenceId = id;
  activeSequenceTimestamp = sequence.project.updatedAt;
  activateProject(structuredClone(sequence.project), view === 'sequence' && !sequence.project.points.length ? 'instruments' : view);
}

function openStandalone(view = 'instruments') {
  activeSequenceId = null;
  activeSequenceTimestamp = null;
  activateProject(standalone, view);
}

function createLinkedSequence({ linkId, name }) {
  const id = crypto.randomUUID();
  updateCatalog(current => {
    const link = linkById(current, linkId);
    if (!link) throw new Error('Missing link');
    const input = findTag(current, link.inputId);
    const instrument = {
      ...defaultInstrument, tag: input.tag, description: input.description, location: '', unit: '',
      processMin: null, processMax: null, ...latestInstrumentSettings(current, link.inputId)
    };
    const interlock = {
      ...defaultInterlock, tag: '', tripValue: null, resetValue: null, delaySeconds: 0,
      expectedActions: ''
    };
    if (signalRanges[instrument.signalType].digital) interlock.digitalSettings = newDigitalSettings(instrument);
    const timestamp = new Date().toISOString();
    return addSequence(current, { id, linkId, name, project: {
      instrument, interlock, points: [], instrumentSnapshot: { ...instrument }, interlockSnapshot: { ...interlock },
      safetyConfirmed: false, locale: getLocale(), createdAt: timestamp, updatedAt: timestamp
    } });
  });
  openSequence(id, 'instruments');
  return id;
}

function persistProject(project) {
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(project.updatedAt) + 1 || 0)).toISOString();
  const next = { ...project, updatedAt };
  if (activeSequenceId !== null) {
    updateCatalog(current => {
      const stored = sequenceById(current, activeSequenceId);
      if (!stored || stored.project.updatedAt !== activeSequenceTimestamp) {
        throw new Error('Sequence changed', { cause: 'catalog-conflict' });
      }
      return saveSequence(current, activeSequenceId, next);
    });
    activeSequenceTimestamp = updatedAt;
  } else {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }
  project.updatedAt = updatedAt;
}

function save() {
  try {
    persistProject(state);
    saveFailed = false;
    $('saveState').textContent = t('Gemt lokalt');
    renderActiveTagWorkflow();
  } catch (error) {
    saveFailed = true;
    $('saveState').textContent = t('Kunne ikke gemme lokalt');
    showToast(error.cause === 'catalog-conflict'
      ? 'Sekvensen er ændret. Åbn den igen fra testplanen.'
      : error.code === 'tag-test-closed' ? 'Genåbn tagtesten for at redigere den.' : 'Kunne ikke gemme lokalt');
  }
}
function showToast(message) {
  const toast = $('toast');
  const header = document.querySelector('.app-header');
  toast.style.setProperty('--toast-top', `${Math.max(header.getBoundingClientRect().bottom, 0) + 8}px`);
  toast.textContent = t(message);
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function confirmAction({ message, buttonLabel, title = buttonLabel }) {
  const dialog = $('confirmDialog');
  if (dialog.open) return Promise.resolve(false);
  $('confirmTitle').textContent = t(title);
  $('confirmMessage').textContent = t(message);
  $('confirmAccept').textContent = t(buttonLabel);
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true });
  });
}

function showView(id, {reportId = null, projectReport = false} = {}) {
  activeTagReportId = id === 'report' ? reportId : null;
  activeProjectReport = id === 'report' && projectReport;
  if (!activeProjectReport) projectReportSettingsUi?.render();
  document.body.classList.toggle('catalog-active', id === 'catalog');
  document.body.classList.toggle('print-actions', id === 'actions');
  document.querySelectorAll('.view').forEach(view => view.classList.toggle('active', view.id === id));
  document.querySelectorAll('button[data-view]').forEach(button => {
    const selected = button.dataset.view === id;
    const step = button.classList.contains('sequence-step');
    const inTestPlan = button.dataset.view === 'catalog' && id !== 'actions';
    button.classList.toggle('active', selected || inTestPlan);
    if (selected) button.setAttribute('aria-current', step ? 'step' : 'page');
    else button.removeAttribute('aria-current');
  });
  renderContext(id);
  if (id === 'catalog') refreshCatalog();
  if (id === 'report') renderReport();
  else document.title = 'Interlock Test Simulator';
  if (id === 'actions') refreshActionList();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function findTagReport(id, current = catalog) {
  for (const test of current.tagTests ?? []) {
    const report = test.reports.find(entry => entry.id === id);
    if (report) return report;
  }
  return null;
}

function openTagReport(id) {
  try {
    if (!findTagReport(id, readCatalog())) return showToast('Tagrapporten findes ikke i den gemte testplan.');
    showView('report', {reportId:id});
    $('reportTitle').focus({preventScroll:true});
  } catch {
    showToast('Kunne ikke læse den gemte testplan');
  }
}

function renderActiveTagWorkflow() {
  const context = linkedContext();
  $('activeTagWorkflow').classList.toggle('hidden', !context);
  if (!context) return;
  const {closed, reports} = tagTestFor(catalog, context.input.id);
  const progress = tagTestProgress(catalog, context.input.id);
  const latest = reports.at(-1);
  $('activeTagProgress').textContent = translate('{done} af {total} testpunkter på tværs af {sequences} sekvenser', progress);
  $('activeTagToggle').textContent = t(closed ? 'Genåbn test' : 'Gem og afslut tagtest');
  $('activeTagToggle').disabled = !closed && progress.total === 0;
  $('activeTagReport').classList.toggle('hidden', !latest);
  $('activeTagReport').dataset.id = latest?.id ?? '';
}

async function toggleTagTest(tagId) {
  try {
    const reviewed = readCatalog();
    const tag = findTag(reviewed, tagId);
    if (tag?.kind !== 'input') return;
    if (tagTestFor(reviewed, tagId).closed) {
      updateCatalog(current => reopenTagTest(current, tagId));
      const view = document.querySelector('.view.active').id;
      const context = linkedContext();
      if (context?.input.id === tagId) {
        activeSequenceTimestamp = context.sequence.project.updatedAt;
        state = structuredClone(context.sequence.project);
        state.locale = getLocale();
        saveFailed = false;
        populateForms();
        renderAll();
      }
      renderContext(view);
      showToast('Tagtesten er genåbnet.');
      return 'reopened';
    }
    if (saveFailed && linkedContext()?.input.id === tagId) return showToast('Kunne ikke gemme lokalt');
    const {total, done, drafts} = tagTestProgress(reviewed, tagId);
    if (!total) return showToast('Opret mindst ét testpunkt før afslutning.');
    if ((total > done || drafts) && !await confirmAction({
      message: translate(
        '{tag} har {remaining} utestede testpunkter og {drafts} sekvenser uden testpunkter. Vil du gemme rapporten og afslutte tagtesten?',
        {tag:tag.tag, remaining:total-done, drafts}
      ),
      buttonLabel: 'Gem og afslut tagtest'
    })) return;
    const id = crypto.randomUUID();
    updateCatalog(current => {
      if (current !== reviewed) throw new Error('Catalog changed', {cause:'catalog-conflict'});
      return finishTagTest(current, {tagId, id, finishedAt:new Date().toISOString()});
    });
    openTagReport(id);
    showToast('Tagtesten er afsluttet.');
  } catch (error) {
    showToast(error.cause === 'catalog-conflict'
      ? 'Sekvensen er ændret. Åbn den igen fra testplanen.' : 'Kunne ikke gemme ændringen.');
  }
}

const instrumentFields=['tag','description','location','signalType','processMin','processMax','unit'];
const interlockFields=['interlockTag','level','direction','tripValue','resetValue','delaySeconds','resetMode','expectedActions','testDelta','measurementValue'];
const numericFields=new Set(['processMin','processMax','tripValue','resetValue','delaySeconds','testDelta','measurementValue']);
const digitalProfileFields = {
  digitalTripState: 'tripState',
  digitalCheckOpposite: 'checkOpposite',
  digitalIncludeDelay: 'includeDelay',
  digitalDelaySeconds: 'delaySeconds',
  digitalIncludeReset: 'includeReset',
  digitalResetMode: 'resetMode'
};

function updateResetSettings(checkbox) {
  for (const label of checkbox.closest('.form-grid').querySelectorAll('[data-reset-setting]')) {
    label.hidden = !checkbox.checked;
    label.querySelector('input, select').disabled = !checkbox.checked;
  }
}

function updateDigitalTestFields(settings) {
  for (const [id, enabled] of [['digitalDelayField', settings.includeDelay], ['digitalResetField', settings.includeReset]]) {
    $(id).hidden = !enabled;
    $(id).querySelector('input, select').disabled = !enabled;
  }
}

function renderProfileSignalSettings() {
  const digital = isDigital();
  const measurement = !digital && kindOf(state.interlock) === 'measurement';
  const hasExtraLimits = Boolean(state.interlock.extraLimits?.length);
  const rtd = Boolean(signalRanges[state.instrument.signalType]?.r0);
  $('unit').readOnly = rtd;
  $('rtdHint').classList.toggle('hidden', !rtd);
  $('interlockForm').classList.toggle('digital-profile', digital);
  $('interlockDefinitionTitle').textContent = t(digital ? 'Digital forrigling' : measurement ? 'Testdefinition' : 'Interlockdefinition');
  $('measurementValueLabel').textContent = measurementValueLabel(state.instrument);
  document.querySelectorAll('[data-analog-profile], [data-primary-limit]').forEach(element => {
    const hideForDigital = digital && element.hasAttribute('data-analog-profile');
    const hideForMeasurement = measurement &&
      (element.hasAttribute('data-primary-limit') || (element.hasAttribute('data-limit-offset') && !hasExtraLimits));
    element.classList.toggle('hidden', hideForDigital || hideForMeasurement);
  });
  document.querySelectorAll('[data-measurement-profile]').forEach(element => element.classList.toggle('hidden', !measurement));
  document.querySelectorAll('[data-digital-profile]').forEach(element => element.classList.toggle('hidden', !digital));
  document.querySelectorAll('[data-status-profile]').forEach(element => {
    element.classList.toggle('hidden', state.instrument.signalType !== 'digital');
  });
  if (!digital) return;
  const settings = digitalSettingsFor(state.instrument, state.interlock);
  $('digitalTripState').innerHTML = digitalOptions(state.instrument, settings.tripState);
  for (const [id, key] of Object.entries(digitalProfileFields)) {
    const input = $(id);
    if (input.type === 'checkbox') input.checked = settings[key];
    else input.value = settings[key] ?? '';
  }
  updateDigitalTestFields(settings);
  ['digitalStateZero', 'digitalStateOne'].forEach((id, index) => {
    $(id).value = state.instrument.digitalStateLabels?.[index] ?? '';
  });
}

function bindDigitalProfile() {
  for (const [id, key] of Object.entries(digitalProfileFields)) {
    const input = $(id);
    input.addEventListener('input', () => {
      if (!isDigital()) return;
      const settings = digitalSettingsFor(state.instrument, state.interlock);
      let value = input.value;
      if (input.type === 'checkbox') value = input.checked;
      if (input.type === 'number') value = numericValue(input);
      if (key === 'tripState') value = Number(input.value);
      state.interlock.digitalSettings = { ...settings, [key]: value };
      updateDigitalTestFields(state.interlock.digitalSettings);
      validateProfile();
      save();
    });
  }
  ['digitalStateZero', 'digitalStateOne'].forEach((id, index) => {
    $(id).addEventListener('input', () => {
      const labels = [...(state.instrument.digitalStateLabels ?? ['', ''])];
      labels[index] = $(id).value;
      state.instrument.digitalStateLabels = labels;
      const { tripState } = digitalSettingsFor(state.instrument, state.interlock);
      $('digitalTripState').innerHTML = digitalOptions(state.instrument, tripState);
      save();
    });
  });
}

function populateForms(){
  $('expectedActionsLabel').textContent = expectedActionLabel(actionOutputTag(state, linkedContext()));
  renderExtraLimits();
  instrumentFields.forEach(id=>{const key=id;$(id).value=state.instrument[key]??''});$('instrumentComment').value=state.instrument.comment||'';
  interlockFields.forEach(id=>{const key=id==='interlockTag'?'tag':id;$(id).value=state.interlock[key]??''});$('safetyCheck').checked=!!state.safetyConfirmed;
  $('includeReset').checked = state.interlock.includeReset !== false;
  updateResetSettings($('includeReset'));
  renderProfileSignalSettings();
}

function profileFieldKey(input) {
  if (!input) return '';
  const measurement = input.closest('[data-measurement-id]');
  if (measurement) return `measurement-${measurement.dataset.measurementId}`;
  const rule = input.closest('[data-rule]');
  const level = rule && state.interlock.extraLimits?.[Number(rule.dataset.rule)]?.level;
  return level && input.dataset.key ? `${level}-${input.dataset.key}` : input.id;
}

function invalidProfileInput(error) {
  const { instrument, interlock: lock } = state;
  const { processMin, processMax } = instrument;
  if (!instrument.tag.trim()) return $('tag');
  if (!Object.hasOwn(signalRanges, instrument.signalType)) return $('signalType');
  if (validateInstrument(instrument)) {
    return $(!Number.isFinite(processMin) || (signalRanges[instrument.signalType].r0 && processMin < -200)
      ? 'processMin' : 'processMax');
  }
  if (isDigital()) return $(/forsinkelse/i.test(error) ? 'digitalDelaySeconds' : 'digitalTripState');

  const outside = value => !Number.isFinite(value) || value < processMin || value > processMax;
  if (error === 'Indtast en måleværdi' || error === 'Målepunktet skal ligge inden for måleområdet') {
    const invalid = configuredMeasurementsFor(instrument, lock).find(point => outside(point.processValue));
    if (invalid?.id === 'primary') return $('measurementValue');
    return [...$('extraMeasurements').querySelectorAll('[data-measurement-id]')]
      .find(row => row.dataset.measurementId === invalid?.id)?.querySelector('input');
  }

  const rules = rulesFor(instrument, lock);
  const rule = rules.find(rule => validateInterlock(instrument, rule) === error) ??
    rules.find(rule => validateRuleProfile(instrument, rule, lock.testDelta) === error) ?? rules[0];
  if (!rule) return $('kind');
  if (/afstand|Testpunkterne/.test(error)) return $('testDelta');
  if (error === 'Vælg hvert alarmniveau én gang') return $('level');
  let field = 'tripValue';
  if (/forsinkelsen/i.test(error)) field = 'delaySeconds';
  else if (error === 'Kontrollér niveau, funktion og retning' || /tripretning/.test(error)) field = 'direction';
  else if (/^Resetgrænsen/.test(error) || (error.startsWith('Trip- og resetgrænsen') && !outside(rule.tripValue))) field = 'resetValue';
  const index = lock.extraLimits?.indexOf(rule) ?? -1;
  const row = index < 0 ? null : $('extraLimits').querySelector(`[data-rule="${index}"]`);
  return row ? row.querySelector(`[data-key="${field}"]`) ?? row.querySelector('[data-key="kind"]') : $(field);
}

function validateProfile({ focus = false } = {}) {
  const error = state.instrument.tag.trim()
    ? validatePlan(state.instrument, state.interlock, state.interlock.testDelta)
    : 'Udfyld instrument- og interlockdata først';
  const input = error ? invalidProfileInput(error) : null;
  const visible = Boolean(error && (profileSubmitted || profileBlurred.has(profileFieldKey(input))));
  const status = $('profileStatus');
  status.textContent = t(visible ? 'Kontrollér profil' : error || !state.points.length ? 'Kladde' : 'Profil klar');
  status.closest('.status-chip').classList.toggle('profile-draft', !visible && Boolean(error || !state.points.length));
  $('profileFeedback').textContent = t(visible ? error : 'Ændringer her regenererer først testpunkterne, når du trykker på knappen.');
  $('profileFeedback').classList.toggle('profile-error', visible);
  const marked = $('instruments').querySelector('[aria-describedby="profileFeedback"]');
  if (marked && (!visible || marked !== input)) {
    marked.removeAttribute('aria-invalid');
    marked.removeAttribute('aria-describedby');
  }
  if (visible && input) {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'profileFeedback');
    if (focus) input.focus();
  }
  return error;
}

function configureRtd(previousType) {
  const i = state.instrument, lock = state.interlock;
  const entering = signalRanges[i.signalType]?.r0;
  const wasRtd = signalRanges[previousType]?.r0;
  if (entering && !wasRtd) {
    // Adapt only the untouched pressure example. Real project tags, limits and actions stay user-owned.
    const isStarter = Object.entries(defaultInstrument).every(([key, val]) =>
      key === 'signalType' || i[key] === val || (typeof val === 'string' && i[key] === t(val))
    ) && Object.entries(defaultInterlock).every(([key, val]) =>
      key === 'includeReset' || lock[key] === val || (key === 'expectedActions' && lock[key] === actionLines(val).join('\n'))
    );
    if (isStarter && !lock.extraLimits?.length && kindOf(lock)==='trip') {
      Object.assign(i, {tag:'TT-101', description:t('Temperaturmåling'), processMax:150});
      Object.assign(lock, {tag:'TSHH-101', tripValue:100, resetValue:90, expectedActions:t('Høj temperatur — HH alarm')});
      lock.extraLimits = [{level:'H', kind:'alarm', tag:'TAH-101', direction:'rising', tripValue:80, resetValue:75,
        delaySeconds:0, resetMode:'automatic', includeReset:true, expectedActions:''}];
    } else {
      i.previousProcessUnit = i.unit;
    }
    i.unit = '°C';
  } else if (!entering && wasRtd && typeof i.previousProcessUnit === 'string') {
    i.unit = i.previousProcessUnit;
    delete i.previousProcessUnit;
  }
  populateForms();
}

function bindSetting(id, target, key = id) {
  const input = $(id);
  input.addEventListener('input', () => {
    if (id === 'tag' && activeSequenceId !== null) return;
    const value = input.type === 'checkbox' ? input.checked : numericFields.has(id) ? numericValue(input) : input.value;
    if (state[target][key] === value) return;
    const wasDigital = isDigital();
    const previousType = state.instrument.signalType;
    if (id === 'signalType' && wasDigital) {
      state.interlock.digitalSettings ??= digitalSettingsFor(state.instrument, state.interlock);
    }
    state[target][key] = value;
    if (id === 'signalType') {
      if (isDigital()) {
        state.interlock.digitalSettings ??= newDigitalSettings(state.instrument);
      }
      configureRtd(previousType);
    }
    if (id === 'includeReset') updateResetSettings(input);
    if (['kind','level','unit'].includes(id)) renderExtraLimits();
    if (id === 'kind' || id === 'unit') renderProfileSignalSettings();
    validateProfile();
    save();
  });
}

function bindForms() {
  bindSetting('kind','interlock');
  bindSetting('includeReset','interlock');
  bindLimits();
  bindDigitalProfile();
  instrumentFields.forEach(id => bindSetting(id, 'instrument'));
  bindSetting('instrumentComment', 'instrument', 'comment');
  interlockFields.forEach(id => bindSetting(id, 'interlock', id === 'interlockTag' ? 'tag' : id));
  $('instruments').addEventListener('input', event => {
    if (event.target.matches('input, select, textarea')) profileEdited.add(profileFieldKey(event.target));
  });
  $('instruments').addEventListener('focusout', event => {
    const key = profileFieldKey(event.target);
    if (!key || !profileEdited.has(key)) return;
    profileBlurred.add(key);
    validateProfile();
  });
  $('generateBtn').addEventListener('click', async () => {
    if ($('generateBtn').closest('[inert]')) return;
    profileSubmitted = true;
    if (validateProfile({ focus: true })) return;
    const project = state;
    const { updatedAt, instrumentSnapshot, interlockSnapshot, safetyConfirmed, points: previousPoints } = project;
    const hasResults = state.points.some(p => !p.valueCheck &&
      (p.status !== 'not-tested' || p.expectedEdited || p.observedResult || p.comment || p.testedBy ||
      ['observedProcess','observedSignal','observedDelay','observedDigitalState'].some(key=>Number.isFinite(p[key])) || p.id.startsWith('custom-')));
    const generated = buildSequence(state.instrument, state.interlock, state.interlock.testDelta);
    const { points, excluded } = retainValueChecks(state.points, generated, state.instrumentSnapshot, state.instrument);
    const confirmation = excluded
      ? 'Erstat testsekvensen? Ændrede, fjernede eller inkompatible målepunkter og deres registreringer overføres ikke.'
      : 'Erstat den gemte testsekvens og dens registreringer?';
    if ((excluded || hasResults) && !await confirmAction({ message: confirmation, buttonLabel: 'Erstat testsekvens' })) return;
    if (state !== project || state.updatedAt !== updatedAt || !$('instruments').classList.contains('active') ||
        $('generateBtn').closest('[inert]')) return;
    state.points = points;
    state.instrumentSnapshot = { ...state.instrument };
    state.interlockSnapshot = structuredClone(state.interlock);
    state.safetyConfirmed = false;
    save();
    if (saveFailed) {
      Object.assign(state, { points: previousPoints, instrumentSnapshot, interlockSnapshot, safetyConfirmed });
      return;
    }
    openTestPointId = null;
    $('safetyConfirm').classList.remove('safety-attention');
    validateProfile();
    renderSequence();
    showView('sequence');
    showToast('Testsekvens genereret');
  });
}

const isDigital = () => Boolean(signalRanges[state.instrument.signalType]?.digital);
const contactLabel = value => t(value === 1 ? 'Lukket' : 'Åben');

function digitalStateLabel(instrument, value) {
  if (value !== 0 && value !== 1) return '—';
  if (instrument.signalType !== 'digital') return contactLabel(value);
  const name = instrument.digitalStateLabels?.[value]?.trim();
  return name ? `${value} · ${name}` : String(value);
}

function roleTitle(rule) {
  return rule.level + ' ' + t(kindOf(rule) === 'alarm' ? 'Alarm' : 'Trip');
}
function phaseText(phase, rule) {
  return t({normal:'Inaktiv',pending:'Afventer forsinkelse',tripped:kindOf(rule)==='alarm'?'Alarm aktiv':'TRIP',
    'ready-to-reset':'Afventer manuel reset'}[phase] ?? '—');
}
function options(values, selected) {
  return values.map(([value,label]) => `<option value="${esc(value)}" ${value===selected?'selected':''}>${esc(t(label))}</option>`).join('');
}
function measurementValueLabel(instrument) {
  return t('Måleværdi') + (instrument.unit ? ` (${instrument.unit})` : '');
}

function renderExtraLimits() {
  const {instrument,interlock} = state;
  const actionLabel = expectedActionLabel(actionOutputTag(state, linkedContext()));
  const kind = kindOf(interlock);
  $('kind').value = kind;
  $('setpointLabel').textContent = t(kind === 'alarm' ? 'Alarmgrænse' : 'Tripgrænse');
  const extras = interlock.extraLimits ?? [];
  $('extraSection').classList.toggle('hidden', Boolean(signalRanges[instrument.signalType]?.digital));
  const available = ['H','HH','L','LL'].filter(level =>
    (kind === 'measurement' || level !== interlock.level) && !extras.some(rule => rule.level === level));
  $('newLevel').innerHTML = options(available.map(l => [l,l]), available[0]);
  $('addLevel').disabled = $('newLevel').disabled = !available.length;
  $('extraLimits').innerHTML = extras.map((r,index) => {
    const field = (name,label,type='text',unit='') => `<label${name === 'resetValue' ? ' data-reset-setting' : ''}>${esc(t(label))}${unit?' ('+esc(unit)+')':''}<input data-key="${name}" type="${type}" ${type==='number'?'step="any"':''} value="${esc(r[name])}"></label>`;
    return `<div data-rule="${index}"><div class="limit-heading"><h3>${esc(roleTitle(r))}</h3><button type="button" class="button button-ghost" data-remove>${esc(t('Fjern grænse'))}</button></div><div class="form-grid">
      <label>${t('Interlock-ID')} <span class="optional">${t('valgfrit')}</span><input data-key="tag" value="${esc(r.tag)}"></label><label>${t('Funktion')}<select data-key="kind">${options([['alarm','Alarm'],['trip','Trip']],r.kind)}</select></label>
      ${field('tripValue','Aktiveringsgrænse','number',instrument.unit)}${field('delaySeconds','Forsinkelse (sek.)','number')}
      <label class="wide reset-option"><input data-key="includeReset" type="checkbox" ${r.includeReset !== false ? 'checked' : ''}>${t('Medtag reset i testen')}</label>
      ${field('resetValue','Resetgrænse','number',instrument.unit)}<label data-reset-setting>${t('Resettype')}<select data-key="resetMode">${options([['automatic','Automatisk'],['manual','Manuel']],r.resetMode)}</select></label>
      <label class="wide"><span data-no-translate>${esc(actionLabel)}</span><textarea data-key="expectedActions" rows="2">${esc(r.expectedActions)}</textarea></label></div></div>`;
  }).join('');
  $('extraLimits').querySelectorAll('[data-key="includeReset"]').forEach(updateResetSettings);
  $('extraMeasurements').innerHTML = (interlock.measurementPoints ?? []).map(point =>
    `<div data-measurement-id="${esc(point.id)}">
      <div class="limit-heading"><h3>${esc(t('Målepunkt'))}</h3>
        <button type="button" class="button button-ghost" data-remove-measurement>${esc(t('Fjern målepunkt'))}</button>
      </div>
      <div class="form-grid">
        <label><span data-no-translate>${esc(measurementValueLabel(instrument))}</span><input type="number" step="any" data-measurement-value value="${esc(point.processValue)}"></label>
      </div>
    </div>`
  ).join('');
}
function limitsEdited(redraw=false) {
  if (redraw) {
    renderExtraLimits();
    renderProfileSignalSettings();
  }
  validateProfile();
  save();
}
function bindLimits() {
  $('addLevel').addEventListener('click',()=>{
    const level=$('newLevel').value;
    if(!levels.includes(level)) return;
    (state.interlock.extraLimits ??= []).push({level,kind:level.length===1?'alarm':'trip',direction:directionFor(level),
      tag:'',tripValue:null,resetValue:null,delaySeconds:0,resetMode:level.length===1?'automatic':'manual',includeReset:true,expectedActions:''});
    limitsEdited(true);
    $('extraLimits').lastElementChild.querySelector('[data-key="tripValue"]').focus();
  });
  $('extraLimits').addEventListener('click',event=>{
    if(!event.target.closest('[data-remove]'))return;
    state.interlock.extraLimits.splice(Number(event.target.closest('[data-rule]').dataset.rule),1);
    limitsEdited(true);
  });
  $('extraLimits').addEventListener('input',event=>{
    const field=event.target,key=field.dataset.key;
    if(!key)return;
    const rule=state.interlock.extraLimits[Number(field.closest('[data-rule]').dataset.rule)];
    if (key === 'includeReset') {
      rule.includeReset = field.checked;
      updateResetSettings(field);
      limitsEdited();
      return;
    }
    rule[key]=field.type==='number'?numericValue(field):field.value;
    if(key==='kind')field.closest('[data-rule]').querySelector('h3').textContent=roleTitle(rule);
    limitsEdited();
  });
  $('addMeasurement').addEventListener('click', () => {
    (state.interlock.measurementPoints ??= []).push({ id: crypto.randomUUID(), processValue: null });
    limitsEdited(true);
    $('extraMeasurements').lastElementChild.querySelector('[data-measurement-value]').focus();
  });
  $('extraMeasurements').addEventListener('click', event => {
    if (!event.target.closest('[data-remove-measurement]')) return;
    const id = event.target.closest('[data-measurement-id]').dataset.measurementId;
    state.interlock.measurementPoints = state.interlock.measurementPoints.filter(point => point.id !== id);
    limitsEdited(true);
    $('addMeasurement').focus();
  });
  $('extraMeasurements').addEventListener('input', event => {
    const field = event.target;
    if (!field.matches('[data-measurement-value]')) return;
    const id = field.closest('[data-measurement-id]').dataset.measurementId;
    const point = state.interlock.measurementPoints.find(point => point.id === id);
    point.processValue = numericValue(field);
    limitsEdited();
  });
}
function pointTitle(p) {
  if (p.valueCheck) {
    const title = t('Målepunkt');
    return ['Value check', 'Målepunkt'].includes(p.label) ? title : title + ' · ' + p.label;
  }
  return (p.focusLevel ? p.focusLevel+' · ' : '') + t(p.label);
}
function pointExpectation(point, instrument, lock) {
  if (point.valueCheck) return { text: '—', hasAction: false };
  const actions = actionExpectationsForPoint(point, instrument, lock);
  const hasAction = actions.length > 0;
  if (point.expectedEdited) return { text: point.expectedResult, hasAction };
  const status = point.levelStates && !point.expectedResult
    ? rulesFor(instrument, lock).filter(rule => Object.hasOwn(point.levelStates, rule.level))
      .map(rule => roleTitle(rule) + ' · ' + phaseText(point.levelStates[rule.level], rule))
    : [point.digitalStep ? t(point.expectedResult) : translateExpected(point.expectedResult)];
  const lines = actions.flatMap(({level, text}) =>
    actionLines(text).filter(Boolean).map(line => level ? level + ' · ' + line : line));
  return { text: [...lines, ...status].filter(Boolean).join('\n'), hasAction };
}

function expectationOutput(outputTag) {
  return outputTag ? `<strong class="expectation-output" data-no-translate>${esc(outputTag)}</strong> · ` : '';
}
function measuredFields(p,i) {
  const range=signalRanges[i.signalType];
  const fields = range.digital ? [] : [['observedProcess','Målt procesværdi',i.unit], ['observedSignal','Målt signal',range.unit]];
  const legacyTiming = !p.digitalStep && p.id.startsWith('tp-');
  if (!p.valueCheck && (!range.digital || p.digitalStep === 'delay' || legacyTiming || Number.isFinite(p.observedDelay))) {
    fields.push(['observedDelay','Målt forsinkelse','s']);
  }
  return fields;
}
function digitalOptions(instrument, selected) {
  return [0, 1].map(state =>
    `<option value="${state}"${selected === state ? ' selected' : ''}>${esc(digitalStateLabel(instrument, state))}</option>`
  ).join('');
}
function observationInputs(p,i) {
  const digital = signalRanges[i.signalType].digital;
  const stateInput = digital
    ? `<label>${esc(t('Observeret signaltilstand'))}<select data-observed-digital>
        <option value="">${esc(t('Ikke registreret'))}</option>${digitalOptions(i, p.observedDigitalState)}</select></label>`
    : '';
  return stateInput + measuredFields(p,i).map(([key,label,unit])=>`<label>${esc(t(label))} (${esc(unit)})<input type="number" step="any" ${key==='observedDelay'?'min="0"':''} data-measure="${key}" value="${esc(p[key])}"></label>`).join('');
}
function reportObserved(p,i) {
  const observedState = signalRanges[i.signalType].digital && [0, 1].includes(p.observedDigitalState)
    ? t('Observeret signaltilstand') + ': ' + digitalStateLabel(i, p.observedDigitalState) : '';
  return [p.observedResult, observedState, ...measuredFields(p,i).filter(([key])=>Number.isFinite(p[key])).map(([key,label,unit])=>t(label)+' '+fmt(p[key],0,8)+' '+unit),
    p.comment].filter(Boolean).map(esc).join('<br>') || '—';
}
function resetCoverageLabel(rule) {
  return t(rule.includeReset === false ? 'Ikke medtaget' : 'Medtaget');
}

function reportLimits(i,lock,outputTag) {
  const format = value => {
    const calc=calculateFromProcess(value,i);
    return fmt(value,2,8)+' '+esc(i.unit)+' · '+fmt(calc.signal,2,6)+' '+esc(signalRanges[i.signalType].unit);
  };
  const sections = rulesFor(i,lock).map(r => {
    const withReset = r.includeReset !== false;
    const resetLimit = withReset ? ` · ${t('Resetgrænse')} ${format(r.resetValue)}` : '';
    const resetMode = withReset ? ` · ${t(r.resetMode === 'manual' ? 'Manuel reset' : 'Automatisk reset')}` : '';
    return `<section class="limit-report"><h4>${esc(roleTitle(r))}${r.tag.trim()?' · '+esc(r.tag.trim()):''}</h4><p>${t('Aktiveringsgrænse')} ${format(r.tripValue)}${resetLimit}</p>
    <p>${t(r.direction==='rising'?'Stigende':'Faldende')} · ${fmt(r.delaySeconds??0,0,6)} s${resetMode} · ${t('Reset i testen')}: ${resetCoverageLabel(r)}</p>
    ${r.expectedActions ? reportExpectedAction(r.expectedActions, outputTag) : ''}</section>`;
  });
  return '<div class="report-section"><h3>'+t('Alarm- og tripgrænser')+'</h3>'+sections.join('')+'</div>';
}

function holdText(point) {
  return point.holdSeconds
    ? '<br><small>' + t('Hold signalet i {seconds} sek.').replace('{seconds}', fmt(point.holdSeconds, 0, 10)) + '</small>'
    : '';
}

function ohms(value) {
  return fmt(value, 2, 6);
}

function preparationText(point, instrument, lock) {
  if (!point.prepareInactiveLevels && !point.prepareResetLevels) return '';
  const value = fmt(point.prepareProcessValue, 2, 10) + ' ' + instrument.unit;
  if (point.prepareInactiveLevels) {
    const instruction = t('Start en ny deltest ved {value}. Bekræft, at {levels} er inaktive før start.')
      .replace('{value}', () => value)
      .replace('{levels}', point.prepareInactiveLevels.join(', '));
    return '<br><small>' + esc(instruction) + '</small>';
  }
  const manual = rulesFor(instrument, lock).filter(rule =>
    rule.resetMode === 'manual' && point.prepareResetLevels.includes(rule.level)
  ).map(rule => rule.level);
  const instruction = t('Klargøring før punktet: Før signalet tilbage til {value}, og kontrollér reset af {levels}.')
    .replace('{value}', () => value)
    .replace('{levels}', point.prepareResetLevels.join(', '));
  const manualStep = manual.length ? ' ' + t('Manuel reset: {levels}.').replace('{levels}', manual.join(', ')) : '';
  return '<br><small>' + esc(instruction + manualStep) + '</small>';
}

function pointInput(point, instrument, lock) {
  const range = signalRanges[instrument.signalType];
  if (point.checkType) return esc(t(functionalChecks[point.checkType]));
  const details = holdText(point) + preparationText(point, instrument, lock);
  if (range.r0) return fmt(point.processValue, 2, 10) + ' °C<br><small>' + ohms(point.signalValue) + ' Ω</small>' + details;
  if (range.digital) {
    const binary = [0, 1].includes(point.signalValue);
    const signal = binary ? digitalStateLabel(instrument, point.signalValue)
      : t('Tidligere signalværdi') + ': ' + fmt(point.signalValue, 0, 10);
    const legacyProcess = point.legacyDigitalPoint
      ? '<br><small>' + esc(t('Tidligere procesværdi') + ': ' + fmt(point.processValue, 0, 10) +
        (instrument.unit ? ' ' + instrument.unit : '')) + '</small>' : '';
    return esc(signal) + legacyProcess + details;
  }
  return `${fmt(point.processValue, 2, 10)} ${esc(instrument.unit)}<br><small>${fmt(point.signalValue, 2, 10)} ${esc(t(range.unit))}</small>` + details;
}

const currentPointInstrument = () => state.points.length ? state.instrumentSnapshot : state.instrument;

function insertSequencePoint(point, position) {
  const { points, instrumentSnapshot, interlockSnapshot } = state;
  const updated = [...points];
  updated.splice(position, 0, point);
  if (!points.length) {
    state.instrumentSnapshot = structuredClone(state.instrument);
    state.interlockSnapshot = structuredClone(state.interlock);
  }
  state.points = updated.map((entry, index) => ({ ...entry, order: index + 1 }));
  save();
  if (!saveFailed) return true;
  Object.assign(state, { points, instrumentSnapshot, interlockSnapshot });
  return false;
}

function updateCustomInputs(){
  const type = $('customType').value;
  const functional = Boolean(type);
  const digital = Boolean(signalRanges[currentPointInstrument().signalType]?.digital);
  for (const [id, visible] of [['customValue', !functional && !digital], ['customDigitalValue', !functional && digital]]) {
    const input = $(id);
    input.disabled = !visible;
    input.required = visible;
    input.closest('label').classList.toggle('hidden', !visible);
  }
  $('customLabel').required = !functional;
  $('customLabel').placeholder = functional ? t(functionalChecks[type]) : '';
}

function renderSequence(){
  const completed=state.points.filter(p=>p.status!=='not-tested').length;$('progressText').textContent=`${completed} / ${state.points.length}`;$('safetyCheck').checked=!!state.safetyConfirmed;
  const instrument = currentPointInstrument();
  const lock = state.interlockSnapshot || state.interlock;
  const sensor = signalRanges[instrument.signalType];
  $('confirmSignal').classList.toggle('hidden', Boolean(sensor.r0 || sensor.digital));
  $('confirmRtd').classList.toggle('hidden', !sensor.r0);
  $('confirmDigital').classList.toggle('hidden', !sensor.digital);
  $('sequenceSensor').classList.toggle('hidden', !sensor.r0 && !sensor.digital);
  $('sequenceSensor').textContent = sensor.r0 ? sensor.label + ' · IEC 60751 · °C / Ω' : sensor.digital ? t(sensor.label) : '';
  const typeSelect = $('customType'), after = $('customAfter');
  const selectedType = typeSelect.value, selectedPlace = after.value;
  typeSelect.innerHTML = [['', sensor.digital ? 'Signaltilstand' : 'Procesværdi'], ...Object.entries(functionalChecks)].map(([key,label]) =>
    '<option value="'+esc(key)+'">'+esc(t(label))+'</option>').join('');
  typeSelect.value = [...typeSelect.options].some(option => option.value === selectedType) ? selectedType : '';
  after.innerHTML = '<option value="">'+esc(t('Sidst i sekvensen'))+'</option><option value=":start">'+esc(t('Før første punkt'))+'</option>'+
    state.points.map((p,n)=>'<option value="'+esc(p.id)+'">'+esc(t('Efter punkt'))+' '+(n+1)+' · '+esc(pointTitle(p))+'</option>').join('');
  if (selectedPlace === ':start' || state.points.some(p=>p.id === selectedPlace)) after.value = selectedPlace;
  updateCustomInputs();
  $('customValueLabel').textContent = t('Procesværdi') + (instrument.unit ? ' (' + instrument.unit + ')' : '');
  const customValue = $('customValue');
  customValue.min = instrument.processMin ?? '';
  customValue.max = instrument.processMax ?? '';
  const customDigital = $('customDigitalValue');
  const previousState = customDigital.value;
  customDigital.innerHTML = sensor.digital ? digitalOptions(instrument, previousState === '' ? 0 : Number(previousState)) : '';
  const outputTag = actionOutputTag(state, linkedContext());
  const technician = lastTechnician(state.points);
  const list = $('testList');
  list.classList.toggle('awaiting-safety', !state.safetyConfirmed);
  list.innerHTML = state.points.map((p, index) => {
    const { text, hasAction } = pointExpectation(p, instrument, lock);
    const action = hasAction ? expectationOutput(outputTag) : '';
    const expectedLabel = hasAction ? expectedActionLabel(outputTag) : t('Forventet resultat');
    const status = p.status === 'passed' ? 'Bestået' : p.status === 'failed' ? 'Fejlet' : 'Ikke testet';
    const open = Boolean(state.safetyConfirmed && p.id === openTestPointId);
    const suggestedTechnician = p.testedBy || (p.status === 'not-tested' ? technician : '');
    return `<article class="test-item ${esc(p.status)}${open ? ' open' : ''}" data-id="${esc(p.id)}">
      <div class="test-summary" tabindex="0" role="button" aria-expanded="${open}"${state.safetyConfirmed ? '' : ' aria-describedby="safetyLockDescription"'}>
        <span class="test-index">${index + 1}</span>
        <strong class="test-title">${esc(pointTitle(p))}</strong>
        <span class="test-expected">${action}<span class="expectation-text" data-no-translate>${esc(text || '—')}</span></span>
        <div class="test-value">${pointInput(p, instrument, lock)}</div>
        <span class="test-status">${esc(t(status))}</span>
        <span class="test-disclosure" aria-hidden="true"></span>
      </div>
      <div class="test-body">
        <div class="test-body-grid">
          ${p.valueCheck ? '' : `<label><span data-no-translate>${esc(expectedLabel)}</span><textarea data-field="expectedResult">${esc(text)}</textarea></label>`}
          <label>${t('Observeret resultat')}<textarea data-field="observedResult" placeholder="${t(p.valueCheck ? 'Notér eventuelle afvigelser' : 'Beskriv alarm, ventil, motor eller udgang…')}">${esc(p.observedResult)}</textarea></label>
          ${observationInputs(p, instrument)}
          <label>${t('Tekniker')}<input data-field="testedBy" autocomplete="off" value="${esc(suggestedTechnician)}" placeholder="${esc(t('Navn eller initialer'))}"></label>
          <label>${t('Kommentar')}<input data-field="comment" value="${esc(p.comment)}" placeholder="${t('Valgfri bemærkning')}"></label>
        </div>
        <div class="test-controls">
          <small>${t('Testtid:')} ${formatDate(p.testedAt)}</small>
          <div class="result-buttons">
            <button type="button" class="button pass-btn ${p.status === 'passed' ? 'selected' : ''}" data-status="passed" aria-pressed="${p.status === 'passed'}">${t('Bestået')}</button>
            <button type="button" class="button fail-btn ${p.status === 'failed' ? 'selected' : ''}" data-status="failed" aria-pressed="${p.status === 'failed'}">${t('Fejlet')}</button>
          </div>
        </div>
      </div>
    </article>`;
  }).join('') || `<p class="test-empty">${esc(t('Ingen testpunkter endnu.'))}</p>`;
  translateDom($('testList'));
}

function focusSafetyCheck() {
  $('safetyConfirm').classList.add('safety-attention');
  $('safetyCheck').focus({ preventScroll: true });
  $('safetyConfirm').scrollIntoView({ block: 'nearest' });
}

function bindSequence(){
  $('customType').addEventListener('change',updateCustomInputs);
  $('customForm').addEventListener('submit',event=>{
    event.preventDefault();
    if ($('customForm').closest('[inert]')) return;
    const instrument = currentPointInstrument();
    const checkType = $('customType').value;
    const label = $('customLabel').value.trim() || functionalChecks[checkType];
    const expected = $('customExpected').value.trim();
    const digital = Boolean(signalRanges[instrument.signalType]?.digital);
    const input = digital ? $('customDigitalValue') : $('customValue');
    const inputValue = checkType ? null : digital ? Number(input.value) : numericValue(input);
    if (!label || !expected || (!checkType && (inputValue === null || !input.checkValidity())))
      return showToast('Udfyld de obligatoriske felter');
    const after = $('customAfter').value;
    const position = after === ':start' ? 0 : after ? state.points.findIndex(p=>p.id===after)+1 : state.points.length;
    const id = 'custom-' + crypto.randomUUID();
    const calc = checkType ? null : calculateFromField(digital ? 'signal' : 'process', inputValue, instrument);
    if (!checkType && !Number.isFinite(calc.signal)) return showToast('Kontrollér måleområdet');
    const point = { id, label, processValue:calc?.process??null, signalValue:calc?.signal??null,...(checkType ? {checkType} : {}),
      expectedResult:expected,observedResult:'',status:'not-tested',comment:'',testedBy:'',testedAt:'' };
    if (!insertSequencePoint(point, position)) return;
    $('customForm').reset();
    $('customPointEditor').open = false;
    renderSequence();
    showToast('Testpunkt tilføjet');
  });
  $('safetyCheck').addEventListener('change', () => {
    const checkbox = $('safetyCheck');
    if (checkbox.closest('[inert]')) return;
    const previous = state.safetyConfirmed;
    state.safetyConfirmed = checkbox.checked;
    save();
    if (saveFailed) {
      state.safetyConfirmed = previous;
      checkbox.checked = previous;
      return;
    }
    if (!state.safetyConfirmed) openTestPointId = null;
    $('safetyConfirm').classList.remove('safety-attention');
    renderSequence();
    if (state.safetyConfirmed) showToast('Teststart bekræftet');
  });
  $('testList').addEventListener('keydown', event => {
    if (event.target.matches('.test-summary') && ['Enter',' '].includes(event.key)) {
      event.preventDefault();
      event.target.click();
    }
  });
  $('testList').addEventListener('click', event => {
    const item = event.target.closest('.test-item');
    const statusBtn = event.target.closest('[data-status]');
    const summary = event.target.closest('.test-summary');
    if (!item || (!statusBtn && !summary) || item.closest('[inert]')) return;
    if (!state.safetyConfirmed) return focusSafetyCheck();
    const point = state.points.find(point => point.id === item.dataset.id);
    if (!point) return;
    if (statusBtn) {
      event.preventDefault();
      const { status, testedAt, testedBy } = point;
      point.status = statusBtn.dataset.status;
      point.testedAt = new Date().toISOString();
      point.testedBy = item.querySelector('[data-field="testedBy"]').value.trim();
      save();
      if (saveFailed) {
        Object.assign(point, { status, testedAt, testedBy });
        return;
      }
      const next = point.status === 'passed' ? nextUntestedPoint(state.points, point.id) : point;
      openTestPointId = next?.id ?? null;
      renderSequence();
      const row = [...$('testList').children].find(row => row.dataset.id === (next?.id ?? point.id));
      const target = row?.querySelector(point.status === 'failed' ? '.fail-btn' : '.test-summary');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
      return;
    }
    openTestPointId = item.classList.contains('open') ? null : point.id;
    for (const row of $('testList').querySelectorAll('.test-item.open')) {
      row.classList.remove('open');
      row.querySelector('.test-summary').setAttribute('aria-expanded', 'false');
    }
    if (openTestPointId) {
      item.classList.add('open');
      summary.setAttribute('aria-expanded', 'true');
    }
  });
  $('testList').addEventListener('input', event => {
    const input = event.target;
    if (!state.safetyConfirmed || input.closest('[inert]')) return;
    const measure = input.dataset.measure;
    const field = measure || input.dataset.field;
    if (!field) return;
    const item = input.closest('.test-item');
    const point = state.points.find(point => point.id === item.dataset.id);
    if (!point) return;
    if (field === 'expectedResult') {
      point.expectedEdited = true;
      item.querySelector('.expectation-text').textContent = input.value || '—';
    }
    point[field] = measure ? (input.validity.valid ? numericValue(input) : null) : input.value;
    save();
  });
  $('testList').addEventListener('change', event => {
    const input = event.target.closest('[data-observed-digital]');
    if (!input || !state.safetyConfirmed || input.closest('[inert]')) return;
    const point = state.points.find(item => item.id === input.closest('.test-item').dataset.id);
    if (!point) return;
    point.observedDigitalState = input.value === '' ? null : Number(input.value);
    save();
  });
}

function statusLabel(status){return t(status==='passed'?'BESTÅET':status==='failed'?'FEJLET':'IKKE AFSLUTTET')}
function reportExpectedAction(text, outputTag) {
  return `<p><b data-no-translate>${esc(expectedActionLabel(outputTag))}</b><br>${reportAction(text)}</p>`;
}

function reportDigitalSettings(instrument, lock, outputTag) {
  const settings = digitalSettingsFor(instrument, lock);
  const coverage = includeReset => resetCoverageLabel({ includeReset });
  const delay = Number.isFinite(settings.delaySeconds) ? fmt(settings.delaySeconds, 0, 10) + ' s' : '—';
  const values = [
    ['Tripsignal', digitalStateLabel(instrument, settings.tripState)],
    ['Modsat signal i testen', coverage(settings.checkOpposite)],
    ['Forsinkelse i testen', settings.includeDelay ? delay : coverage(false)],
    ['Reset i testen', coverage(settings.includeReset)]
  ];
  if (settings.includeReset) {
    values.push(['Resettype', t(settings.resetMode === 'manual' ? 'Manuel' : 'Automatisk')]);
  }
  const metadata = values.map(([label, value]) =>
    `<div><span>${esc(t(label))}</span><b data-no-translate>${esc(value)}</b></div>`
  ).join('');
  return `<div class="report-section"><h3>${esc(t('Digital test'))}</h3><div class="report-meta">${metadata}</div>
    ${reportExpectedAction(lock.expectedActions, outputTag)}</div>`;
}
function sequenceReport(project, context, resultsId) {
  const i = project.instrumentSnapshot || project.instrument;
  const lock = project.interlockSnapshot || project.interlock;
  const {points} = project;
  const outputTag = actionOutputTag(project, context);
  const status = overallStatus(points);
  const completed = points.filter(point => point.status !== 'not-tested').length;
  const valueChecksOnly = points.length > 0 && points.every(point => point.valueCheck === true);
  const multi=usesLimitPlan(i,lock);
  const digital = Boolean(signalRanges[i.signalType]?.digital);
  const primaryLockTag = !digital && kindOf(lock) === 'measurement' ? '' : lock.tag.trim();
  const rtd = Boolean(signalRanges[i.signalType]?.r0);
  const withReset = lock.includeReset !== false;
  const limits = withReset ? ['Trip', 'Reset'] : ['Trip'];
  const limitSummary = limits.map(label => {
    const value = lock[label === 'Trip' ? 'tripValue' : 'resetValue'];
    const process = `${fmt(value, 2, 10)} ${esc(i.unit)}`;
    const resistance = rtd ? `<br>${ohms(calculateFromProcess(value, i).signal)} Ω` : '';
    return `<div><span>${label}</span><b>${process}${resistance}</b></div>`;
  }).join('');
  const resetMode = withReset
    ? `<div><span>Resettype</span><b>${t(lock.resetMode === 'manual' ? 'Manuel' : 'Automatisk')}</b></div>` : '';
  const rangeSummary = digital ? '' : `<div><span>Måleområde</span><b>${fmt(i.processMin, 2, 10)}–${fmt(i.processMax, 2, 10)} ${esc(i.unit)}</b></div>`;
  const inputHeaders = rtd ? '<th scope="col">Temperatur (°C)</th><th scope="col">Modstand (Ω)</th>'
    : `<th scope="col">${esc(t(digital ? 'Signaltilstand' : 'Input'))}</th>`;
  const inputCells = point => point.checkType
    ? '<td'+(rtd?' colspan="2"':'')+'>'+pointInput(point,i,lock)+'</td>'
    : rtd ? `<td>${fmt(point.processValue, 2, 10)}${holdText(point)}${preparationText(point,i,lock)}</td><td>${ohms(point.signalValue)}</td>`
    : `<td>${pointInput(point,i,lock)}</td>`;
  const reportTitle = context?.name ?? [i.tag, primaryLockTag].filter(Boolean).join(' · ');
  const metadata = outputTag ? [['Udgangstag', outputTag]] : [];
  if (context && !context.projectWide) metadata.unshift(['Indgangstag', context.input.tag]);
  if (context && primaryLockTag) metadata.push(['Interlock-ID', primaryLockTag]);
  const tags = metadata.map(([label, value]) =>
    '<div><span>' + esc(t(label)) + '</span><b data-no-translate>' + esc(value) + '</b></div>').join('');
  const titleLevel = context?.archived || context?.projectWide ? 'h3' : 'h2';
  const interlockSection = valueChecksOnly || !rulesFor(i, lock).length ? ''
    : digital ? reportDigitalSettings(i, lock, outputTag) : multi ? reportLimits(i,lock,outputTag) : `
    <div class="report-section"><h3>Interlockdefinition</h3><div class="report-meta">
    <div><span>Niveau / retning</span><b>${esc(lock.level)} · ${t(lock.direction==='rising'?'Stigende':'Faldende')}</b></div>
    ${limitSummary}${resetMode}<div><span>Reset i testen</span><b>${resetCoverageLabel(lock)}</b></div>
    <div><span>Forsinkelse (sek.)</span><b>${fmt(lock.delaySeconds, 0, 10)}</b></div></div>
    ${reportExpectedAction(lock.expectedActions, outputTag)}</div>`;
  return `<div class="sequence-report-intro">
  <div class="report-top"><div>${titleLevel === 'h3' ? '' : '<p class="eyebrow">Interlock testprotokol</p>'}<${titleLevel} data-no-translate>${esc(reportTitle)}</${titleLevel}><p>${esc(t(i.description))}${i.location?' — '+esc(t(i.location)):''}</p></div><span class="overall ${status}">${statusLabel(status)}</span></div>
  <div class="report-meta">${tags}<div><span>Signal</span><b>${esc(signalRanges[i.signalType]?.label||i.signalType)}${rtd ? ' · IEC 60751' : ''}</b></div>${rangeSummary}<div><span>Gennemført</span><b>${completed} ${t('af')} ${points.length}</b></div></div>
  </div>
  ${interlockSection}
  <div class="report-section">
    <h3 id="${resultsId}">Testresultater</h3>
    <div class="report-table-scroll" role="region" aria-labelledby="${resultsId}" tabindex="0">
      <table class="report-table${rtd ? ' report-table-rtd' : ''}">
        <thead><tr><th scope="col">Punkt</th>${inputHeaders}<th scope="col">Forventet</th><th scope="col">Observeret</th><th scope="col">Tekniker / tid</th><th scope="col">Status</th></tr></thead>
        <tbody>${points.map(p => {
          const { text, hasAction } = pointExpectation(p, i, lock);
          const action = hasAction ? expectationOutput(outputTag) : '';
          return `<tr class="${esc(p.status)}">
          <th scope="row">${esc(pointTitle(p))}</th>${inputCells(p)}<td>${action}${esc(text || '—').replaceAll('\n', '<br>')}</td>
          <td>${reportObserved(p, i)}</td><td>${esc(p.testedBy) || '—'}<br>${formatDate(p.testedAt)}</td>
          <td class="report-row-status">${p.status === 'not-tested' ? t('Ikke testet') : statusLabel(p.status)}</td>
        </tr>`;
        }).join('')}</tbody>
      </table>
    </div>
  </div>`;
}

function archivedReport(report) {
  const points = report.sequences.flatMap(sequence => sequence.project.points);
  const drafts = report.sequences.filter(sequence => !sequence.project.points.length).length;
  const outcome = overallStatus(points);
  const status = drafts && outcome === 'passed' ? 'not-tested' : outcome;
  const remaining = points.filter(point => point.status === 'not-tested').length;
  return `<header class="report-top">
    <div><p class="eyebrow">Tagrapport</p><h2 data-no-translate>${esc(report.input.tag)}</h2>
    <p>${esc(translate('Version {version}', report))} · ${esc(translate('Gemt {date}', {date:formatDate(report.finishedAt)}))}</p></div>
    <span class="overall ${status}">${status === 'not-tested' ? esc(t('Test ikke fuldt gennemført')) : statusLabel(status)}</span>
  </header>
  <div class="report-meta">
    <div><span>Gennemført</span><b>${points.length - remaining} ${t('af')} ${points.length}</b></div>
    <div><span>Utestede punkter</span><b>${remaining}</b></div>
    ${drafts ? `<div><span>Sekvenser uden testpunkter</span><b>${drafts}</b></div>` : ''}
  </div>
  ${report.sequences.map(({name, output, project}, index) => `<section class="archived-sequence">
    ${sequenceReport(project, {name, input:report.input, output, archived:true}, 'tagReportResults-' + index)}
  </section>`).join('')}`;
}

function projectReportContent({ status, counts, tags, untestedOutputs }, settings, date) {
  const summary = [
    ['Afsluttede indgangstags', `${counts.closedTags} ${t('af')} ${counts.tags}`],
    ['Testsekvenser', counts.sequences],
    ['Beståede punkter', counts.passed],
    ['Fejlede punkter', counts.failed],
    ['Utestede punkter', counts.untested]
  ].map(([label, value]) => `<div><span>${esc(t(label))}</span><b>${esc(value)}</b></div>`).join('');

  const tagSections = tags.map(({ input, group, order, closed, archivedReport: saved, sequences, missing }) => `
    <section class="project-report-tag">
      <header class="project-tag-heading">
        <div><h2 data-no-translate>${esc(input.tag)}</h2>
          ${input.description ? `<p data-no-translate>${esc(input.description)}</p>` : ''}</div>
        <div class="project-tag-state">
          ${group ? `<span data-no-translate>${esc(group.name)}</span>` : ''}
          <strong>${esc(t(closed ? 'Tagtest afsluttet' : 'Tagtest åben'))}</strong>
          ${saved ? `<span>${esc(translate('Gemt {date}', { date: formatDate(saved.finishedAt) }))}</span>` : ''}
        </div>
      </header>
      ${missing ? `<p class="project-report-gap">${esc(t('Ingen testsekvenser for dette tag.'))}</p>` : ''}
      ${sequences.map((sequence, index) => sequence.project.points.length ? `
        <section class="archived-sequence project-report-sequence">
        ${sequenceReport(sequence.project, { ...sequence, projectWide: true }, `project-results-${order}-${index}`)}
        </section>` : `<section class="project-report-draft">
          <h3 data-no-translate>${esc(sequence.name)}</h3>
          <p><span data-no-translate>${esc(sequence.output.tag)}</span> · ${esc(t('Ingen testpunkter endnu.'))}</p>
        </section>`).join('')}
    </section>`).join('');

  const logo = settings.logo ? `<img class="project-report-logo" src="${esc(settings.logo)}" alt="${esc(t('Firmalogo'))}">` : '';
  const signature = settings.signatureMode === 'upload' && settings.signatureImage
    ? `<img src="${esc(settings.signatureImage)}" alt="${esc(t('Underskrift'))}">`
    : '<div class="project-signature-line" aria-hidden="true"></div>';
  const outcome = status === 'passed' && counts.closedTags < counts.tags ? 'not-tested' : status;
  return `<div class="project-report-document">
    <header class="report-top project-report-heading">
      <div class="project-report-brand">${logo}<div>
        <h2 data-no-translate>${esc(settings.title || t('Samlet forriglingstest'))}</h2>
        <p>${esc(translate('Rapportdato {date}', { date }))}</p>
      </div></div>
      <span class="overall ${outcome}">${statusLabel(outcome)}</span>
    </header>
    <div class="report-meta project-report-totals">${summary}</div>
    ${tagSections}
    ${untestedOutputs.length ? `<section class="project-report-tag project-report-unlinked">
      <h2>${esc(t('Udgange uden testsekvens'))}</h2>
      <ul>${untestedOutputs.map(output => `<li data-no-translate><strong>${esc(output.tag)}</strong>${
        output.description ? ` · ${esc(output.description)}` : ''}</li>`).join('')}</ul></section>` : ''}
    <footer class="project-report-signature">
      <h2>${esc(t('Underskrift'))}</h2>
      ${signature}
    </footer>
  </div>`;
}

function renderReport({ syncSettings = true } = {}) {
  const report = $('reportContent');
  const saved = Boolean(activeTagReportId);
  const snapshot = saved ? findTagReport(activeTagReportId) : null;
  $('reportTitle').textContent = t(activeProjectReport ? 'Projektrapport' : saved ? 'Tagrapport' : 'Testrapport');
  $('reportBackBtn').textContent = t(activeProjectReport ? 'Til testplan' : 'Til tag i testplanen');
  $('reportBackBtn').classList.toggle('hidden', !saved && !activeProjectReport);
  $('reportContextNote').classList.toggle('hidden', saved || activeProjectReport);
  $('exportBtn').classList.toggle('hidden', saved || activeProjectReport);
  $('projectReportSettings').classList.toggle('hidden', !activeProjectReport);
  $('printBtn').disabled = saved && !snapshot;
  if (activeProjectReport) {
    const current = readCatalog();
    const settings = reportSettingsFor(current);
    const data = buildProjectReport(current);
    const date = new Intl.DateTimeFormat(numberLocale(), { dateStyle: 'short' }).format(new Date());
    document.title = settings.title || t('Samlet forriglingstest');
    if (syncSettings) projectReportSettingsUi.render();
    $('printBtn').disabled = data.counts.tags === 0 && data.untestedOutputs.length === 0;
    report.innerHTML = $('printBtn').disabled
      ? `<p>${esc(t('Testplanen indeholder ingen tags endnu.'))}</p>`
      : projectReportContent(data, settings, date);
  } else if (saved) {
    document.title = 'Interlock Test Simulator';
    report.innerHTML = snapshot ? archivedReport(snapshot) : `<p>${esc(t('Tagrapporten findes ikke i den gemte testplan.'))}</p>`;
  } else {
    document.title = 'Interlock Test Simulator';
    const context = linkedContext();
    report.innerHTML = sequenceReport(state, context && {...context, name:context.sequence.name}, 'reportResultsTitle');
  }
  translateDom(report);
}

function downloadJson(value, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function refreshCatalog() {
  try {
    readCatalog();
  } catch {
    showToast('Kunne ikke læse den gemte testplan');
  }
  catalogUi?.render();
  if ($('testGroupsDialog').open) testGroupsUi?.render();
}

function bindCatalog() {
  catalogUi = mountCatalog({
    root: $('catalogRoot'),
    getCatalog: () => catalog,
    updateCatalog,
    createSequence: createLinkedSequence,
    openSequence,
    openTagReport,
    toggleTagTest,
    openGroups: () => testGroupsUi.open(),
    importCatalog: () => $('importCatalogInput').click(),
    formatDate,
    translate
  });
  testGroupsUi = mountTestGroups({
    dialog: $('testGroupsDialog'),
    getCatalog: () => catalog,
    updateCatalog,
    onChange: () => catalogUi.render(),
    showGroup: id => catalogUi.setGroup(id),
    translate
  });
  $('activeTagToggle').addEventListener('click', () => toggleTagTest(linkedContext()?.input.id));
  $('activeTagReport').addEventListener('click', event => openTagReport(event.currentTarget.dataset.id));
  $('reportBackBtn').addEventListener('click', () => {
    const projectReport = activeProjectReport;
    const snapshot = findTagReport(activeTagReportId);
    showView('catalog');
    if (snapshot) catalogUi.showTag(snapshot.input.id);
    if (projectReport) $('projectReportBtn').focus({ preventScroll: true });
  });
  $('projectReportBtn').addEventListener('click', () => {
    showView('report', { projectReport: true });
    $('reportTitle').focus({ preventScroll: true });
  });
  $('backToCatalog').addEventListener('click', () => {
    showView('catalog');
    const selected = $('catalogRoot').querySelector('[data-catalog-action="pick-sequence"][aria-pressed="true"]');
    if (selected?.getClientRects().length) selected.focus({preventScroll:true});
    else $('catalogTitle').focus({preventScroll:true});
  });
  $('standaloneBtn').addEventListener('click', () => {
    $('catalogMenu').open = false;
    openStandalone();
  });
  $('exportCatalogBtn').addEventListener('click', () => {
    $('catalogMenu').open = false;
    $('catalogMenu').querySelector('summary').focus();
    try {
      const current = readCatalog();
      const exportedAt = new Date().toISOString();
      downloadJson({ ...current, exportedAt }, 'interlock-testplan-' + exportedAt.slice(0, 10) + '.json');
      showToast('Testplan eksporteret');
    } catch {
      showToast('Kunne ikke læse den gemte testplan');
    }
  });
  $('importCatalogInput').addEventListener('change', async event => {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    if ($('catalogMenu').open) {
      $('catalogMenu').open = false;
      $('catalogMenu').querySelector('summary').focus();
    }
    const attempt = ++importAttempt;
    let imported;
    try {
      imported = parseCatalog(await file.text());
    } catch {
      if (attempt === importAttempt) showToast('Filen er ikke en gyldig testplan');
      return;
    }
    if (attempt !== importAttempt) return;
    try {
      const previous = localStorage.getItem(CATALOG_KEY);
      if (previous !== null && !await confirmAction({
        message: 'Erstat den gemte testplan med den importerede?',
        buttonLabel: 'Erstat testplan'
      })) return;
      if (attempt !== importAttempt) return;
      if (localStorage.getItem(CATALOG_KEY) !== previous) return showToast('Testplanen er ændret. Åbn importen igen.');
      writeCatalog(imported);
    } catch {
      showToast('Kunne ikke gemme lokalt');
      return;
    }
    activeSequenceId = null;
    activeSequenceTimestamp = null;
    $('actionListTitle').value = '';
    activateProject(standalone, 'catalog');
    $('saveState').textContent = t('Gemt lokalt');
    showToast('Testplan importeret');
  });
  window.addEventListener('storage', event => {
    if (event.key !== CATALOG_KEY && event.key !== null) return;
    const view = document.querySelector('.view.active').id;
    try {
      readCatalog();
      if (activeProjectReport) {
        renderReport();
      } else if (activeSequenceId !== null && !linkedContext()) {
        openStandalone(view === 'actions' ? 'actions' : 'catalog');
      } else if (view === 'catalog') {
        refreshCatalog();
      } else if (view === 'actions') {
        refreshActionList();
      } else {
        renderContext(view);
        if (view === 'report') renderReport();
      }
    } catch {
      showToast('Kunne ikke læse den gemte testplan');
    }
  });
}

function updateActionTitle() {
  const title = $('actionListTitle').value.trim();
  const heading = $('actionListPreview').querySelector('.action-list-title');
  if (heading) heading.textContent = title || 'Anleggsnavn';
  $('actionPrintBtn').disabled = !title || !heading;
}

function refreshActionList() {
  const message = $('actionListMessage');
  const preview = $('actionListPreview');
  try {
    const data = actionsFromCatalog(readCatalog());
    const hasTags = data.inputs.length > 0 || data.outputs.length > 0;
    preview.innerHTML = hasTags ? renderActionList({title:'Anleggsnavn', ...data}) : '';
    message.hidden = hasTags;
    message.textContent = t('Ingen indgangs- eller udgangstags i testplanen.');
  } catch {
    preview.replaceChildren();
    message.hidden = false;
    message.textContent = t('Kunne ikke læse den gemte testplan');
  }
  updateActionTitle();
}

function bindActionList() {
  $('actionListTitle').addEventListener('input', updateActionTitle);
  $('actionPrintBtn').addEventListener('click', () => {
    refreshActionList();
    if (!$('actionPrintBtn').disabled) window.print();
  });
}

function bindReport(){
  projectReportSettingsUi = bindProjectReportSettings({
    root: $('projectReportSettings'),
    readSettings: () => reportSettingsFor(readCatalog()),
    saveSettings: changes => {
      updateCatalog(current => setReportSettings(current, changes));
      renderReport({ syncSettings: false });
    },
    isActive: () => activeProjectReport
  });
  window.addEventListener('beforeprint', () => {
    if (!activeProjectReport && !document.body.matches('.print-actions, .catalog-active.print-catalog-status')) renderReport();
  });
  $('printBtn').addEventListener('click', async () => {
    renderReport();
    if ($('printBtn').disabled) return;
    const images = [...$('reportContent').querySelectorAll('img')];
    await Promise.allSettled(images.map(image => image.decode()));
    window.print();
  });
  $('exportBtn').addEventListener('click', () => {
    const context = linkedContext();
    const exportedAt = new Date().toISOString();
    const association = context ? {
      association: { sequenceName: context.sequence.name, inputTag: context.input.tag, outputTag: context.output.tag }
    } : {};
    const name = context ? context.input.tag + '-' + context.output.tag : state.instrument.tag;
    downloadJson({ ...state, ...association, exportedAt }, 'interlock-' + name + '-' + exportedAt.slice(0, 10) + '.json');
    showToast('Projekt eksporteret');
  });
  $('importInput').addEventListener('change', async event => {
    const input = event.target;
    const file = input.files[0];
    if (!file || activeSequenceId !== null) return;
    input.value = '';
    const attempt = ++importAttempt;
    let project;
    let saving = false;
    try {
      const json = await file.text();
      if (attempt !== importAttempt) return;
      project = importProject(json, candidate => {
        saving = true;
        persistProject(candidate);
      });
    } catch {
      if (attempt === importAttempt) {
        showToast(saving ? 'Kunne ikke gemme lokalt' : 'Filen er ikke et gyldigt projekt');
      }
      return;
    }
    standalone = project;
    setLocale(project.locale);
    $('languageSelect').value = getLocale();
    rememberLocale();
    $('saveState').textContent = t('Gemt lokalt');
    openStandalone('report');
    showToast('Projekt importeret');
  });
}

function bindInstall(){
  window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstall=event;$('installBtn').classList.remove('hidden')});
  $('installBtn').addEventListener('click',async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$('installBtn').classList.add('hidden')});
  if (!('serviceWorker' in navigator)) return;
  const workers = navigator.serviceWorker;
  let currentWorker = workers.controller;
  workers.addEventListener('controllerchange', () => {
    if (currentWorker && currentWorker !== workers.controller) $('applyUpdate').classList.remove('hidden');
    currentWorker = workers.controller;
  });
  $('applyUpdate').addEventListener('click', () => location.reload());
  window.addEventListener('load', async () => {
    try {
      const registration = await workers.register('./sw.js', {updateViaCache: 'none'});
      let lastCheck = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && Date.now() - lastCheck >= 60000) {
          lastCheck = Date.now();
          registration.update().catch(() => {});
        }
      });
    } catch { /* The app also runs without offline storage. */ }
  });
}

function bindShell() {
  const menus = [$('appMenu'), $('catalogMenu')];
  document.addEventListener('click', event => {
    menus.filter(menu => menu.open && !menu.contains(event.target)).forEach(menu => { menu.open = false; });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const openMenu = menus.find(menu => menu.open);
    if (openMenu) {
      openMenu.open = false;
      openMenu.querySelector('summary').focus();
      event.preventDefault();
    }
  });

  const control = $('themeSelect');
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const theme = control.value === 'system' ? (system.matches ? 'dark' : 'light') : control.value;
    if (document.documentElement.dataset.theme === theme) return;
    document.documentElement.dataset.theme = theme;
    window.dispatchEvent(new CustomEvent('interlock-theme-change', { detail: theme }));
  }
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (['system', 'light', 'dark'].includes(saved)) control.value = saved;
  } catch { /* The theme selector remains available without storage. */ }
  control.addEventListener('change', () => {
    try {
      localStorage.setItem(THEME_KEY, control.value);
    } catch { /* The theme applies to the current page. */ }
    applyTheme();
  });
  system.addEventListener('change', applyTheme);
  applyTheme();
}

function localizePresetData(locale){
  const presets={
    description:{da:'Tryktransmitter',no:'Trykktransmitter',en:'Pressure transmitter'},
    location:{da:'Proceslinje 1',no:'Prosesslinje 1',en:'Process line 1'},
  };
  for (const [field, values] of [
    ...Object.entries(presets),
    ['description', {da:'Temperaturmåling',no:'Temperaturmåling',en:'Temperature measurement'}]
  ]) {
    if (Object.values(values).includes(state.instrument[field])) state.instrument[field] = values[locale];
  }
  const pressureActions = {
    da: defaultInterlock.expectedActions,
    no: 'Høyt trykk — HH-alarm\nStopp P-101, lukk XV-101, blokker omstart',
    en: 'High pressure — HH alarm\nStop P-101, close XV-101, inhibit restart'
  };
  const temperatureActions = {da:'Høj temperatur — HH alarm',no:'Høy temperatur — HH-alarm',en:'High temperature — HH alarm'};
  for (const values of [pressureActions, temperatureActions]) {
    if (Object.values(values).includes(state.interlock.expectedActions)) state.interlock.expectedActions = values[locale];
  }
}
function rememberLocale() {
  try {
    localStorage.setItem(LOCALE_KEY, getLocale());
  } catch { /* The current page still uses the selected language. */ }
}

function bindLanguage() {
  const picker = $('languageSelect');
  let locale = state.locale || 'da';
  try {
    locale = localStorage.getItem(LOCALE_KEY) || locale;
  } catch { /* Use the loaded project's language. */ }
  setLocale(locale);
  picker.value = getLocale();
  state.locale = getLocale();
  picker.addEventListener('change', () => {
    const view = document.querySelector('.view.active').id;
    setLocale(picker.value);
    state.locale = getLocale();
    localizePresetData(state.locale);
    populateForms();
    rememberLocale();
    if (view !== 'catalog' && view !== 'actions' && !activeTagReportId && !activeProjectReport && $('sequenceClosed').classList.contains('hidden')) save();
    renderAll();
    renderContext(view);
    catalogUi.render();
    if ($('testGroupsDialog').open) testGroupsUi.render();
    if (view === 'actions') refreshActionList();
  });
}
function renderAll(){renderExtraLimits();validateProfile();renderSequence();renderReport();translateDom(document.body)}
document.querySelectorAll('button[data-view]').forEach(button => button.addEventListener('click', () => {
  const view = button.dataset.view;
  showView(view);
  $(view).querySelector('h1[tabindex]')?.focus({ preventScroll: true });
}));
addTranslations(catalogTranslations);
bindShell();
bindReport();
bindLanguage();
populateForms();
bindForms();
bindSequence();
bindInstall();
bindCatalog();
bindActionList();
renderAll();
showView('catalog');
