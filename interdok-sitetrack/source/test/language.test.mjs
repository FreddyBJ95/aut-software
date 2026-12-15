import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolveLanguage, t, hasTranslation } from '../i18n.js';

test('Norwegian devices default to Bokmål, with an explicit per-device override', () => {
  for (const locale of ['no', 'no-NO', 'nn-NO', 'nb', 'nb-NO', 'NB_no']) {
    assert.equal(resolveLanguage('system', locale), 'nb');
    assert.equal(resolveLanguage('da', locale), 'da');
  }
  for (const locale of [undefined, 'en', 'da-DK', 'de-DE', 'not-norwegian']) {
    assert.equal(resolveLanguage('system',locale),'da');
    assert.equal(resolveLanguage('nb',locale),'nb');
  }
});

test('Bokmål includes reports, editing, drawings, QR, merging and trash without changing Danish', () => {
  const samples = {
    'Rundgange':'Runder', 'Nyt tag':'Ny tagg', 'Gem ændringer':'Lagre endringer',
    'Udskriv / PDF':'Skriv ut / PDF', 'Søjle ':'Søyle ', ' billeder':' bilder',
    'Tegneværktøj':'Tegneverktøy', 'Scan QR-kode':'Skann QR-kode',
    'Brug modtaget version':'Bruk mottatt versjon', 'Gendan':'Gjenopprett',
    'Slet projekt':'Slett prosjekt', ' af ':' av '
  };
  for (const [source,translation] of Object.entries(samples)) {
    assert.equal(t(source,'da'),source);
    assert.equal(t(source,'nb'),translation);
  }
  const tag = 'TEST-' + crypto.randomUUID();
  assert.equal(t(tag,'nb'), tag);
});

test('each translated runtime literal has a catalogue entry and preserves surrounding spaces', async () => {
  let count = 0;
  for (const file of ['app.js','report.js','sharing.js','wifi.js','drawing.js','team.js','photos.js']) {
    const source = await readFile(new URL('../'+file,import.meta.url),'utf8');
    for (const [,text] of source.matchAll(/\bt\('([^']+)'\)/g)) {
      const local = t(text,'nb');
      assert(hasTranslation(text),text);
      assert.equal(local.trimStart().length < local.length,text.trimStart().length < text.length,text);
      assert.equal(local.trimEnd().length < local.length,text.trimEnd().length < text.length,text);
      count++;
    }
  }
  assert(count > 200);
});
