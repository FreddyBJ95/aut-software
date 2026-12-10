import {
  signalRanges, calculateFromField, calculateFromProcess, generateSequence, validateInstrument,
  validateInterlock, hasConfiguredReset, advanceSimulation, overallStatus
} from './core.js';
import { addTranslations, setLocale, getLocale, t, translateDom } from './i18n.js';
import {
  levels, directionFor, kindOf, rulesFor, usesLimitPlan, validateLimitConfiguration,
  validatePlan, advanceLimits, buildSequence
} from './limits.js';
import { functionalChecks, importProject, parseProject } from './project.js';
import {
  addSequence, emptyCatalog, findTag, finishTagTest, linkById, parseCatalog,
  reopenTagTest, reportSettingsFor, saveSequence, sequenceById, setReportSettings, tagTestFor, tagTestProgress
} from './catalog.js';
import { catalogTranslations, mountCatalog, mountTestGroups } from './catalog-ui.js';
import { actionsFromCatalog, renderActionList } from './action-list.js';
import { makeValueCheck, retainValueChecks } from './value-checks.js';
import { buildProjectReport } from './project-report.js';
import { bindProjectReportSettings } from './project-report-settings.js';

const STORAGE_KEY = 'interlock-test-simulator-v1';
const CATALOG_KEY = 'interlock-test-catalog-v1';
const LOCALE_KEY = 'interlock-test-locale';
const defaultInstrument = {tag:'PT-101',description:'Tryktransmitter',location:'Proceslinje 1',signalType:'4-20mA',processMin:0,processMax:10,unit:'bar',comment:''};
const defaultInterlock = {tag:'PSHH-101',level:'HH',direction:'rising',tripValue:9,resetValue:8.5,delaySeconds:2,resetMode:'manual',includeReset:true,expectedActions:'Højt tryk — HH alarm\nStop P-101, luk XV-101, blokér genstart',testDelta:1};

