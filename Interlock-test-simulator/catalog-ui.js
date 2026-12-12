import {
  addTag, addLink, findTag, linkById, linksForTag, sequenceById, sequencesForLink,
  orderedInputTags, nextOpenTag, tagTestFor, tagTestProgress, addGroup, assignGroup, moveGroup, moveGroupTag
} from './catalog.js';
import { buildCatalogStatus, catalogStatusLabels, sequenceProgress } from './catalog-status.js';

export const catalogTranslations = {
  'Tagoversigt': ['Taggoversikt', 'Tag catalog'],
  'Søg efter tag eller beskrivelse': ['Søk etter tagg eller beskrivelse', 'Search by tag or description'],
  'Tagtype': ['Taggtype', 'Tag type'],
  '{count} viste tags': ['{count} viste tagger', '{count} tags shown'],
  'Alle': ['Alle', 'All'],
  'Indgang': ['Inngang', 'Input'],
  'Indgange': ['Innganger', 'Inputs'],
  'Udgang': ['Utgang', 'Output'],
  'Udgange': ['Utganger', 'Outputs'],
  'Ny indgang': ['Ny inngang', 'New input'],
  'Ny udgang': ['Ny utgang', 'New output'],
  'Kom i gang med testplanen': ['Kom i gang med testplanen', 'Get started with the test plan'],
  'Opret en indgang med instrumentets tag.': ['Opprett en inngang med instrumentets tagg.', 'Create an input with the instrument tag.'],
  'Opret en udgang, og kobl den til indgangen.': ['Opprett en utgang og koble den til inngangen.', 'Create an output and link it to the input.'],
  'Opret en testsekvens for koblingen.': ['Opprett en testsekvens for koblingen.', 'Create a test sequence for the link.'],
  'Opret indgang': ['Opprett inngang', 'Create input'],
  'Ingen tags endnu.': ['Ingen tagger ennå.', 'No tags yet.'],
  'Ingen tags matcher søgningen.': ['Ingen tagger samsvarer med søket.', 'No tags match your search.'],
  'Koblinger og sekvenser': ['Koblinger og sekvenser', 'Links and sequences'],
  'Til tags': ['Til tagger', 'Back to tags'],
  'Til koblinger': ['Til koblinger', 'Back to links'],
  'Vælg en indgang eller udgang.': ['Velg en inngang eller utgang.', 'Select an input or output.'],
  'Tagget har ingen koblinger.': ['Taggen har ingen koblinger.', 'This tag has no links.'],
  'Ingen sekvenser oprettet.': ['Ingen sekvenser opprettet.', 'No sequences created.'],
  'Ingen testpunkter endnu.': ['Ingen testpunkter ennå.', 'No test points yet.'],
  'Testpunkter': ['Testpunkter', 'Test points'],
  'Vælg en sekvens under en kobling.': ['Velg en sekvens under en kobling.', 'Select a sequence under a link.'],
  'Kobl udgang': ['Koble utgang', 'Link output'],
  'Kobl indgang': ['Koble inngang', 'Link input'],
  'Vælg udgang': ['Velg utgang', 'Select output'],
  'Vælg indgang': ['Velg inngang', 'Select input'],
  'Opret først et tag af den anden type.': ['Opprett først en tagg av den andre typen.', 'Create a tag of the opposite type first.'],
  'Alle tags af den anden type er allerede koblet.': ['Alle tagger av den andre typen er allerede koblet.', 'All tags of the opposite type are already linked.'],
  'Se indgang': ['Se inngang', 'View input'],
  'Se udgang': ['Se utgang', 'View output'],
  'Ny sekvens': ['Ny sekvens', 'New sequence'],
  'Sekvensnavn': ['Sekvensnavn', 'Sequence name'],
  'Opret sekvens': ['Opprett sekvens', 'Create sequence'],
  'Opret tag': ['Opprett tagg', 'Create tag'],
  'Annullér': ['Avbryt', 'Cancel'],
  'Åbn opsætning': ['Åpne oppsett', 'Open setup'],
  'Åbn testsekvens': ['Åpne testsekvens', 'Open test sequence'],
  'Ikke startet': ['Ikke startet', 'Not started'],
  'I gang': ['Pågår', 'In progress'],
  'Sekvensstatus': ['Sekvensstatus', 'Sequence status'],
  'Sekvensstatus for hele testplanen': ['Sekvensstatus for hele testplanen', 'Sequence status for the whole test plan'],
  '{done} af {total} sekvenser testet': ['{done} av {total} sekvenser testet', '{done} of {total} sequences tested'],
  '{status} · 1 sekvens': ['{status} · 1 sekvens', '{status} · 1 sequence'],
  '{status} · {count} sekvenser': ['{status} · {count} sekvenser', '{status} · {count} sequences'],
  'Til tagoversigt': ['Til taggoversikt', 'Back to tag catalog'],
  'Ingen sekvenser har denne status.': ['Ingen sekvenser har denne statusen.', 'No sequences have this status.'],
  '1 kobling': ['1 kobling', '1 link'],
  '{count} koblinger': ['{count} koblinger', '{count} links'],
  '{done} af {total} testpunkter registreret': ['{done} av {total} testpunkter registrert', '{done} of {total} test points recorded'],
  'Koblinger': ['Koblinger', 'Links'],
  'Indtast et tag.': ['Skriv inn en tagg.', 'Enter a tag.'],
  'Tagget findes allerede som denne type.': ['Taggen finnes allerede som denne typen.', 'That tag already exists with this type.'],
  'Vælg et tag af den anden type.': ['Velg en tagg av den andre typen.', 'Select a tag of the opposite type.'],
  'Giv sekvensen et navn.': ['Gi sekvensen et navn.', 'Enter a name for the sequence.'],
  'Kunne ikke gemme ændringen.': ['Kunne ikke lagre endringen.', 'Could not save the change.'],
  'Tag oprettet.': ['Tagg opprettet.', 'Tag created.'],
  'Kobling oprettet.': ['Kobling opprettet.', 'Link created.'],
  'Sekvens oprettet.': ['Sekvens opprettet.', 'Sequence created.'],
  'Kunne ikke åbne sekvensen.': ['Kunne ikke åpne sekvensen.', 'Could not open the sequence.'],
  'Testgrupper': ['Testgrupper', 'Test groups'],
  'Testgruppe': ['Testgruppe', 'Test group'],
  'Alle grupper': ['Alle grupper', 'All groups'],
  'Uden gruppe': ['Uten gruppe', 'Ungrouped'],
  'Testrækkefølge': ['Testrekkefølge', 'Test order'],
  'Gruppenavn': ['Gruppenavn', 'Group name'],
  'Opret gruppe': ['Opprett gruppe', 'Create group'],
  'Vis gruppe': ['Vis gruppe', 'View group'],
  'Fordel indgangstags': ['Fordel inngangstagger', 'Assign input tags'],
  'Flyt valgte tags': ['Flytt valgte tagger', 'Move selected tags'],
  'Flyt valgte tags ({count})': ['Flytt valgte tagger ({count})', 'Move selected tags ({count})'],
  'Flyt op': ['Flytt opp', 'Move up'],
  'Flyt ned': ['Flytt ned', 'Move down'],
  'Næste åbne tag': ['Neste åpne tagg', 'Next open tag'],
  'Ingen grupper endnu.': ['Ingen grupper ennå.', 'No groups yet.'],
  'Ingen indgangstags matcher.': ['Ingen inngangstagger samsvarer.', 'No matching input tags.'],
  'Gruppe oprettet.': ['Gruppe opprettet.', 'Group created.'],
  'Gruppenavnet findes allerede.': ['Gruppenavnet finnes allerede.', 'That group name already exists.'],
  'Tags flyttet.': ['Taggene er flyttet.', 'Tags moved.'],
  'Rækkefølgen er gemt.': ['Rekkefølgen er lagret.', 'Order saved.'],
  '{done} af {total} tags afsluttet': ['{done} av {total} tagger avsluttet', '{done} of {total} tags closed'],
  'Afsluttet': ['Avsluttet', 'Closed'],
  'Gem og afslut tagtest': ['Lagre og avslutt taggtest', 'Save and close tag test'],
  'Genåbn test': ['Åpne testen igjen', 'Reopen test'],
  'Åbn tagrapport': ['Åpne taggrapport', 'Open tag report'],
  'Tagrapport': ['Taggrapport', 'Tag report'],
  'Rapporthistorik': ['Rapporthistorikk', 'Report history'],
  'Til tag i testplanen': ['Til tagg i testplanen', 'Back to tag in test plan'],
  'Version {version}': ['Versjon {version}', 'Version {version}'],
  '{done} af {total} testpunkter på tværs af {sequences} sekvenser': [
    '{done} av {total} testpunkter på tvers av {sequences} sekvenser', '{done} of {total} test points across {sequences} sequences'
  ],
  '{tag} har {remaining} utestede testpunkter og {drafts} sekvenser uden testpunkter. Vil du gemme rapporten og afslutte tagtesten?': [
    '{tag} har {remaining} utestede testpunkter og {drafts} sekvenser uten testpunkter. Vil du lagre rapporten og avslutte taggtesten?',
    '{tag} has {remaining} untested points and {drafts} sequences without test points. Save the report and close the tag test?'
  ],
  'Tagtesten er afsluttet.': ['Taggtesten er avsluttet.', 'The tag test is closed.'],
  'Tagtesten er genåbnet.': ['Taggtesten er åpnet igjen.', 'The tag test has been reopened.'],
  'Genåbn tagtesten for at redigere den.': ['Åpne taggtesten igjen for å redigere.', 'Reopen the tag test to edit it.'],
  'Opret mindst ét testpunkt før afslutning.': ['Opprett minst ett testpunkt før avslutning.', 'Create at least one test point before closing.'],
  'Tagrapporten findes ikke i den gemte testplan.': ['Taggrapporten finnes ikke i den lagrede testplanen.', 'The saved test plan does not contain this tag report.'],
  'Gemt {date}': ['Lagret {date}', 'Saved {date}'],
  'Utestede punkter': ['Utestede punkter', 'Untested points'],
  'Sekvenser uden testpunkter': ['Sekvenser uten testpunkter', 'Sequences without test points'],
  'Test ikke fuldt gennemført': ['Test ikke fullført', 'Test not fully completed'],
  'Luk': ['Lukk', 'Close']
};

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const errorLabels = {
  'invalid-tag': 'Indtast et tag.',
  'duplicate-tag': 'Tagget findes allerede som denne type.',
  'invalid-link': 'Vælg et tag af den anden type.',
  'invalid-sequence': 'Giv sekvensen et navn.',
  'tag-test-closed': 'Genåbn tagtesten for at redigere den.'
};

