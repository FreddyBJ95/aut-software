const cleanText = value => typeof value === 'string' ? value.trim() : '';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

export function actionsFromCatalog(catalog) {
  const inputs = new Map();
  const outputsByTag = new Map();
  const outputsById = new Map();
  const sourcesByLink = new Map();

  for (const entry of catalog.tags) {
    if (entry.kind === 'input') inputs.set(entry.id, entry.tag);
    if (entry.kind !== 'output') continue;
    const key = entry.tag.trim().toLowerCase();
    if (!outputsByTag.has(key)) {
      outputsByTag.set(key, {
        tag: entry.tag,
        description: cleanText(entry.description),
        sheet: cleanText(entry.sheet),
        references: new Set()
      });
    }
    outputsById.set(entry.id, outputsByTag.get(key));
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
    const output = outputsById.get(outputId);
    if (!input || !output) continue;
    const sources = sourcesByLink.get(id);
    if (sources) {
      for (const source of sources) output.references.add(`${input} · ${source}`);
    } else {
      output.references.add(input);
    }
  }

  return Array.from(outputsByTag.values(), output => ({ ...output, references: Array.from(output.references) }));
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

function renderOutput({ tag, description, references = [] }) {
  return `<article class="action-output">
  <h3 class="action-output-title"><strong>${escape(tag)}</strong>${description ? ` <span>– ${escape(description)}</span>` : ''}</h3>
  ${references.length ? `<p class="action-reference">Referanser: ${references.map(escape).join(', ')}</p>` : ''}
  <table class="action-table" aria-label="Aksjoner for ${escape(tag)}">
    <thead><tr>${actionHeaders.map(header => `<th scope="col">${header}</th>`).join('')}</tr></thead>
    <tbody>
      <tr class="action-signature-row"><th scope="row">(Signatur)</th>${'<td class="action-signature"></td>'.repeat(6)}</tr>
      <tr class="action-note-row"><th scope="row">Anmerkning</th><td class="action-note" colspan="6"></td></tr>
    </tbody>
  </table>
</article>`;
}

export function renderActionList({ title, outputs, clarifications = [] }) {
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
  ${group.length ? group.map(renderOutput).join('\n') : '<p>Ingen utganger i testplanen.</p>'}
</section>`;
  });

  return `<article class="action-list" lang="nb" data-no-translate>
  <h1 class="action-list-title">${escape(title)}</h1>
  ${sections.join('\n')}
  ${clarifications.length ? `<section class="action-clarifications">
    <h2>Avklaringer</h2>
    <ul>${clarifications.map(note => `<li>${escape(note)}</li>`).join('')}</ul>
  </section>` : ''}
</article>`;
}