function initialState(){
  const base={instrument:{...defaultInstrument},interlock:{...defaultInterlock},points:[],safetyConfirmed:false,simulatorValue:9,locale:'da',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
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
let catalog = emptyCatalog();
let catalogStorage = null;
let catalogUi;
let testGroupsUi;
let projectReportSettingsUi;
let simulation = null;
let levelSimulation = {};
let simulatorValuePending = false;
let simulationTimer;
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

function renderContext(view) {
  const context = linkedContext();
  const closed = context ? tagTestFor(catalog, context.input.id).closed : false;
  const catalogReport = activeProjectReport || Boolean(activeTagReportId);
  $('sequenceContext').classList.toggle('hidden', view === 'catalog' || view === 'actions' || catalogReport);
  $('sequenceContextTitle').textContent = context?.sequence.name ?? t('Enkeltstående test');
  $('sequenceContextTags').textContent = context ? `${context.input.tag} → ${context.output.tag}` : '';
  $('sequenceContextTags').hidden = !context;
  $('sequenceClosed').classList.toggle('hidden', !closed);
  document.querySelectorAll('.instrument-workspace, .simulator-workspace, .sequence-workspace')
    .forEach(workspace => { workspace.inert = closed; });
  $('tag').readOnly = Boolean(context);
  $('standaloneImport').classList.toggle('hidden', activeSequenceId !== null || catalogReport);
  renderActiveTagWorkflow();
}

function activateProject(project, view) {
  ++importAttempt;
  state = project;
  saveFailed = false;
  state.locale = getLocale();
  $('customForm').reset();
  $('customForm').closest('details').open = false;
  resetLive();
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
      processMin: null, processMax: null
    };
    const interlock = {
      ...defaultInterlock, tag: '', tripValue: null, resetValue: null, delaySeconds: 0,
      expectedActions: ''
    };
    const timestamp = new Date().toISOString();
    return addSequence(current, { id, linkId, name, project: {
      instrument, interlock, points: [], instrumentSnapshot: { ...instrument }, interlockSnapshot: { ...interlock },
      simulatorValue: null, safetyConfirmed: false, locale: getLocale(), createdAt: timestamp, updatedAt: timestamp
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
function showToast(message){$('toast').textContent=t(message);$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2400)}
function showView(id, {reportId = null, projectReport = false} = {}) {
  activeTagReportId = id === 'report' ? reportId : null;
  activeProjectReport = id === 'report' && projectReport;
  if (!activeProjectReport) projectReportSettingsUi?.render();
  document.body.classList.toggle('catalog-active', id === 'catalog');
  document.body.classList.toggle('print-actions', id === 'actions');
  document.querySelectorAll('.view').forEach(view => view.classList.toggle('active', view.id === id));
  document.querySelectorAll('.nav-item').forEach(button => {
    const selected = button.dataset.view === id;
    button.classList.toggle('active', selected);
    if (selected) button.setAttribute('aria-current', 'page');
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

function toggleTagTest(tagId) {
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
        resetLive();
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
    if ((total > done || drafts) && !window.confirm(translate(
      '{tag} har {remaining} utestede testpunkter og {drafts} sekvenser uden testpunkter. Vil du gemme rapporten og afslutte tagtesten?',
      {tag:tag.tag, remaining:total-done, drafts}
    ))) return;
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
const interlockFields=['interlockTag','level','direction','tripValue','resetValue','delaySeconds','resetMode','expectedActions','testDelta'];
const numericFields=new Set(['processMin','processMax','tripValue','resetValue','delaySeconds','testDelta']);

function updateResetSettings(checkbox) {
  for (const label of checkbox.closest('.form-grid').querySelectorAll('[data-reset-setting]')) {
    label.hidden = !checkbox.checked;
    label.querySelector('input, select').disabled = !checkbox.checked;
  }
}

function populateForms(){
  renderExtraLimits();
  instrumentFields.forEach(id=>{const key=id;$(id).value=state.instrument[key]??''});$('instrumentComment').value=state.instrument.comment||'';
  interlockFields.forEach(id=>{const key=id==='interlockTag'?'tag':id;$(id).value=state.interlock[key]??''});$('safetyCheck').checked=!!state.safetyConfirmed;
  $('includeReset').checked = state.interlock.includeReset !== false;
  updateResetSettings($('includeReset'));
}

function validateProfile(){
  const error = state.instrument.tag.trim()
    ? validatePlan(state.instrument, state.interlock, state.interlock.testDelta)
    : 'Udfyld instrument- og interlockdata først';
  $('profileStatus').textContent = t(error ? 'Kontrollér profil' : 'Profil klar');
  $('profileFeedback').textContent = t(error || 'Ændringer her regenererer først testpunkterne, når du trykker på knappen.');
  $('profileFeedback').classList.toggle('profile-error', Boolean(error));
  return error;
}

const simulationSettings = new Set([
  'signalType', 'processMin', 'processMax',
  'kind', 'level', 'direction', 'tripValue', 'resetValue', 'resetMode', 'delaySeconds'
]);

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
      state.simulatorValue = 40;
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
    state[target][key] = value;
    if (id === 'signalType' && wasDigital !== isDigital()) {
      state.simulatorValue = isDigital()
        ? Number(state.interlock.direction === 'falling')
        : state.instrument.processMin ?? 0;
    }
    if (id === 'signalType') configureRtd(previousType);
    if (id === 'includeReset') updateResetSettings(input);
    if (simulationSettings.has(id)) resetLive();
    if (['kind','level','unit'].includes(id)) renderExtraLimits();
    validateProfile();
    save();
    renderSimulator();
  });
}

function bindForms() {
  bindSetting('kind','interlock');
  bindSetting('includeReset','interlock');
  bindLimits();
  instrumentFields.forEach(id => bindSetting(id, 'instrument'));
  bindSetting('instrumentComment', 'instrument', 'comment');
  interlockFields.forEach(id => bindSetting(id, 'interlock', id === 'interlockTag' ? 'tag' : id));
  $('generateBtn').addEventListener('click', () => {
    const error = validateProfile();
    if (error) return showToast(error);
    const hasResults = state.points.some(p => !p.valueCheck &&
      (p.status !== 'not-tested' || p.expectedEdited || p.observedResult || p.comment || p.testedBy ||
      ['observedProcess','observedSignal','observedDelay'].some(key=>Number.isFinite(p[key])) || p.id.startsWith('custom-')));
    const generated = buildSequence(state.instrument, state.interlock, state.interlock.testDelta);
    const { points, excluded } = retainValueChecks(state.points, generated, state.instrumentSnapshot, state.instrument);
    const confirmation = excluded
      ? 'Erstat testsekvensen? Value checks, der ikke passer til den nye måleopsætning, fjernes.'
      : 'Erstat den gemte testsekvens og dens registreringer?';
    if ((excluded || hasResults) && !window.confirm(t(confirmation))) return;
    state.points = points;
    state.instrumentSnapshot = { ...state.instrument };
    state.interlockSnapshot = structuredClone(state.interlock);
    state.safetyConfirmed = false;
    save();
    renderSequence();
    showView('sequence');
    showToast('Testsekvens genereret');
  });
}

const isDigital = () => Boolean(signalRanges[state.instrument.signalType]?.digital);
const actuationLabel = value => t(value === 1 ? 'Aktiv' : 'Inaktiv');
const contactLabel = value => t(value === 1 ? 'Lukket' : 'Åben');
const simulatorInputs = {
  processValue: 'process',
  percentValue: 'percent',
  signalValue: 'signal',
  processSlider: 'process',
  actuationValue: 'process'
};

function refreshInterlock(process, requestReset = false) {
  clearTimeout(simulationTimer);
  const { instrument, interlock } = state;
  const multiple = usesLimitPlan(instrument,interlock);
  $('singleState').classList.toggle('hidden',multiple);
  $('limitsLive').classList.toggle('hidden',!multiple);
  if(multiple){renderLevelSimulation(process,requestReset);return;}
  const resetButton = $('manualResetBtn');
  const output = $('interlockState');
  let label = '—';
  let detail = '—';
  let phase;
  const error = validateInstrument(instrument) || validateInterlock(instrument, interlock);
  if (error) {
    detail = t(error);
  } else if (Number.isFinite(process) && !simulatorValuePending) {
    simulation = advanceSimulation(simulation, process, instrument, interlock, {
      now: performance.now(),
      requestReset
    });
    phase = simulation.phase;
    label = {
      normal: 'NORMAL',
      pending: 'Afventer trip',
      tripped: 'TRIP',
      'ready-to-reset': 'Afventer manuel reset'
    }[phase];
    if (phase === 'pending') {
      detail = t('Trip om {seconds} sek.').replace('{seconds}', fmt(Math.ceil(simulation.remainingSeconds * 10) / 10, 1));
      simulationTimer = setTimeout(() => refreshInterlock(process), 100);
    } else if (phase === 'ready-to-reset') {
      detail = t('Resetbetingelse nået');
    } else {
      detail = isDigital()
        ? t(interlock.direction === 'rising' ? 'Trip ved aktivering' : 'Trip ved deaktivering')
        : `${interlock.level} · ${t('Tripgrænse')}: ${fmt(interlock.tripValue)} ${instrument.unit}`;
    }
  }
  if (output.textContent !== t(label)) output.textContent = t(label);
  $('interlockDetail').textContent = detail;
  output.parentElement.classList.toggle('safe', phase === 'normal');
  resetButton.classList.toggle('hidden', interlock.resetMode !== 'manual' || !hasConfiguredReset(instrument, interlock));
  resetButton.disabled = phase !== 'ready-to-reset';
}

function renderSimulator(source) {
  const { instrument, interlock } = state;
  const digital = isDigital();
  const range = signalRanges[instrument.signalType];
  const rtd = Boolean(range?.r0);
  const validInstrument = !validateInstrument(instrument);
  $('unit').readOnly = rtd;
  $('rtdHint').classList.toggle('hidden', !rtd);
  $('calibratorHint').textContent = rtd ? range.label + ' · IEC 60751' : t('Ekstern kalibrator');
  const process = digital && ![0, 1].includes(state.simulatorValue)
    ? Number(interlock.direction === 'falling')
    : state.simulatorValue;
  const calc = validInstrument && !simulatorValuePending
    ? calculateFromField('process', process, instrument)
    : null;
  document.querySelectorAll('[data-analog-profile], [data-analog-simulator]').forEach(element => {
    element.classList.toggle('hidden', digital);
  });
  ['digitalSimulator', 'contactCard', 'digitalDirectionHint'].forEach(id => {
    $(id).classList.toggle('hidden', !digital);
  });
  $('simTag').textContent = instrument.tag;
  $('simInterlock').textContent = [interlock.tag.trim(), interlock.level].filter(Boolean).join(' · ');
  if (digital) {
    $('actuationValue').value = String(process);
    $('contactState').textContent = calc ? contactLabel(calc.signal) : '—';
  } else {
    $('heroUnit').textContent = instrument.unit;
    $('signalUnit').textContent = signalRanges[instrument.signalType]?.unit ?? '';
    $('processSlider').disabled = !validInstrument;
    if (validInstrument) {
      $('processSlider').min = instrument.processMin;
      $('processSlider').max = instrument.processMax;
      $('processSlider').step = 'any';
    }
    $('rangeMin').textContent = `${fmt(instrument.processMin)} ${instrument.unit}`;
    $('rangeMax').textContent = `${fmt(instrument.processMax)} ${instrument.unit}`;
    const multiple = usesLimitPlan(instrument,interlock);
    $('markerLabel').textContent=t(multiple?'Grænser':'Trip');
    $('tripMarkerText').textContent=multiple?rulesFor(instrument,interlock).map(r=>r.level+' '+fmt(r.tripValue,0,4)+' '+instrument.unit).join(' · '):fmt(interlock.tripValue)+' '+instrument.unit;
    $('percentHint').textContent = Number.isFinite(calc?.percent)
      ? t(calc.percent < 0 ? 'Underrange' : calc.percent > 100 ? 'Overrange' : 'Inden for måleområde')
      : '—';
    const values = { processValue: calc?.process, processSlider: calc?.process,
      percentValue: calc?.percent, signalValue: calc?.signal };
    for (const [id, value] of Object.entries(values)) {
      if (id === source || (id === 'processSlider' && !Number.isFinite(value))) continue;
      $(id).value = Number.isFinite(value) ? String(Number(value.toPrecision(12))) : '';
    }
  }
  refreshInterlock(calc?.process);
}

function bindSimulator() {
  for (const [id, field] of Object.entries(simulatorInputs)) {
    $(id).addEventListener('input', event => {
      const value = id === 'actuationValue' ? Number(event.target.value) : numericValue(event.target);
      const calc = value === null || validateInstrument(state.instrument)
        ? null : calculateFromField(field, value, state.instrument);
      simulatorValuePending = !Number.isFinite(calc?.process);
      if (simulatorValuePending) {
        if (simulation?.phase === 'pending') simulation = null;
        for (const [level,s] of Object.entries(levelSimulation)) if(s.phase==='pending') delete levelSimulation[level];
      } else {
        state.simulatorValue = calc.process;
        save();
      }
      renderSimulator(id);
    });
  }
  $('manualResetBtn').addEventListener('click', () => refreshInterlock(state.simulatorValue, true));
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
function renderExtraLimits() {
  const {instrument,interlock} = state;
  $('kind').value = kindOf(interlock);
  $('setpointLabel').textContent = t(kindOf(interlock)==='alarm'?'Alarmgrænse':'Tripgrænse');
  const extras = interlock.extraLimits ?? [];
  $('extraSection').classList.toggle('hidden', Boolean(signalRanges[instrument.signalType]?.digital));
  const available=['H','HH','L','LL'].filter(level => level !== interlock.level && !extras.some(r => r.level===level));
  $('newLevel').innerHTML = options(available.map(l => [l,l]), available[0]);
  $('addLevel').disabled = $('newLevel').disabled = !available.length;
  $('extraLimits').innerHTML = extras.map((r,index) => {
    const field = (name,label,type='text',unit='') => `<label${name === 'resetValue' ? ' data-reset-setting' : ''}>${esc(t(label))}${unit?' ('+esc(unit)+')':''}<input data-key="${name}" type="${type}" ${type==='number'?'step="any"':''} value="${esc(r[name])}"></label>`;
    return `<div data-rule="${index}"><div class="limit-heading"><h3>${esc(roleTitle(r))}</h3><button type="button" class="button button-ghost" data-remove>${esc(t('Fjern grænse'))}</button></div><div class="form-grid">
      <label>${t('Interlock-ID')} <span class="optional">${t('valgfrit')}</span><input data-key="tag" value="${esc(r.tag)}"></label><label>${t('Funktion')}<select data-key="kind">${options([['alarm','Alarm'],['trip','Trip']],r.kind)}</select></label>
      ${field('tripValue','Aktiveringsgrænse','number',instrument.unit)}${field('delaySeconds','Forsinkelse (sek.)','number')}
      <label class="wide reset-option"><input data-key="includeReset" type="checkbox" ${r.includeReset !== false ? 'checked' : ''}>${t('Medtag reset i testen')}</label>
      ${field('resetValue','Resetgrænse','number',instrument.unit)}<label data-reset-setting>${t('Resettype')}<select data-key="resetMode">${options([['automatic','Automatisk'],['manual','Manuel']],r.resetMode)}</select></label>
      <label class="wide">${t('Forventet handling')}<textarea data-key="expectedActions" rows="2">${esc(r.expectedActions)}</textarea></label></div></div>`;
  }).join('');
  $('extraLimits').querySelectorAll('[data-key="includeReset"]').forEach(updateResetSettings);
}
function resetLive() {
  simulation=null;
  levelSimulation={};
  simulatorValuePending=false;
}
function limitsEdited(redraw=false) {
  resetLive();
  if(redraw) renderExtraLimits();
  validateProfile();save();renderSimulator();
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
      validateProfile();
      save();
      renderSimulator();
      return;
    }
    rule[key]=field.type==='number'?numericValue(field):field.value;
    if(key==='kind')field.closest('[data-rule]').querySelector('h3').textContent=roleTitle(rule);
    limitsEdited();
  });
  $('limitsLive').addEventListener('click',event=>{
    const level=event.target.closest('[data-reset-level]')?.dataset.resetLevel;
    if(level)refreshInterlock(state.simulatorValue,level);
  });
}
function renderLevelSimulation(process,resetLevel) {
  const {instrument,interlock}=state;
  const rules=rulesFor(instrument,interlock);
  const error=validateLimitConfiguration(instrument,interlock);
  const valid=!error && Number.isFinite(process) && !simulatorValuePending;
  if(valid)levelSimulation=advanceLimits(levelSimulation,process,instrument,rules,performance.now(),resetLevel);
  const content=rules.map(r=>{
    const stateAtLevel=valid?levelSimulation[r.level]:null;
    const phase=stateAtLevel?.phase;
    const pending=phase==='pending'?' · '+fmt(stateAtLevel.remainingSeconds,1)+' s':'';
    const manualReset = r.resetMode === 'manual' && hasConfiguredReset(instrument, r);
    return `<div class="live-limit" data-phase="${esc(phase)}"><strong>${esc(roleTitle(r))}</strong><small>${fmt(r.tripValue)} ${esc(instrument.unit)}</small><span>${esc(phaseText(phase,r))}${pending}</span>${manualReset?`<button type="button" class="button button-ghost" data-reset-level="${esc(r.level)}" ${phase==='ready-to-reset'?'':'disabled'}>${esc(t('Manuel reset'))} · ${esc(r.level)}</button>`:''}</div>`;
  }).join('');
  $('limitsLive').innerHTML=content+(error?'<p class="limit-heading">'+esc(t(error))+'</p>':'');
  if(valid && Object.values(levelSimulation).some(s=>s.phase==='pending'))simulationTimer=setTimeout(()=>refreshInterlock(process),100);
}
function pointTitle(p) {
  if (p.valueCheck && p.label !== 'Value check') return t('Value check') + ' · ' + p.label;
  return (p.focusLevel ? p.focusLevel+' · ' : '') + t(p.label);
}
function expectedAt(p, instrument, lock) {
  if (p.valueCheck) return '—';
  if(!p.levelStates || p.expectedResult) return translateExpected(p.expectedResult);
  const rules=rulesFor(instrument,lock);
  const lines=rules.filter(r => Object.hasOwn(p.levelStates, r.level))
    .map(r=>roleTitle(r)+' · '+phaseText(p.levelStates[r.level],r));
  for(const r of rules.filter(r=>p.activated.includes(r.level))){
    for(const action of actionLines(r.expectedActions).filter(Boolean)) lines.push(r.level+' · '+action);
  }
  return lines.join('\n');
}
function measuredFields(p,i) {
  const range=signalRanges[i.signalType];
  return [
    ...(!range.digital?[['observedProcess','Målt procesværdi',i.unit],['observedSignal','Målt signal',range.unit]]:[]),
    ...(p.valueCheck ? [] : [['observedDelay','Målt forsinkelse','s']])
  ];
}
function observationInputs(p,i) {
  return measuredFields(p,i).map(([key,label,unit])=>`<label>${esc(t(label))} (${esc(unit)})<input type="number" step="any" ${key==='observedDelay'?'min="0"':''} data-measure="${key}" value="${esc(p[key])}"></label>`).join('');
}
function reportObserved(p,i) {
  return [p.observedResult, ...measuredFields(p,i).filter(([key])=>Number.isFinite(p[key])).map(([key,label,unit])=>t(label)+' '+fmt(p[key],0,8)+' '+unit),
    p.comment].filter(Boolean).map(esc).join('<br>') || '—';
}
function resetCoverageLabel(rule) {
  return t(rule.includeReset === false ? 'Ikke medtaget' : 'Medtaget');
}

function reportLimits(i,lock) {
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
    ${r.expectedActions?'<p><b>'+t('Forventet handling')+'</b><br>'+reportAction(r.expectedActions)+'</p>':''}</section>`;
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
  const digital = range.digital;
  const values = digital && !point.legacyDigitalPoint
    ? `${actuationLabel(point.processValue)} · ${contactLabel(point.signalValue)}`
    : `${fmt(point.processValue, 2, 10)} ${esc(instrument.unit)}<br><small>${fmt(point.signalValue, 2, 10)} ${esc(t(signalRanges[instrument.signalType]?.unit || ''))}</small>`;
  return values + details;
}

const currentPointInstrument = () => state.points.length ? state.instrumentSnapshot : state.instrument;

function updateCustomInputs(){
  const type = $('customType').value;
  const valueCheck = type === 'value-check';
  const functional = Boolean(type && !valueCheck);
  const input = $('customValue');
  input.disabled = functional;
  input.required = !functional;
  input.closest('label').classList.toggle('hidden',functional);
  $('customLabel').required = !functional && !valueCheck;
  $('customLabel').placeholder = functional ? t(functionalChecks[type]) : '';
  $('customLabelTitle').textContent = t(valueCheck ? 'Navn (valgfrit)' : 'Testpunkt');
  $('customExpected').disabled = valueCheck;
  $('customExpected').required = !valueCheck;
  $('customExpected').closest('label').classList.toggle('hidden', valueCheck);
}

function renderSequence(){
  const completed=state.points.filter(p=>p.status!=='not-tested').length;$('progressText').textContent=`${completed} / ${state.points.length}`;$('safetyCheck').checked=!!state.safetyConfirmed;
  const instrument = currentPointInstrument();
  const lock = state.interlockSnapshot || state.interlock;
  const sensor = signalRanges[instrument.signalType];
  $('confirmSignal').classList.toggle('hidden', Boolean(sensor.r0));
  $('confirmRtd').classList.toggle('hidden', !sensor.r0);
  $('sequenceSensor').classList.toggle('hidden', !sensor.r0);
  $('sequenceSensor').textContent = sensor.r0 ? sensor.label + ' · IEC 60751 · °C / Ω' : '';
  const typeSelect = $('customType'), after = $('customAfter');
  const selectedType = typeSelect.value, selectedPlace = after.value;
  $('openValueCheck').classList.toggle('hidden', Boolean(sensor.digital));
  const valueCheckOption = sensor.digital ? [] : [['value-check','Value check']];
  typeSelect.innerHTML = [['','Procesværdi'], ...valueCheckOption, ...Object.entries(functionalChecks)].map(([key,label]) =>
    '<option value="'+esc(key)+'">'+esc(t(label))+'</option>').join('');
  typeSelect.value = [...typeSelect.options].some(option => option.value === selectedType) ? selectedType : '';
  after.innerHTML = '<option value="">'+esc(t('Sidst i sekvensen'))+'</option><option value=":start">'+esc(t('Før første punkt'))+'</option>'+
    state.points.map((p,n)=>'<option value="'+esc(p.id)+'">'+esc(t('Efter punkt'))+' '+(n+1)+' · '+esc(pointTitle(p))+'</option>').join('');
  if (selectedPlace === ':start' || state.points.some(p=>p.id === selectedPlace)) after.value = selectedPlace;
  updateCustomInputs();
  const custom=$('customValue');
  $('customValueLabel').textContent = sensor.digital ? t('Aktivering (0 / 1)') :
    t('Procesværdi') + (instrument.unit ? ' (' + instrument.unit + ')' : '');
  custom.min=sensor.digital?0:(instrument.processMin??'');
  custom.max=sensor.digital?1:(instrument.processMax??'');
  custom.step=sensor.digital?'1':'any';
  $('testList').innerHTML = state.points.map((p, index) => {
    const expected = esc(expectedAt(p, instrument, lock));
    const status = p.status === 'passed' ? 'Bestået' : p.status === 'failed' ? 'Fejlet' : 'Ikke testet';
    return `<article class="test-item ${esc(p.status)}" data-id="${esc(p.id)}">
      <div class="test-summary" tabindex="0" role="button" aria-expanded="false">
        <span class="test-index">${index + 1}</span>
        <strong class="test-title">${esc(pointTitle(p))}</strong>
        <span class="test-expected">${expected}</span>
        <div class="test-value">${pointInput(p, instrument, lock)}</div>
        <span class="test-status">${esc(t(status))}</span>
        <span class="test-disclosure" aria-hidden="true"></span>
      </div>
      <div class="test-body">
        <div class="test-body-grid">
          ${p.valueCheck ? '' : `<label>${t('Forventet resultat')}<textarea data-field="expectedResult">${expected}</textarea></label>`}
          <label>${t('Observeret resultat')}<textarea data-field="observedResult" placeholder="${t(p.valueCheck ? 'Notér eventuelle afvigelser' : 'Beskriv alarm, ventil, motor eller udgang…')}">${esc(p.observedResult)}</textarea></label>
          ${observationInputs(p, instrument)}
          <label>${t('Tekniker')}<input data-field="testedBy" value="${esc(p.testedBy)}" placeholder="${t('Navn eller initialer')}"></label>
          <label>${t('Kommentar')}<input data-field="comment" value="${esc(p.comment)}" placeholder="${t('Valgfri bemærkning')}"></label>
        </div>
        <div class="test-controls">
          <small>${t('Testtid:')} ${formatDate(p.testedAt)}</small>
          <div class="result-buttons">
            <button type="button" class="button pass-btn ${p.status === 'passed' ? 'selected' : ''}" data-status="passed">${t('Bestået')}</button>
            <button type="button" class="button fail-btn ${p.status === 'failed' ? 'selected' : ''}" data-status="failed">${t('Fejlet')}</button>
          </div>
        </div>
      </div>
    </article>`;
  }).join('') || `<p class="test-empty">${esc(t('Ingen testpunkter endnu.'))}</p>`;
  translateDom($('testList'));
}

function bindSequence(){
  $('openValueCheck').addEventListener('click', () => {
    $('customType').value = 'value-check';
    $('customPointEditor').open = true;
    updateCustomInputs();
    $('customValue').focus();
  });
  $('customType').addEventListener('change',updateCustomInputs);
  $('customForm').addEventListener('submit',event=>{
    event.preventDefault();
    const instrument = currentPointInstrument();
    const type = $('customType').value;
    const valueCheck = type === 'value-check';
    const checkType = valueCheck ? '' : type;
    const label = $('customLabel').value.trim() || (valueCheck ? 'Value check' : functionalChecks[checkType]);
    const expected = valueCheck ? '' : $('customExpected').value.trim();
    const processValue = checkType ? null : numericValue($('customValue'));
    if (!label || (!valueCheck && !expected) || (!checkType && (processValue === null || !$('customValue').checkValidity())))
      return showToast('Udfyld de obligatoriske felter');
    const after = $('customAfter').value;
    const position = after === ':start' ? 0 : after ? state.points.findIndex(p=>p.id===after)+1 : state.points.length;
    const id = 'custom-' + crypto.randomUUID();
    const calc = !checkType && !valueCheck ? calculateFromProcess(processValue, instrument) : null;
    if (!checkType && !valueCheck && !Number.isFinite(calc.signal)) return showToast('Kontrollér måleområdet');
    const point = valueCheck
      ? makeValueCheck({ id, processValue, instrument, label })
      : { id, label, processValue, signalValue:calc?.signal??null,...(checkType ? {checkType} : {}),
          expectedResult:expected,observedResult:'',status:'not-tested',comment:'',testedBy:'',testedAt:'' };
    if (!point) return showToast('Kontrollér måleområdet');
    if (!state.points.length) {
      state.instrumentSnapshot = { ...state.instrument };
      state.interlockSnapshot = structuredClone(state.interlock);
    }
    state.points.splice(position, 0, point);
    state.points.forEach((p,n)=>{p.order=n+1});
    save();
    $('customForm').reset();
    $('customPointEditor').open = valueCheck;
    renderSequence();
    if (valueCheck) {
      $('customType').value = 'value-check';
      $('customAfter').value = id;
      updateCustomInputs();
      $('customValue').focus();
    }
    showToast(valueCheck ? 'Value check tilføjet' : 'Testpunkt tilføjet');
  });
  $('safetyCheck').addEventListener('change',()=>{state.safetyConfirmed=$('safetyCheck').checked;save();if(state.safetyConfirmed)showToast('Teststart bekræftet')});
  $('testList').addEventListener('keydown', event => {
    if (event.target.matches('.test-summary') && ['Enter',' '].includes(event.key)) {
      event.preventDefault();
      event.target.click();
    }
  });
  $('testList').addEventListener('click',event=>{
    const item=event.target.closest('.test-item');if(!item)return;const point=state.points.find(p=>p.id===item.dataset.id);if(!point)return;
    const statusBtn=event.target.closest('[data-status]');
    if(statusBtn){event.preventDefault();if(!state.safetyConfirmed)return showToast('Bekræft sikkerhedskontrollen før registrering');point.status=statusBtn.dataset.status;point.testedAt=new Date().toISOString();save();renderSequence();return;}
    if(event.target.closest('.test-summary')){if(!state.safetyConfirmed)return showToast('Bekræft sikkerhedskontrollen før testen åbnes');document.querySelectorAll('.test-item.open').forEach(el=>{if(el!==item){el.classList.remove('open');el.querySelector('.test-summary').setAttribute('aria-expanded','false')}});item.classList.toggle('open');item.querySelector('.test-summary').setAttribute('aria-expanded',item.classList.contains('open'));}
  });
  $('testList').addEventListener('input',event=>{const measure=event.target.dataset.measure;const field=measure||event.target.dataset.field;if(!field)return;const item=event.target.closest('.test-item');const point=state.points.find(p=>p.id===item.dataset.id);if(point){if(field==='expectedResult')point.expectedEdited=true;point[field]=measure?(event.target.validity.valid?numericValue(event.target):null):event.target.value;save()}});
}

function statusLabel(status){return t(status==='passed'?'BESTÅET':status==='failed'?'FEJLET':'IKKE AFSLUTTET')}
function sequenceReport(project, context, resultsId) {
  const i = project.instrumentSnapshot || project.instrument;
  const lock = project.interlockSnapshot || project.interlock;
  const {points} = project;
  const status = overallStatus(points);
  const completed = points.filter(point => point.status !== 'not-tested').length;
  const valueChecksOnly = points.length > 0 && points.every(point => point.valueCheck === true);
  const multi=usesLimitPlan(i,lock);
  const digital = signalRanges[i.signalType]?.digital && !points.some(point => point.legacyDigitalPoint);
  const rtd = Boolean(signalRanges[i.signalType]?.r0);
  const withReset = lock.includeReset !== false;
  const limits = withReset ? ['Trip', 'Reset'] : ['Trip'];
  const limitSummary = limits.map(label => {
    const trip = label === 'Trip';
    const value = lock[trip ? 'tripValue' : 'resetValue'];
    const process = digital ? actuationLabel(Number(lock.direction === (trip ? 'rising' : 'falling')))
      : `${fmt(value, 2, 10)} ${esc(i.unit)}`;
    const resistance = rtd ? `<br>${ohms(calculateFromProcess(value, i).signal)} Ω` : '';
    return `<div><span>${label}</span><b>${process}${resistance}</b></div>`;
  }).join('');
  const resetMode = withReset
    ? `<div><span>Resettype</span><b>${t(lock.resetMode === 'manual' ? 'Manuel' : 'Automatisk')}</b></div>` : '';
  const rangeSummary = digital ? '' : `<div><span>Måleområde</span><b>${fmt(i.processMin, 2, 10)}–${fmt(i.processMax, 2, 10)} ${esc(i.unit)}</b></div>`;
  const inputHeaders = rtd ? '<th scope="col">Temperatur (°C)</th><th scope="col">Modstand (Ω)</th>' : '<th scope="col">Input</th>';
  const inputCells = point => point.checkType
    ? '<td'+(rtd?' colspan="2"':'')+'>'+pointInput(point,i,lock)+'</td>'
    : rtd ? `<td>${fmt(point.processValue, 2, 10)}${holdText(point)}${preparationText(point,i,lock)}</td><td>${ohms(point.signalValue)}</td>`
    : `<td>${pointInput(point,i,lock)}</td>`;
  const reportTitle = context?.name ?? [i.tag, lock.tag.trim()].filter(Boolean).join(' · ');
  const metadata = context ? [['Udgangstag', context.output.tag]] : [];
  if (context && !context.projectWide) metadata.unshift(['Indgangstag', context.input.tag]);
  if (context && lock.tag.trim()) metadata.push(['Interlock-ID', lock.tag.trim()]);
  const tags = metadata.map(([label, value]) =>
    '<div><span>' + esc(t(label)) + '</span><b data-no-translate>' + esc(value) + '</b></div>').join('');
  const titleLevel = context?.archived || context?.projectWide ? 'h3' : 'h2';
  const interlockSection = multi ? reportLimits(i,lock) : `
    <div class="report-section"><h3>Interlockdefinition</h3><div class="report-meta">
    <div><span>Niveau / retning</span><b>${esc(lock.level)} · ${t(lock.direction==='rising'?'Stigende':'Faldende')}</b></div>
    ${limitSummary}${resetMode}<div><span>Reset i testen</span><b>${resetCoverageLabel(lock)}</b></div>
    <div><span>Forsinkelse (sek.)</span><b>${fmt(lock.delaySeconds, 0, 10)}</b></div></div>
    <p><b>${t('Forventet handling')}</b><br>${reportAction(lock.expectedActions)}</p></div>`;
  return `<div class="sequence-report-intro">
  <div class="report-top"><div>${titleLevel === 'h3' ? '' : '<p class="eyebrow">Interlock testprotokol</p>'}<${titleLevel} data-no-translate>${esc(reportTitle)}</${titleLevel}><p>${esc(t(i.description))}${i.location?' — '+esc(t(i.location)):''}</p></div><span class="overall ${status}">${statusLabel(status)}</span></div>
  <div class="report-meta">${tags}<div><span>Signal</span><b>${esc(signalRanges[i.signalType]?.label||i.signalType)}${rtd ? ' · IEC 60751' : ''}</b></div>${rangeSummary}<div><span>Gennemført</span><b>${completed} ${t('af')} ${points.length}</b></div></div>
  </div>
  ${valueChecksOnly ? '' : interlockSection}
  <div class="report-section">
    <h3 id="${resultsId}">Testresultater</h3>
    <div class="report-table-scroll" role="region" aria-labelledby="${resultsId}" tabindex="0">
      <table class="report-table${rtd ? ' report-table-rtd' : ''}">
        <thead><tr><th scope="col">Punkt</th>${inputHeaders}<th scope="col">Forventet</th><th scope="col">Observeret</th><th scope="col">Tekniker / tid</th><th scope="col">Status</th></tr></thead>
        <tbody>${points.map(p => `<tr class="${esc(p.status)}">
          <th scope="row">${esc(pointTitle(p))}</th>${inputCells(p)}<td>${esc(expectedAt(p, i, lock)).replaceAll('\n', '<br>')}</td>
          <td>${reportObserved(p, i)}</td><td>${esc(p.testedBy) || '—'}<br>${formatDate(p.testedAt)}</td>
          <td class="report-row-status">${p.status === 'not-tested' ? t('Ikke testet') : statusLabel(p.status)}</td>
        </tr>`).join('')}</tbody>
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
  $('testGroupsBtn').addEventListener('click', () => {
    refreshCatalog();
    testGroupsUi.open();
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
  $('standaloneBtn').addEventListener('click', () => openStandalone());
  $('exportCatalogBtn').addEventListener('click', () => {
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
      if (localStorage.getItem(CATALOG_KEY) !== null && !window.confirm(t('Erstat den gemte testplan med den importerede?'))) return;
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
    preview.innerHTML = data.outputs.length ? renderActionList({title:'Anleggsnavn', ...data}) : '';
    message.hidden = data.outputs.length > 0;
    message.textContent = t('Ingen udgangstags i testplanen.');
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
    if (!activeProjectReport && !$('actions').classList.contains('active')) renderReport();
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
function renderAll(){renderExtraLimits();validateProfile();renderSimulator();renderSequence();renderReport();translateDom(document.body)}
document.querySelectorAll('.nav-item').forEach(button=>button.addEventListener('click',()=>showView(button.dataset.view)));
addTranslations(catalogTranslations);
bindReport();
bindLanguage();
populateForms();
bindForms();
bindSimulator();
bindSequence();
bindInstall();
bindCatalog();
bindActionList();
renderAll();
showView('catalog');
