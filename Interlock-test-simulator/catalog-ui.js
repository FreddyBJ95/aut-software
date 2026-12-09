import {
  addTag, addLink, findTag, linkById, linksForTag, sequenceById, sequencesForLink
} from './catalog.js';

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
  'Kladde': ['Kladd', 'Draft'],
  'Klar til test': ['Klar til test', 'Ready to test'],
  'I gang': ['Pågår', 'In progress'],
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
  'Kunne ikke åbne sekvensen.': ['Kunne ikke åpne sekvensen.', 'Could not open the sequence.']
};

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

const errorLabels = {
  'invalid-tag': 'Indtast et tag.',
  'duplicate-tag': 'Tagget findes allerede som denne type.',
  'invalid-link': 'Vælg et tag af den anden type.',
  'invalid-sequence': 'Giv sekvensen et navn.'
};

export function mountCatalog({root, getCatalog, updateCatalog, createSequence, openSequence, translate}) {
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
  let query = '';
  let selectedTagId;
  let selectedSequenceId;
  let screen = 'tags';
  let editor;
  let announcement = '';

  function renderTags(catalog) {
    const phrase = query.trim().toLocaleLowerCase();
    const matches = catalog.tags.filter(tag =>
      (filter === 'all' || filter === tag.kind) &&
      `${tag.tag} ${tag.description}`.toLocaleLowerCase().includes(phrase)
    ).sort((a, b) => collator.compare(a.tag, b.tag));
    const countDisplay = find('.catalog-tag-count');
    countDisplay.textContent = matches.length === catalog.tags.length
      ? String(matches.length) : `${matches.length} / ${catalog.tags.length}`;
    countDisplay.setAttribute('aria-label', translate('{count} viste tags', {count:matches.length}));
    find('.catalog-tag-list').innerHTML = matches.map(tag => {
      const count = linksForTag(catalog, tag.id).length;
      return `<button type="button" class="catalog-row" data-catalog-action="pick-tag" data-id="${escape(tag.id)}" aria-pressed="${tag.id === selectedTagId}">
        <span class="catalog-row-text"><strong class="catalog-tag-code">${escape(tag.tag)}</strong><small>${label(kindLabel(tag.kind))}${tag.description ? ' · ' + escape(tag.description) : ''}</small></span>
        <span class="catalog-count" aria-label="${label('Koblinger')}: ${count}">${count}</span>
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

  function renderTagEditor() {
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
      'Opret tag', editor.id);
  }

  function sequenceStatus(sequence) {
    const points = sequence.project.points;
    if (points.length === 0) return ['Kladde', 'draft'];
    if (points.some(point => point.status === 'failed')) return ['Fejlet', 'failed'];
    if (points.every(point => point.status === 'passed')) return ['Bestået', 'passed'];
    if (points.some(point => point.status === 'passed')) return ['I gang', 'running'];
    return ['Klar til test', 'ready'];
  }

  function badge([text, status]) {
    return `<span class="catalog-badge catalog-badge-${status}">${label(text)}</span>`;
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
    return `<section class="catalog-relation">
      <header class="catalog-link-heading">
        <div class="catalog-counterpart">
          <h3 class="catalog-tag-code">${escape(other.tag)}</h3>
          ${other.description ? `<p class="catalog-hint">${escape(other.description)}</p>` : ''}
        </div>
        <div class="catalog-actions catalog-link-actions">
          ${actionButton(reverseLabel, 'reverse-tag', {id:other.id, accessibleName:translate(reverseLabel) + ' ' + other.tag})}
          ${activeEditor ? '' : actionButton('Ny sekvens', 'new-sequence', {id:link.id})}
        </div>
      </header>
      <div class="catalog-sequence-list">${sequences.map(sequence => `
        <button type="button" class="catalog-row" data-catalog-action="pick-sequence" data-id="${escape(sequence.id)}" aria-pressed="${sequence.id === selectedSequenceId}">
          <span class="catalog-row-text">${escape(sequence.name)}</span>
          ${badge(sequenceStatus(sequence))}
        </button>`).join('') || hint('Ingen sekvenser oprettet.')}</div>
      ${activeEditor ? form('sequence', `<label>${label('Sekvensnavn')}<input name="name" required autocomplete="off"></label>`, 'Opret sekvens', link.id) : ''}
    </section>`;
  }

  function renderRelations(catalog, tag) {
    if (!tag) return `<div class="catalog-scroll catalog-link-list" data-catalog-scroll="links">${hint('Vælg en indgang eller udgang.')}</div>`;
    const isInput = tag.kind === 'input';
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
      ${add}
    </div>
    <div class="catalog-scroll catalog-link-list" data-catalog-scroll="links">${relations.map(link => relationGroup(catalog, link, isInput)).join('') || hint('Tagget har ingen koblinger.')}</div>`;
  }

  function renderDetail(catalog, selected) {
    if (!selected) return `<div class="catalog-scroll catalog-point-results">${hint('Vælg en sekvens under en kobling.')}</div>`;
    const link = linkById(catalog, selected.linkId);
    const points = selected.project.points;
    const done = points.filter(point => point.status !== 'not-tested').length;
    const progress = escape(translate('{done} af {total} testpunkter registreret', {done, total:points.length}));
    return `<div class="catalog-detail-overview">
      ${path(catalog, link)}
      <div class="catalog-detail-heading">
        <h3>${escape(selected.name)}</h3>
        ${badge(sequenceStatus(selected))}
      </div>
      <div class="catalog-actions">
        ${points.length ? actionButton('Åbn testsekvens', 'open-test', {id:selected.id, primary:true}) : ''}
        ${actionButton('Åbn opsætning', 'open-setup', {id:selected.id, primary:points.length === 0})}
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
            <span>${point.focusLevel ? escape(point.focusLevel) + ' · ' : ''}${label(point.label)}</span>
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
    }
    selectedTagId = id;
    screen = 'links';
    editor = undefined;
  }

  function render() {
    const previous = find('.catalog-grid')?.dataset;
    const scrollPositions = new Map([...root.querySelectorAll('[data-catalog-scroll]')].map(
      pane => [pane.dataset.catalogScroll, pane.scrollTop]
    ));
    const catalog = getCatalog();
    const tag = findTag(catalog, selectedTagId);
    const selected = sequenceById(catalog, selectedSequenceId);
    const sequence = selected && linksForTag(catalog, selectedTagId).some(link => link.id === selected.linkId)
      ? selected : undefined;
    if (!tag) screen = 'tags';
    else if (!sequence && screen === 'detail') screen = 'links';

    root.innerHTML = `<div class="catalog-grid" data-catalog-screen="${screen}"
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
        </div>
        <div class="catalog-tag-editor">${renderTagEditor()}</div>
        <div class="catalog-scroll catalog-tag-list" data-catalog-scroll="tags"></div>
      </section>
      <section class="catalog-pane catalog-links" aria-labelledby="catalog-links-heading">
        <header class="catalog-pane-bar">
          <div class="catalog-compact">${actionButton('Til tags', 'back-tags')}</div>
          ${heading('catalog-links-heading', 'Koblinger og sekvenser')}
        </header>
        ${renderRelations(catalog, tag)}
      </section>
      <section class="catalog-pane catalog-detail" aria-labelledby="catalog-detail-heading">
        <header class="catalog-pane-bar">
          <div class="catalog-compact">${actionButton('Til koblinger', 'back-links')}</div>
          ${heading('catalog-detail-heading', 'Testsekvens')}
        </header>
        ${renderDetail(catalog, sequence)}
      </section>
    </div><p class="sr-only" role="status" aria-live="polite">${announcement ? label(announcement) : ''}</p>`;
    renderTags(catalog);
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

  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const catalog = getCatalog();
    const {catalogFilter, catalogAction: action, id} = button.dataset;
    if (catalogFilter) {
      filter = catalogFilter;
      root.querySelectorAll('[data-catalog-filter]').forEach(control => {
        control.setAttribute('aria-pressed', String(control.dataset.catalogFilter === filter));
      });
      renderTags(catalog);
      find('.catalog-tag-list').scrollTop = 0;
      return;
    }
    announcement = '';
    switch (action) {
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

  return {render};
}
