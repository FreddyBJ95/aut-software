const cleanText = value => typeof value === 'string' ? value.trim() : '';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

export function actionsFromCatalog(catalog) {
  const inputs = new Map();
  const outputs = new Map();
  const sourcesByLink = new Map();

  for (const entry of catalog.tags) {
    const tag = entry.tag;
    const description = cleanText(entry.description);
    if (entry.kind === 'input') {
      inputs.set(entry.id, { tag, description, outputs: [] });
    } else if (entry.kind === 'output') {
      outputs.set(entry.id, { tag, description, sheet: cleanText(entry.sheet), inputs: [] });
    }
  }

  for (const sequence of catalog.sequences) {
    const source = sequence.project?.matrixSource;
    const reference = [cleanText(source?.sheet), cleanText(source?.symbol)].filter(Boolean).join(' · ');
    if (!reference) continue;
    if (!sourcesByLink.has(sequence.linkId)) sourcesByLink.set(sequence.linkId, new Set());
    sourcesByLink.get(sequence.linkId).add(reference);
  }

  for (const { id, inputId, outputId } of catalog.links) {
    const input = inputs.get(inputId);
    const output = outputs.get(outputId);
    if (!input || !output) continue;
    const sources = Array.from(sourcesByLink.get(id) ?? []);
    input.outputs.push({ tag: output.tag, sources });
    output.inputs.push({ tag: input.tag, sources: [...sources] });
  }

  return { inputs: Array.from(inputs.values()), outputs: Array.from(outputs.values()) };
}

const actionHeaders = [
  'Aksjoner',
  'Testobjekt tilbakestilt',
  'Verifiser normal funksjon',
  'Satt tilbake til normal posisjon',
  'Overbroing fjernet',
  '',
  ''
];

function renderConnections(connections) {
  return connections.map(({tag, sources = []}) =>
    `<b>${escape(tag)}</b>${sources.length ? ` (${sources.map(escape).join(', ')})` : ''}`
  ).join(', ') || '—';
}

function renderInputs(inputs) {
  return `<section class="action-section action-input-section" aria-labelledby="actionInputs">
  <h2 class="action-section-title" id="actionInputs">Innganger</h2>
  ${inputs.length
    ? inputs.map(input => renderTagActions(input, 'Tilknyttede utganger', input.outputs)).join('\n')
    : '<p>Ingen innganger i testplanen.</p>'}
</section>`;
}

function renderTagActions({ tag, description, references = [] }, connectionLabel, connections = []) {
  const actionColumns = actionHeaders.length - 1;
  return `<article class="action-tag">
  <h3 class="action-tag-title"><strong>${escape(tag)}</strong>${description ? ` <span>– ${escape(description)}</span>` : ''}</h3>
  <p class="action-reference"><b>${connectionLabel}</b> ${renderConnections(connections)}</p>
  ${references.length ? `<p class="action-reference"><b>Kildemerknad</b> ${references.map(escape).join(', ')}</p>` : ''}
  <table class="action-table" aria-label="Aksjoner for ${escape(tag)}">
    <thead><tr>${actionHeaders.map(header => `<th scope="col">${header}</th>`).join('')}</tr></thead>
    <tbody>
      <tr class="action-signature-row"><th scope="row">(Signatur)</th>${'<td class="action-signature"></td>'.repeat(actionColumns)}</tr>
      <tr class="action-note-row"><th scope="row">Anmerkning</th><td class="action-note" colspan="${actionColumns}"></td></tr>
    </tbody>
  </table>
</article>`;
}

export function renderActionList({ title, inputs = [], outputs, clarifications = [] }) {
  const groups = new Map([['', []]]);
  for (const output of outputs) {
    const sheet = cleanText(output.sheet);
    if (!groups.has(sheet)) groups.set(sheet, []);
    groups.get(sheet).push(output);
  }

  const sections = Array.from(groups, ([sheet, group]) => {
    if (!group.length && outputs.length) return '';
    const heading = sheet ? `Utganger fra matrise ${escape(sheet)}` : 'Utganger';
    return `<section class="action-section">
  <h2 class="action-section-title">${heading}</h2>
  ${group.length
    ? group.map(output => renderTagActions(output, 'Tilknyttede innganger', output.inputs)).join('\n')
    : '<p>Ingen utganger i testplanen.</p>'}
</section>`;
  });

  return `<article class="action-list" lang="nb" data-no-translate>
  <h1 class="action-list-title">${escape(title)}</h1>
  <nav class="action-jump" aria-label="Aksjonslisten">
    <a href="#actionInputs">Innganger</a>
    <a href="#actionOutputs">Utganger</a>
  </nav>
  ${renderInputs(inputs)}
  <div id="actionOutputs" class="action-output-sections${inputs.length && outputs.length ? ' action-output-print-start' : ''}">
    ${sections.join('\n')}
  </div>
  ${clarifications.length ? `<section class="action-clarifications">
    <h2>Avklaringer</h2>
    <ul>${clarifications.map(note => `<li>${escape(note)}</li>`).join('')}</ul>
  </section>` : ''}
</article>`;
}