const groupsOf = catalog => catalog.groups ?? [];
const decodeGroup = value => value === '' ? undefined : value === 'ungrouped' ? null : value.slice(6);
const encodeGroup = id => id === undefined ? '' : id === null ? 'ungrouped' : 'group:' + id;

function groupOptions(catalog, selected, translate, includeAll) {
  const options = groupsOf(catalog).map(group => [encodeGroup(group.id), group.name]);
  options.push(['ungrouped', translate('Uden gruppe')]);
  if (includeAll) options.unshift(['', translate('Alle grupper')]);
  return options.map(([value, name]) =>
    `<option value="${escape(value)}"${value === selected ? ' selected' : ''}>${escape(name)}</option>`).join('');
}

export function mountCatalog({root, getCatalog, updateCatalog, createSequence, openSequence, openTagReport, toggleTagTest,
  openGroups, importCatalog, formatDate, translate}) {
  const label = key => escape(translate(key));
  const find = selector => root.querySelector(selector);
  const kindLabel = kind => kind === 'input' ? 'Indgang' : 'Udgang';
  const actionButton = (text, action, {id, primary = false, accessibleName} = {}) => {
    const classes = 'button ' + (primary ? 'button-primary' : 'button-ghost');
    const idAttribute = id ? ` data-id="${escape(id)}"` : '';
    const nameAttribute = accessibleName ? ` aria-label="${escape(accessibleName)}"` : '';
    return `<button type="button" class="${classes}" data-catalog-action="${action}"${idAttribute}${nameAttribute}>${label(text)}</button>`;
  };
  const hint = key => `<p class="catalog-hint">${label(key)}</p>`;
  const heading = (id, key) => `<h2 id="${id}" tabindex="-1">${label(key)}</h2>`;
  const rowSelector = (action, id) => `[data-catalog-action="${action}"][data-id="${CSS.escape(id)}"]`;
  const filters = [['all', 'Alle'], ['input', 'Indgange'], ['output', 'Udgange']];
  const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});

  let filter = 'all';
  let groupFilter = '';
  let query = '';
  let selectedTagId;
  let selectedSequenceId;
  let screen = 'tags';
  let statusFilter;
  let editor;
  let announcement = '';
  const nextTagForView = catalog => nextOpenTag(catalog, decodeGroup(groupFilter)) ?? nextOpenTag(catalog);

  function renderTags(catalog, progress = buildCatalogStatus(catalog)) {
    const phrase = query.trim().toLocaleLowerCase();
    const grouped = groupFilter ? orderedInputTags(catalog, decodeGroup(groupFilter)) : catalog.tags;
    const matches = grouped.filter(tag =>
      (filter === 'all' || filter === tag.kind) &&
      `${tag.tag} ${tag.description}`.toLocaleLowerCase().includes(phrase)
    );
    if (!groupFilter) matches.sort((a, b) => collator.compare(a.tag, b.tag));
    const countDisplay = find('.catalog-tag-count');
    countDisplay.textContent = matches.length === catalog.tags.length
      ? String(matches.length) : `${matches.length} / ${catalog.tags.length}`;
    countDisplay.setAttribute('aria-label', translate('{count} viste tags', {count:matches.length}));
    find('.catalog-tag-list').innerHTML = matches.map(tag => {
      const { linkCount, status } = progress.byTag.get(tag.id);
      const linkCountLabel = translate(linkCount === 1 ? '1 kobling' : '{count} koblinger', {count:linkCount});
      const typePath = tag.kind === 'input' ? 'M2 8h9m-3-3 3 3-3 3M14 3v10' : 'M2 3v10M5 8h9m-3-3 3 3-3 3';
      const closed = tag.kind === 'input' && tagTestFor(catalog, tag.id).closed;
      const details = [closed ? label('Afsluttet') : '', escape(tag.description)].filter(Boolean).join(' · ');
      return `<button type="button" class="catalog-row" data-catalog-action="pick-tag" data-id="${escape(tag.id)}" aria-pressed="${tag.id === selectedTagId}">
        <svg class="catalog-tag-icon" viewBox="0 0 16 16" role="img" aria-label="${label(kindLabel(tag.kind))}"><path d="${typePath}"/></svg>
        <span class="catalog-row-text"><strong class="catalog-tag-code">${escape(tag.tag)}</strong>${details ? `<small>${details}</small>` : ''}</span>
        <span class="catalog-row-end">${badge([catalogStatusLabels[status], status])}
          <small class="catalog-count">${escape(linkCountLabel)}</small>
        </span>
      </button>`;
    }).join('') || hint(catalog.tags.length ? 'Ingen tags matcher søgningen.' : 'Ingen tags endnu.');
  }

  function form(type, fields, submit, id) {
    return `<form class="catalog-form" data-catalog-form="${type}" data-id="${escape(id)}">
      ${fields}
      <p class="catalog-error" role="alert" hidden></p>
      <div class="catalog-actions">
        <button type="submit" class="button button-primary">${label(submit)}</button>
        ${actionButton('Annullér', 'cancel')}
      </div>
    </form>`;
  }

  function renderTagEditor(empty = false) {
    if (editor?.type !== 'tag') {
      return `<div class="catalog-actions">
        ${actionButton('Ny indgang', 'new-tag', {id:'input', primary:true})}
        ${actionButton('Ny udgang', 'new-tag', {id:'output'})}
      </div>`;
    }
    const key = editor.id === 'input' ? 'Ny indgang' : 'Ny udgang';
    return `<h3>${label(key)}</h3>` + form('tag',
      `<label>${label('Tag')}<input name="tag" required autocomplete="off"></label>
       <label>${label('Beskrivelse')} <small>${label('valgfrit')}</small><input name="description" autocomplete="off"></label>`,
      empty ? 'Opret indgang' : 'Opret tag', editor.id);
  }

  function sequenceStatus(sequence) {
    const { status } = sequenceProgress(sequence);
    return [catalogStatusLabels[status], status];
  }

  function badge([text, status]) {
    return `<span class="catalog-badge catalog-badge-${status}">${label(text)}</span>`;
  }

  function reportButton(report, text = 'Åbn tagrapport') {
    return actionButton(text, 'open-tag-report', {id:report.id});
  }

  function tagWorkflow(catalog, tagId) {
    const {closed, reports} = tagTestFor(catalog, tagId);
    const progress = tagTestProgress(catalog, tagId);
    const latest = reports.at(-1);
    if (!progress.total && !latest) return '';
    return `<div class="tag-catalog-workflow">
      <p class="catalog-hint">${closed ? badge(['Afsluttet','closed']) : reports.length || progress.done ? badge(['I gang','running']) : ''}
        ${escape(translate('{done} af {total} testpunkter på tværs af {sequences} sekvenser', progress))}</p>
      <div class="catalog-actions">
        ${actionButton(closed ? 'Genåbn test' : 'Gem og afslut tagtest', 'toggle-tag-test', {id:tagId, primary:!closed})}
        ${latest ? reportButton(latest) : ''}
      </div>
      ${reports.length > 1 ? `<details class="tag-report-history"><summary>${label('Rapporthistorik')}</summary>
        <ul>${reports.slice().reverse().map(report => `<li><button type="button" class="button button-ghost" data-catalog-action="open-tag-report" data-id="${escape(report.id)}">${escape(translate('Version {version}', report))} · ${escape(formatDate(report.finishedAt))}</button></li>`).join('')}</ul>
      </details>` : ''}
      <p class="catalog-error" role="alert" data-tag-workflow-error hidden></p>
    </div>`;
  }

  function path(catalog, link) {
    return `<p class="catalog-path"><b class="catalog-tag-code">${escape(findTag(catalog, link.inputId).tag)}</b>
      <span class="catalog-path-arrow">→</span><b class="catalog-tag-code">${escape(findTag(catalog, link.outputId).tag)}</b></p>`;
  }

  function relationGroup(catalog, link, isInput) {
    const other = findTag(catalog, isInput ? link.outputId : link.inputId);
    const sequences = sequencesForLink(catalog, link.id);
    const activeEditor = editor?.type === 'sequence' && editor.id === link.id;
    const reverseLabel = isInput ? 'Se udgang' : 'Se indgang';
    const {closed, reports} = tagTestFor(catalog, link.inputId);
    const latest = reports.at(-1);
    return `<section class="catalog-relation">
      <header class="catalog-link-heading">
        <div class="catalog-counterpart">
          <h3 class="catalog-tag-code">${escape(other.tag)}</h3>
          ${other.description ? `<p class="catalog-hint">${escape(other.description)}</p>` : ''}
        </div>
        <div class="catalog-actions catalog-link-actions">
          ${actionButton(reverseLabel, 'reverse-tag', {id:other.id, accessibleName:translate(reverseLabel) + ' ' + other.tag})}
          ${activeEditor || closed ? '' : actionButton('Ny sekvens', 'new-sequence', {id:link.id})}
          ${!isInput && latest ? reportButton(latest) : ''}
        </div>
      </header>
      <div class="catalog-sequence-list">${sequences.map(sequence => `
        <button type="button" class="catalog-row" data-catalog-action="pick-sequence" data-id="${escape(sequence.id)}" aria-pressed="${sequence.id === selectedSequenceId}">
          <span class="catalog-row-text">${escape(sequence.name)}</span>
          ${badge(sequenceStatus(sequence))}
        </button>`).join('') || hint('Ingen sekvenser oprettet.')}</div>
      ${activeEditor && !closed ? form('sequence', `<label>${label('Sekvensnavn')}<input name="name" required autocomplete="off"></label>`, 'Opret sekvens', link.id) : ''}
    </section>`;
  }

  function renderRelations(catalog, tag) {
    const isInput = tag.kind === 'input';
    const closed = isInput && tagTestFor(catalog, tag.id).closed;
    const relations = linksForTag(catalog, tag.id);
    const opposite = catalog.tags.filter(item => item.kind !== tag.kind);
    const linked = new Set(relations.map(link => isInput ? link.outputId : link.inputId));
    const available = opposite.filter(item => !linked.has(item.id))
      .sort((a, b) => collator.compare(a.tag, b.tag));
    const createLabel = isInput ? 'Kobl udgang' : 'Kobl indgang';
    let add;
    if (editor?.type !== 'link') {
      add = actionButton(createLabel, 'new-link', {id:tag.id});
    } else if (available.length === 0) {
      add = hint(opposite.length ? 'Alle tags af den anden type er allerede koblet.' : 'Opret først et tag af den anden type.') +
        `<div>${actionButton('Annullér', 'cancel')}</div>`;
    } else {
      const choose = isInput ? 'Vælg udgang' : 'Vælg indgang';
      const options = available.map(item =>
        `<option value="${escape(item.id)}">${escape(item.tag)}${item.description ? ' · ' + escape(item.description) : ''}</option>`
      ).join('');
      add = form('link', `<label>${label(choose)}<select name="other" required>
        <option value="" disabled selected>${label(choose)}</option>${options}
        </select></label>`, createLabel, tag.id);
    }
    return `<div class="catalog-selected">
      <header class="catalog-relation-heading">
        <p class="catalog-hint">${label(kindLabel(tag.kind))}</p>
        <h3 class="catalog-tag-code">${escape(tag.tag)}</h3>
        ${tag.description ? `<p class="catalog-hint">${escape(tag.description)}</p>` : ''}
      </header>
      ${closed ? '' : add}
      ${isInput ? tagWorkflow(catalog, tag.id) : ''}
    </div>
    <div class="catalog-scroll catalog-link-list" data-catalog-scroll="links">${relations.map(link => relationGroup(catalog, link, isInput)).join('') || hint('Tagget har ingen koblinger.')}</div>`;
  }

  function renderDetail(catalog, selected) {
    const link = linkById(catalog, selected.linkId);
    const points = selected.project.points;
    const {closed, reports} = tagTestFor(catalog, link.inputId);
    const done = points.filter(point => point.status !== 'not-tested').length;
    const progress = escape(translate('{done} af {total} testpunkter registreret', {done, total:points.length}));
    return `<div class="catalog-detail-overview">
      ${path(catalog, link)}
      <div class="catalog-detail-heading">
        <h3>${escape(selected.name)}</h3>
        ${badge(sequenceStatus(selected))}
      </div>
      <div class="catalog-actions">
        ${closed ? badge(['Afsluttet','closed']) : points.length ? actionButton('Åbn testsekvens', 'open-test', {id:selected.id, primary:true}) : ''}
        ${closed ? (reports.length ? reportButton(reports.at(-1)) : '') : actionButton('Åbn opsætning', 'open-setup', {id:selected.id, primary:points.length === 0})}
      </div>
      <p class="catalog-error" role="alert" data-catalog-open-error hidden></p>
    </div>
    ${points.length ? `<div class="catalog-point-heading">
      <h3 id="catalog-points-heading">${label('Testpunkter')}</h3>
      <p class="catalog-hint" id="catalog-progress-label">${progress}</p>
      <progress aria-labelledby="catalog-progress-label" value="${done}" max="${points.length}"></progress>
    </div>
    <div class="catalog-scroll catalog-point-results" data-catalog-scroll="points" role="region" aria-labelledby="catalog-points-heading" tabindex="0">
      <ol class="catalog-point-list">${points.map(point => `
        <li>
          <div class="catalog-point-row">
            <span>${point.focusLevel ? escape(point.focusLevel) + ' · ' : ''}${label(point.valueCheck && point.label === 'Value check' ? 'Målepunkt' : point.label)}</span>
            ${badge(point.status === 'passed' ? ['Bestået', 'passed'] : point.status === 'failed' ? ['Fejlet', 'failed'] : ['Ikke testet', 'draft'])}
          </div>
        </li>`).join('')}</ol>
    </div>` : `<div class="catalog-scroll catalog-point-results">${hint('Ingen testpunkter endnu.')}</div>`}`;
  }

  function selectTag(catalog, id, reverse = false) {
    const tag = findTag(catalog, id);
    if (!tag) return;
    const sequence = sequenceById(catalog, selectedSequenceId);
    if (!sequence || !linksForTag(catalog, id).some(link => link.id === sequence.linkId)) {
      selectedSequenceId = undefined;
    }
    if (reverse) {
      query = '';
      filter = tag.kind;
      groupFilter = '';
    }
    selectedTagId = id;
    screen = 'links';
    statusFilter = undefined;
    editor = undefined;
  }

  function renderEmpty() {
    return `<section class="catalog-start" aria-labelledby="catalog-start-heading">
      ${heading('catalog-start-heading', 'Kom i gang med testplanen')}
      <ol>
        <li>${label('Opret en indgang med instrumentets tag.')}</li>
        <li>${label('Opret en udgang, og kobl den til indgangen.')}</li>
        <li>${label('Opret en testsekvens for koblingen.')}</li>
      </ol>
      ${editor?.type === 'tag' ? renderTagEditor(true) : `<div class="catalog-actions">
        ${actionButton('Opret indgang', 'new-tag', {id:'input', primary:true})}
        ${actionButton('Importér testplan', 'import-catalog')}
      </div>`}
    </section>`;
  }

  function renderStatusSummary(progress) {
    return `<section class="catalog-status-summary" aria-labelledby="catalog-status-heading">
      <div class="catalog-status-overview">
        <h2 id="catalog-status-heading">${label('Sekvensstatus for hele testplanen')}</h2>
        <p>${escape(translate('{done} af {total} sekvenser testet', progress))}</p>
      </div>
      <div class="catalog-status-categories" role="group" aria-label="${label('Sekvensstatus')}">
        ${Object.entries(catalogStatusLabels).map(([key, text]) => `<button type="button" class="catalog-status-category"
          data-catalog-action="show-status" data-id="${key}" aria-pressed="${statusFilter === key}">
          ${badge([text, key])}<b>${progress.byStatus[key].length}</b>
        </button>`).join('')}
      </div>
    </section>`;
  }

  function renderStatusList(entries) {
    const title = translate(entries.length === 1 ? '{status} · 1 sekvens' : '{status} · {count} sekvenser',
      {status:translate(catalogStatusLabels[statusFilter]), count:entries.length});
    const tag = ({ tag, description }) => `<b class="catalog-tag-code">${escape(tag)}</b>${description ? `<small>${escape(description)}</small>` : ''}`;
    return `<section class="catalog-status-list" aria-labelledby="catalog-status-list-heading">
      <div class="catalog-status-list-bar">
        <h2 id="catalog-status-list-heading" tabindex="-1">${escape(title)}</h2>
        <div class="catalog-actions">${actionButton('Til tagoversigt', 'back-from-status')}
          ${entries.length ? actionButton('Udskriv / PDF', 'print-status', {primary:true}) : ''}</div>
      </div>
      ${entries.length ? `<div class="catalog-scroll catalog-status-table-wrap" data-catalog-scroll="status">
        <table class="catalog-status-table" aria-labelledby="catalog-status-list-heading">
          <thead><tr><th scope="col">${label('Indgang')}</th><th scope="col">${label('Udgang')}</th>
            <th scope="col">${label('Testsekvens')}</th><th scope="col">${label('Testpunkter')}</th></tr></thead>
          <tbody>${entries.map(({ sequence, input, output, done, total }) => `<tr>
            <td>${tag(input)}</td><td>${tag(output)}</td>
            <td><button type="button" class="catalog-status-sequence" data-catalog-action="pick-status-sequence" data-id="${escape(sequence.id)}">${escape(sequence.name)}</button></td>
            <td aria-label="${escape(translate('{done} af {total} testpunkter registreret', {done,total}))}">${done} / ${total}</td>
          </tr>`).join('')}</tbody>
        </table>
      </div>` : hint('Ingen sekvenser har denne status.')}
    </section>`;
  }

  function render() {
    const previous = find('.catalog-grid')?.dataset;
    const scrollPositions = new Map([...root.querySelectorAll('[data-catalog-scroll]')].map(
      pane => [pane.dataset.catalogScroll, pane.scrollTop]
    ));
    const catalog = getCatalog();
    if (!catalog.tags.length) {
      statusFilter = undefined;
      if (editor?.type !== 'tag' || editor.id !== 'input') editor = undefined;
    }
    document.body.classList.toggle('print-catalog-status', Boolean(statusFilter));
    if (!catalog.tags.length) {
      root.innerHTML = renderEmpty();
      return;
    }
    const progress = buildCatalogStatus(catalog);
    const statusSummary = renderStatusSummary(progress);
    if (statusFilter) {
      root.innerHTML = statusSummary + renderStatusList(progress.byStatus[statusFilter]);
      return;
    }
    if (groupFilter.startsWith('group:') && !groupsOf(catalog).some(group => group.id === decodeGroup(groupFilter))) groupFilter = '';
    const tag = findTag(catalog, selectedTagId);
    const selected = sequenceById(catalog, selectedSequenceId);
    const sequence = selected && linksForTag(catalog, selectedTagId).some(link => link.id === selected.linkId)
      ? selected : undefined;
    if (!tag) screen = 'tags';
    else if (!sequence && screen === 'detail') screen = 'links';

    root.innerHTML = statusSummary + `<div class="catalog-grid" data-catalog-screen="${screen}"
      data-catalog-panes="${sequence ? 3 : tag ? 2 : 1}"
      data-tag-id="${escape(tag?.id)}" data-sequence-id="${escape(sequence?.id)}">
      <section class="catalog-pane catalog-tags" aria-labelledby="catalog-tags-heading">
        <header class="catalog-pane-bar">
          ${heading('catalog-tags-heading', 'Tagoversigt')}
          <span class="catalog-tag-count"></span>
        </header>
        <div class="catalog-tag-controls">
          <label class="catalog-search"><span class="sr-only">${label('Søg efter tag eller beskrivelse')}</span>
            <input type="search" value="${escape(query)}" placeholder="${label('Søg efter tag eller beskrivelse')}" autocomplete="off">
          </label>
          <div class="catalog-segments" role="group" aria-label="${label('Tagtype')}">
            ${filters.map(([key, text]) => `<button type="button" data-catalog-filter="${key}" aria-pressed="${filter === key}">${label(text)}</button>`).join('')}
          </div>
          ${catalog.tags.some(tag => tag.kind === 'input') ? `<div class="catalog-group-controls">
            ${groupsOf(catalog).length ? `<label><span class="sr-only">${label('Testgruppe')}</span><select data-group-filter>${groupOptions(catalog, groupFilter, translate, true)}</select></label>` : ''}
            ${actionButton('Testgrupper', 'open-groups')}
            <button type="button" class="button button-ghost" data-catalog-action="next-tag" ${nextTagForView(catalog) ? '' : 'disabled'}>${label('Næste åbne tag')}</button>
          </div>` : ''}
        </div>
        <div class="catalog-tag-editor">${renderTagEditor()}</div>
        <div class="catalog-scroll catalog-tag-list" data-catalog-scroll="tags"></div>
      </section>
      ${tag ? `<section class="catalog-pane catalog-links" aria-labelledby="catalog-links-heading">
        <header class="catalog-pane-bar">
          <div class="catalog-compact">${actionButton('Til tags', 'back-tags')}</div>
          ${heading('catalog-links-heading', 'Koblinger og sekvenser')}
        </header>
        ${renderRelations(catalog, tag)}
      </section>` : ''}
      ${sequence ? `<section class="catalog-pane catalog-detail" aria-labelledby="catalog-detail-heading">
        <header class="catalog-pane-bar">
          <div class="catalog-compact">${actionButton('Til koblinger', 'back-links')}</div>
          ${heading('catalog-detail-heading', 'Testsekvens')}
        </header>
        ${renderDetail(catalog, sequence)}
      </section>` : ''}
    </div><p class="sr-only" role="status" aria-live="polite">${announcement ? label(announcement) : ''}</p>`;
    renderTags(catalog, progress);
    if (previous?.tagId !== (tag?.id ?? '')) scrollPositions.delete('links');
    if (previous?.sequenceId !== (sequence?.id ?? '')) scrollPositions.delete('points');
    root.querySelectorAll('[data-catalog-scroll]').forEach(pane => {
      pane.scrollTop = scrollPositions.get(pane.dataset.catalogScroll) ?? 0;
    });
  }

  function renderAndFocus(selector) {
    render();
    if (selector) find(selector)?.focus();
  }

  function previewRow(action, id, headingId) {
    render();
    const row = find(rowSelector(action, id));
    if (row?.getClientRects().length) row.focus({preventScroll:true});
    else find(headingId)?.focus();
  }

  function showError(location, key) {
    const error = location.querySelector('.catalog-error');
    error.hidden = false;
    error.textContent = translate(key);
  }

  root.addEventListener('input', event => {
    if (!event.target.matches('.catalog-search input')) return;
    query = event.target.value;
    renderTags(getCatalog());
    find('.catalog-tag-list').scrollTop = 0;
  });

  function setGroup(id) {
    groupFilter = encodeGroup(id);
    query = '';
    filter = id === undefined ? 'all' : 'input';
    selectedTagId = undefined;
    selectedSequenceId = undefined;
    statusFilter = undefined;
    renderAndFocus('[data-group-filter]');
    const tags = find('.catalog-tag-list');
    if (tags) tags.scrollTop = 0;
  }

  function showTag(id) {
    selectTag(getCatalog(), id, true);
    renderAndFocus('#catalog-links-heading');
  }

  root.addEventListener('change', event => {
    if (event.target.matches('[data-group-filter]')) setGroup(decodeGroup(event.target.value));
  });

  root.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const catalog = getCatalog();
    const {catalogFilter, catalogAction: action, id} = button.dataset;
    if (catalogFilter) {
      filter = catalogFilter;
      if (groupFilter && filter !== 'input') {
        groupFilter = '';
        renderAndFocus(`[data-catalog-filter="${catalogFilter}"]`);
        return;
      }
      root.querySelectorAll('[data-catalog-filter]').forEach(control => {
        control.setAttribute('aria-pressed', String(control.dataset.catalogFilter === filter));
      });
      renderTags(catalog);
      find('.catalog-tag-list').scrollTop = 0;
      return;
    }
    announcement = '';
    switch (action) {
      case 'import-catalog':
        importCatalog();
        break;
      case 'open-groups':
        openGroups();
        break;
      case 'show-status':
        if (!Object.hasOwn(catalogStatusLabels, id)) break;
        statusFilter = id;
        renderAndFocus('#catalog-status-list-heading');
        break;
      case 'back-from-status': {
        const previousStatus = statusFilter;
        statusFilter = undefined;
        renderAndFocus(rowSelector('show-status', previousStatus));
        break;
      }
      case 'print-status':
        window.print();
        break;
      case 'pick-status-sequence': {
        const sequence = sequenceById(catalog, id);
        if (!sequence) break;
        selectTag(catalog, linkById(catalog, sequence.linkId).inputId, true);
        selectedSequenceId = id;
        screen = 'detail';
        renderAndFocus('#catalog-detail-heading');
        break;
      }
      case 'next-tag': {
        const tag = nextTagForView(catalog);
        if (tag) {
          filter = 'input';
          query = '';
          if (groupFilter) groupFilter = encodeGroup(groupsOf(catalog).find(group => group.tagIds.includes(tag.id))?.id ?? null);
          selectTag(catalog, tag.id);
          renderAndFocus('#catalog-links-heading');
          const row = find(rowSelector('pick-tag', tag.id));
          if (row?.getClientRects().length) row.scrollIntoView({block:'nearest'});
        }
        break;
      }
      case 'toggle-tag-test':
        if (await toggleTagTest(id) === 'reopened') renderAndFocus('#catalog-links-heading');
        break;
      case 'open-tag-report':
        openTagReport(id);
        break;
      case 'pick-tag':
        selectTag(catalog, id);
        previewRow(action, id, '#catalog-links-heading');
        break;
      case 'reverse-tag': {
        selectTag(catalog, id, true);
        renderAndFocus('#catalog-links-heading');
        const activeTag = find(rowSelector('pick-tag', id));
        if (activeTag?.getClientRects().length) activeTag.scrollIntoView({block:'nearest'});
        const activeSequence = find('[data-catalog-action="pick-sequence"][aria-pressed="true"]');
        activeSequence?.scrollIntoView({block:'nearest'});
        break;
      }
      case 'pick-sequence':
        selectedSequenceId = id;
        screen = 'detail';
        editor = undefined;
        previewRow(action, id, '#catalog-detail-heading');
        break;
      case 'back-tags':
      case 'back-links':
        screen = action === 'back-tags' ? 'tags' : 'links';
        editor = undefined;
        renderAndFocus(screen === 'tags' ? '.catalog-search input' : '#catalog-links-heading');
        break;
      case 'new-tag':
      case 'new-link':
      case 'new-sequence':
        editor = {type:action.slice(4), id};
        screen = editor.type === 'tag' ? 'tags' : 'links';
        renderAndFocus('[data-catalog-form] input, [data-catalog-form] select, [data-catalog-action="cancel"]');
        break;
      case 'cancel': {
        const {type, id: editorId} = editor;
        editor = undefined;
        render();
        [...root.querySelectorAll(`[data-catalog-action="new-${type}"]`)]
          .find(control => control.dataset.id === editorId)?.focus();
        break;
      }
      case 'open-setup':
      case 'open-test':
        try {
          openSequence(id, action === 'open-setup' ? 'instruments' : 'sequence');
        } catch {
          showError(find('.catalog-detail'), 'Kunne ikke åbne sekvensen.');
        }
        break;
    }
  });

  root.addEventListener('submit', event => {
    const form = event.target;
    const {catalogForm: type, id} = form.dataset;
    if (!type) return;
    event.preventDefault();
    const values = new FormData(form);
    const value = name => String(values.get(name) ?? '').trim();
    let focus = '#catalog-links-heading';
    try {
      switch (type) {
        case 'tag': {
          const tag = {id:crypto.randomUUID(), kind:id, tag:value('tag'), description:value('description')};
          updateCatalog(catalog => addTag(catalog, tag));
          query = '';
          if (filter !== 'all') filter = id;
          selectTag(getCatalog(), tag.id);
          announcement = 'Tag oprettet.';
          break;
        }
        case 'link': {
          const [inputId, outputId] = findTag(getCatalog(), id).kind === 'input'
            ? [id, value('other')] : [value('other'), id];
          updateCatalog(catalog => addLink(catalog, {id:crypto.randomUUID(), inputId, outputId}));
          announcement = 'Kobling oprettet.';
          break;
        }
        case 'sequence': {
          const name = value('name');
          if (!name) {
            showError(form, 'Giv sekvensen et navn.');
            return;
          }
          const result = createSequence({linkId:id, name});
          selectedSequenceId = typeof result === 'string' ? result : result?.id;
          screen = 'detail';
          focus = '#catalog-detail-heading';
          announcement = 'Sekvens oprettet.';
          break;
        }
      }
    } catch (error) {
      showError(form, errorLabels[error?.code] || 'Kunne ikke gemme ændringen.');
      return;
    }
    editor = undefined;
    renderAndFocus(focus);
  });

  return {render, setGroup, showTag};
}

