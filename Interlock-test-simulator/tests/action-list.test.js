import assert from 'node:assert/strict';
import test from 'node:test';
import { actionsFromCatalog, renderActionList } from '../action-list.js';

test('collects linked inputs and unique matrix references per output in catalog order', () => {
  const catalog = {
    tags: [
      { id: 'o1', kind: 'output', tag: 'UZV01', description: 'Ventil' },
      { id: 'i1', kind: 'input', tag: 'TZH01' },
      { id: 'i2', kind: 'input', tag: 'GZL01' },
      { id: 'o2', kind: 'output', tag: 'EZ02', sheet: '49627/01' },
      { id: 'o3', kind: 'output', tag: 'TCV03' }
    ],
    links: [
      { id: 'l1', inputId: 'i1', outputId: 'o1' },
      { id: 'l2', inputId: 'i2', outputId: 'o1' },
      { id: 'l3', inputId: 'i1', outputId: 'o2' }
    ],
    sequences: [
      { linkId: 'l1', project: { matrixSource: { sheet: '49629', symbol: 'X²' } } },
      { linkId: 'l1', project: { matrixSource: { sheet: '49629', symbol: 'X²' } } },
      { linkId: 'l1', project: { matrixSource: { sheet: '49627/01', symbol: 'L' } } }
    ]
  };
  assert.deepEqual(actionsFromCatalog(catalog), [
    { tag: 'UZV01', description: 'Ventil', sheet: '', references: ['TZH01 · 49629 · X²', 'TZH01 · 49627/01 · L', 'GZL01'] },
    { tag: 'EZ02', description: '', sheet: '49627/01', references: ['TZH01'] },
    { tag: 'TCV03', description: '', sheet: '', references: [] }
  ]);
});

test('formats per-output signature tables and escapes all supplied text', () => {
  const html = renderActionList({
    title: 'Aksjonsliste <TFS>',
    outputs: [
      { tag: 'UZV&01', description: '<Ventil>', references: ['PT01 < 1'] },
      { tag: 'EZ02', sheet: '49627/01', references: [] }
    ],
    clarifications: ['Bekreft "X"']
  });
  assert.match(html, /Aksjonsliste &lt;TFS&gt;/);
  assert.match(html, /<strong>UZV&amp;01<\/strong> <span>– &lt;Ventil&gt;<\/span>/);
  assert.match(html, /Referanser: PT01 &lt; 1/);
  assert.match(html, /Utganger fra matrise 49627\/01/);
  assert.match(html, /Bekreft &quot;X&quot;/);
  const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)];
  assert.equal(tables.length, 2);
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
