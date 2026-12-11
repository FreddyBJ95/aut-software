import assert from 'node:assert/strict';
import test from 'node:test';
import { actionsFromCatalog, renderActionList } from '../action-list.js';

test('collects each link in both directions with unique sources and keeps unlinked tags', () => {
  const catalog = {
    tags: [
      { id: 'o1', kind: 'output', tag: 'UZV01', description: 'Ventil' },
      { id: 'i1', kind: 'input', tag: 'TZH01' },
      { id: 'i2', kind: 'input', tag: 'GZL01' },
      { id: 'o2', kind: 'output', tag: 'TZH01', sheet: '49627/01' },
      { id: 'o3', kind: 'output', tag: 'TCV03' },
      { id: 'i3', kind: 'input', tag: 'PT-ONLY' }
    ],
    links: [
      { id: 'l3', inputId: 'i1', outputId: 'o2' },
      { id: 'l2', inputId: 'i2', outputId: 'o1' },
      { id: 'l1', inputId: 'i1', outputId: 'o1' }
    ],
    sequences: [
      { linkId: 'l1', project: { matrixSource: { sheet: '49629', symbol: 'X²' } } },
      { linkId: 'l1', project: { matrixSource: { sheet: '49629', symbol: 'X²' } } },
      { linkId: 'l1', project: { matrixSource: { sheet: '49627/01', symbol: 'L' } } }
    ]
  };
  const sources = ['49629 · X²', '49627/01 · L'];
  assert.deepEqual(actionsFromCatalog(catalog), {
    inputs: [
      { tag: 'TZH01', description: '', outputs: [{ tag: 'TZH01', sources: [] }, { tag: 'UZV01', sources }] },
      { tag: 'GZL01', description: '', outputs: [{ tag: 'UZV01', sources: [] }] },
      { tag: 'PT-ONLY', description: '', outputs: [] }
    ],
    outputs: [
      { tag: 'UZV01', description: 'Ventil', sheet: '', inputs: [{ tag: 'GZL01', sources: [] }, { tag: 'TZH01', sources }] },
      { tag: 'TZH01', description: '', sheet: '49627/01', inputs: [{ tag: 'TZH01', sources: [] }] },
      { tag: 'TCV03', description: '', sheet: '', inputs: [] }
    ]
  });
});

test('prints a separate blank signature table for every input and output tag', () => {
  const html = renderActionList({
    title: 'Aksjonsliste <TFS>',
    inputs: [
      { tag: 'PT&01', description: '<Trykk>', outputs: [{tag:'UZV&01', sources:['49629 · X²']}] },
      { tag: 'PT02' }
    ],
    outputs: [
      { tag: 'UZV&01', description: '<Ventil>', inputs: [{tag:'PT&01', sources:['49629 · X²']}], references: ['PT01 < 1'] },
      { tag: 'EZ02', sheet: '49627/01', references: [] }
    ],
    clarifications: ['Bekreft "X"']
  });
  assert.match(html, /Aksjonsliste &lt;TFS&gt;/);
  assert.match(html, /<strong>UZV&amp;01<\/strong> <span>– &lt;Ventil&gt;<\/span>/);
  assert.match(html, /<b>Kildemerknad<\/b> PT01 &lt; 1/);
  assert.match(html, /<b>Tilknyttede innganger<\/b> <b>PT&amp;01<\/b> \(49629 · X²\)/);
  assert.match(html, /<h2 class="action-section-title" id="actionInputs">Innganger<\/h2>[\s\S]*?<h2 class="action-section-title">Utganger<\/h2>/);
  assert.match(html, /Utganger fra matrise 49627\/01/);
  assert.match(html, /Bekreft &quot;X&quot;/);
  const [inputSection, outputSection] = html.split('<div id="actionOutputs"');
  assert.match(inputSection, /<strong>PT&amp;01<\/strong> <span>– &lt;Trykk&gt;<\/span>/);
  assert.match(inputSection, /<b>Tilknyttede utganger<\/b> <b>UZV&amp;01<\/b> \(49629 · X²\)/);
  assert.match(inputSection, /<b>Tilknyttede utganger<\/b> —/);
  assert.deepEqual([...inputSection.matchAll(/aria-label="Aksjoner for ([^"]+)"/g)].map(match => match[1]), ['PT&amp;01', 'PT02']);
  assert.deepEqual([...outputSection.matchAll(/aria-label="Aksjoner for ([^"]+)"/g)].map(match => match[1]), ['UZV&amp;01', 'EZ02']);
  const tables = [...html.matchAll(/<table class="action-table"[^>]*>([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 4);
  for (const [, table] of tables) {
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)].map(match => match[1]);
    assert.equal(rows.length, 3);
    assert.deepEqual([...rows[0].matchAll(/<th scope="col">(.*?)<\/th>/g)].map(match => match[1]), [
      'Aksjoner', 'Testobjekt tilbakestilt', 'Verifiser normal funksjon',
      'Satt tilbake til normal posisjon', 'Overbroing fjernet', '', ''
    ]);
    assert.match(rows[1], /<th scope="row">\(Signatur\)<\/th>/);
    assert.equal([...rows[1].matchAll(/<td class="action-signature"><\/td>/g)].length, 6);
    assert.match(rows[2], /<th scope="row">Anmerkning<\/th><td class="action-note" colspan="6"><\/td>/);
  }
});