export function mountTestGroups({dialog, getCatalog, updateCatalog, onChange, showGroup, translate}) {
  const label = key => escape(translate(key));
  const find = selector => dialog.querySelector(selector);
  const search = find('#groupTagSearch');
  const destination = find('#groupDestination');
  const selection = new Set();
  const collator = new Intl.Collator(undefined, {numeric:true, sensitivity:'base'});
  const sortedInputs = catalog => catalog.tags.filter(tag => tag.kind === 'input')
    .sort((a, b) => collator.compare(a.tag, b.tag));
  const feedback = key => { find('#groupFeedback').textContent = key ? translate(key) : ''; };

  function moveButtons(kind, id, name, position, count) {
    const directions = [
      ['up', '↑', 'Flyt op', position === 0],
      ['down', '↓', 'Flyt ned', position === count - 1]
    ];
    return `<div class="group-move-buttons">${directions.map(([direction, arrow, key, disabled]) =>
      `<button type="button" class="button button-ghost group-move-button" data-group-command="${kind}-${direction}"
        data-id="${escape(id)}" aria-label="${escape(translate(key) + ' ' + name)}"${disabled ? ' disabled' : ''}>
        <span aria-hidden="true">${arrow}</span>
      </button>`).join('')}</div>`;
  }

  function updateAssignButton() {
    const button = find('#assignGroupBtn');
    button.disabled = selection.size === 0;
    button.textContent = selection.size
      ? translate('Flyt valgte tags ({count})', {count:selection.size})
      : translate('Flyt valgte tags');
  }

  function renderMembers(catalog) {
    const phrase = search.value.trim().toLocaleLowerCase();
    const groupNames = new Map(groupsOf(catalog).flatMap(group => group.tagIds.map(id => [id, group.name])));
    const matches = sortedInputs(catalog).filter(tag => `${tag.tag} ${tag.description}`.toLocaleLowerCase().includes(phrase));
    find('#groupTagList').innerHTML = matches.map(tag => `<label class="group-member">
      <input type="checkbox" name="assignmentTag" value="${escape(tag.id)}"${selection.has(tag.id) ? ' checked' : ''}>
      <span><b class="catalog-tag-code">${escape(tag.tag)}</b>${tag.description ? `<small>${escape(tag.description)}</small>` : ''}</span>
      <small>${escape(groupNames.get(tag.id) ?? translate('Uden gruppe'))}</small>
    </label>`).join('') || `<p>${label('Ingen indgangstags matcher.')}</p>`;
    updateAssignButton();
  }

  function renderOrder(catalog) {
    const list = find('#groupOrderList');
    const open = new Set([...list.querySelectorAll('details[open]')].map(item => item.dataset.id));
    const groups = groupsOf(catalog);
    list.innerHTML = groups.map((group, index) => {
      const tags = orderedInputTags(catalog, group.id);
      const done = tags.filter(tag => tagTestFor(catalog, tag.id).closed).length;
      return `<li><div class="group-order-entry">
        <span><b>${escape(group.name)}</b><small>${escape(translate('{done} af {total} tags afsluttet', {done, total:tags.length}))}</small></span>
        <div class="group-order-actions">
          <button type="button" class="button button-ghost" data-group-command="show-group" data-id="${escape(group.id)}"
            aria-label="${escape(translate('Vis gruppe') + ' ' + group.name)}">${label('Vis gruppe')}</button>
          ${moveButtons('group', group.id, group.name, index, groups.length)}
        </div>
      </div>
      ${tags.length ? `<details data-id="${escape(group.id)}"${open.has(group.id) ? ' open' : ''}>
        <summary>${label('Indgange')}</summary>
        <ol>${tags.map((tag, position) => `<li><div class="group-tag-order-row">
          <span class="catalog-tag-code">${escape(tag.tag)}</span>
          ${moveButtons('tag', tag.id, tag.tag, position, tags.length)}
        </div></li>`).join('')}</ol>
      </details>` : ''}</li>`;
    }).join('');
    const empty = find('#groupOrderEmpty');
    empty.hidden = groups.length > 0;
  }

  function render() {
    const catalog = getCatalog();
    const selectedGroup = destination.value;
    destination.innerHTML = groupOptions(catalog, selectedGroup, translate, false);
    renderOrder(catalog);
    renderMembers(catalog);
  }

  function change(transform, success) {
    try {
      updateCatalog(transform);
      onChange();
      render();
      feedback(success);
      return true;
    } catch (error) {
      feedback(error.code === 'duplicate-group' ? 'Gruppenavnet findes allerede.' : 'Kunne ikke gemme ændringen.');
      return false;
    }
  }

  search.addEventListener('input', () => renderMembers(getCatalog()));
  find('#groupTagList').addEventListener('change', event => {
    const input = event.target;
    if (!input.matches('[name="assignmentTag"]')) return;
    if (input.checked) selection.add(input.value);
    else selection.delete(input.value);
    updateAssignButton();
  });

  find('#groupCreateForm').addEventListener('submit', event => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get('name').trim();
    const id = crypto.randomUUID();
    if (name && change(catalog => addGroup(catalog, {id, name}), 'Gruppe oprettet.')) {
      form.reset();
      destination.value = encodeGroup(id);
    }
  });

  find('#groupAssignForm').addEventListener('submit', event => {
    event.preventDefault();
    if (!selection.size) return;
    const id = decodeGroup(destination.value) ?? null;
    if (change(catalog => assignGroup(catalog, sortedInputs(catalog).filter(tag => selection.has(tag.id)).map(tag => tag.id), id), 'Tags flyttet.')) {
      selection.clear();
      renderMembers(getCatalog());
    }
  });

  dialog.addEventListener('click', event => {
    const control = event.target.closest('[data-group-command]');
    if (!control) return;
    const {groupCommand: action, id} = control.dataset;
    if (action === 'show-group') {
      dialog.close();
      showGroup(id);
      return;
    }
    const isGroup = action.startsWith('group-');
    const move = isGroup ? moveGroup : moveGroupTag;
    if (change(catalog => move(catalog, id, action.endsWith('-up') ? -1 : 1), 'Rækkefølgen er gemt.')) {
      const controls = [...dialog.querySelectorAll('.group-move-button:not(:disabled)')]
        .filter(button => button.dataset.id === id && button.dataset.groupCommand.startsWith(isGroup ? 'group-' : 'tag-'));
      (controls.find(button => button.dataset.groupCommand === action) ?? controls[0])?.focus();
    }
  });

  return {
    render,
    open() {
      selection.clear();
      search.value = '';
      feedback('');
      render();
      dialog.showModal();
    }
  };
}
