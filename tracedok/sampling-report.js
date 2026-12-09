(() => {
  'use strict';

  const empty = '—';
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
  const present = value => value != null && String(value).trim() !== '';
  const field = value => present(value) ? escape(value) : empty;

  function render(doc) {
    const core = window.SamplingCore;
    const norwegian = doc.reportLang === 'nb';
    const t = (da, nb) => norwegian ? nb : da;
    const sampling = doc.sampling;
    const transmitters = sampling.transmitters;
    const samples = sampling.samples;
    const linkedReferences = transmitters.some(tx => present(sampling.adjustments[tx.id]?.referenceTransmitterId));
    const numeric = value => present(value) && core.display(value) !== empty;
    const validInput = value => window.MeasureCore.parseNumber(value) !== null;
    const measured = (value, signed = false) => numeric(value) ? escape(core.display(value, signed)) : empty;
    const withUnit = (value, signed = false) => numeric(value) ? measured(value, signed) + ' pH' : empty;
    const statuses = {
      pass: t('Inden for tolerance', 'Innenfor toleranse'),
      fail: t('Uden for tolerance', 'Utenfor toleranse'),
      missing: t('Ufuldstændig', 'Ufullstendig'),
      unrated: t('Ikke vurderet', 'Ikke vurdert')
    };
    const decisions = {
      pending: t('Afventer beslutning', 'Avventer beslutning'),
      adjusted: t('Justeret', 'Justert'),
      unchanged: t('Indstilling bevaret', 'Innstilling beholdt')
    };

    function status(value) {
      const key = Object.hasOwn(statuses, value) ? value : 'missing';
      return '<span class="mdr-status mdr-' + key + '">' + statuses[key] + '</span>';
    }

    function definition(label, valueHtml) {
      return '<div class="mdr-field"><dt>' + escape(label) + '</dt><dd>' + valueHtml + '</dd></div>';
    }

    function section(title, content, className = '') {
      return '<section class="mdr-section ' + className + '"><h3>' + escape(title) + '</h3>' + content + '</section>';
    }

    function note(title, value) {
      return present(value) ? section(title, '<p class="mdr-note">' + escape(value) + '</p>') : '';
    }

    function dateTime(value) {
      if (!present(value)) return empty;
      const parts = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(value);
      if (!parts) return field(value);
      return parts[3] + '.' + parts[2] + '.' + parts[1]
        + (parts[4] ? ' ' + parts[4] + '.' + parts[5] + (parts[6] ? '.' + parts[6] : '') : '');
    }

    function sampleName(sample) {
      return present(sample.label) ? field(sample.label) : 'Prøve ' + (samples.findIndex(item => item.id === sample.id) + 1);
    }

    function transmitterName(tx, index) {
      return present(tx.tag) ? field(tx.tag) : 'Transmitter ' + (index + 1);
    }

    function signedRule(label, sign, value) {
      return '<p><strong>' + escape(label) + '</strong> ' + sign + ' (' + measured(value, true) + ' pH)</p>';
    }

    function sampleReport(sample) {
      const times = definition(t('Prøveudtagning i tanken', 'Prøvetaking i tanken'), dateTime(sample.tankAt))
        + definition('Måling i laboratoriet', dateTime(sample.labAt));
      const temperatures = doc.includeTemperature === false ? '' : [
        ['Temperatur i tanken', sample.tankTemp],
        ['Temperatur i laboratoriet', sample.labTemp]
      ].filter(([, value]) => present(value)).map(([label, value]) =>
        definition(label, measured(value) + (numeric(value) ? ' °C' : ''))).join('');
      const headings = [
        'Transmitter',
        t('Aflæst i tank', 'Avlest i tank'),
        'Forventet i lab.',
        'Målt i lab.',
        linkedReferences ? t('Mål fra lab.', 'Mål fra lab.') : t('Målværdi i tank', 'Målverdi i tank'),
        t('Afvigelse', 'Avvik'),
        'Vurdering'
      ];
      const rows = transmitters.map((tx, index) => {
        const values = core.comparison(sample, tx.id, doc);
        const cells = [measured(sample.readings[tx.id]), measured(values.expected), measured(sample.labReading),
          measured(values.target), measured(values.error, true)];
        return '<tr><th scope="row">' + transmitterName(tx, index) + '</th>'
          + cells.map(value => '<td class="mdr-num">' + value + '</td>').join('')
          + '<td>' + status(values.status) + '</td></tr>';
      }).join('');
      const sampleNote = present(sample.note)
        ? '<p class="mdr-note mds-sample-note">' + escape(sample.note) + '</p>' : '';
      return '<section class="mds-sample"><header class="mds-sample-heading"><h4>' + sampleName(sample)
        + '</h4><span>' + t('Alle værdier i pH', 'Alle verdier i pH') + '</span></header>'
        + '<dl class="mdr-grid mdr-compact mds-timing">' + times + temperatures + '</dl>'
        + '<div class="mds-table-wrap"><table class="mdr-table mds-measurements"><thead><tr>'
        + headings.map(label => '<th scope="col">' + escape(label) + '</th>').join('')
        + '</tr></thead><tbody>' + (rows || '<tr><td colspan="7">'
          + t('Ingen transmittere registreret', 'Ingen transmittere registrert') + '</td></tr>')
        + '</tbody></table></div>' + sampleNote + '</section>';
    }

    function adjustmentNarrative(tx, entry, result, index) {
      const sentences = [];
      const sample = result.sample;
      const name = transmitterName(tx, index);
      const linked = present(entry.referenceTransmitterId);
      if (linked) {
        const source = result.referenceTransmitter;
        if (source) {
          const sourceName = transmitterName(source, transmitters.findIndex(item => item.id === source.id));
          const sourceEntry = sampling.adjustments[source.id] || {};
          sentences.push(t('Den valgte reference for ', 'Den valgte referansen for ') + name + ' er ' + sourceName + '.');
          if (result.sourceReady && numeric(result.referenceAfter) && numeric(result.target)) {
            sentences.push(t('Referencens registrerede slutaflæsning er ', 'Referansens registrerte sluttavlesning er ')
              + withUnit(result.referenceAfter)
              + (present(sourceEntry.at) ? t(', registreret ', ', registrert ') + dateTime(sourceEntry.at) : '') + '.');
            sentences.push(t('Denne aflæsning bruges direkte som målværdi for ', 'Denne avlesningen brukes direkte som målverdi for ')
              + name + '.');
          } else {
            sentences.push(t('Referencens registrering er ufuldstændig. Målværdien afventer en afsluttet reference med gyldig efteraflæsning.',
              'Referansens registrering er ufullstendig. Målverdien avventer en avsluttet referanse med gyldig etteravlesning.'));
          }
        } else {
          sentences.push(t('Den valgte referencetransmitter mangler i registreringen.', 'Den valgte referansetransmitteren mangler i registreringen.'));
        }
        if (sample) {
          sentences.push(t('Den bagvedliggende laboratorieprøve er ', 'Den underliggende laboratorieprøven er ') + sampleName(sample) + '.');
        }
      } else if (!sample) {
        sentences.push(t('Prøvegrundlaget til beslutningen mangler.', 'Prøvegrunnlaget for beslutningen mangler.'));
      } else {
        sentences.push(t('Det valgte prøvegrundlag er ', 'Det valgte prøvegrunnlaget er ') + sampleName(sample) + '.');
        if (validInput(sample.readings[tx.id]) && validInput(sample.labReading) && numeric(result.target)) {
          sentences.push(t('Ved prøven blev ', 'Ved prøven ble ') + name
            + t(' aflæst til ', ' avlest til ') + withUnit(sample.readings[tx.id])
            + ' i tanken, og laboratoriet målte '
            + withUnit(sample.labReading) + '.');
          sentences.push(t('Den valgte forskydning giver en målværdi på ', 'Den valgte forskyvningen gir en målverdi på ')
            + withUnit(result.target) + ' i tanken.');
        }
      }
      if (numeric(result.recommended)) {
        let basis = t('Ud fra tankaflæsningen ved den valgte prøve er den beregnede korrektion ',
          'Ut fra tankavlesningen ved den valgte prøven er den beregnede korreksjonen ');
        if (validInput(entry.before)) {
          basis = t('Ud fra den registrerede aflæsning før beslutningen er den beregnede korrektion ',
            'Ut fra den registrerte avlesningen før beslutningen er den beregnede korreksjonen ');
        } else if (linked) {
          basis = t('Ud fra tankaflæsningen fra den bagvedliggende laboratorieprøve er den beregnede korrektion ',
            'Ut fra tankavlesningen fra den underliggende laboratorieprøven er den beregnede korreksjonen ');
        }
        sentences.push(basis + withUnit(result.recommended, true) + '.');
      }
      if (entry.decision === 'adjusted') {
        if (numeric(result.actual)) {
          sentences.push(t('Justering er registreret fra ', 'Justering er registrert fra ')
            + withUnit(entry.before) + ' til ' + withUnit(entry.after)
            + t(', svarende til en ændring på ', ', tilsvarende en endring på ')
            + withUnit(result.actual, true) + '.');
          if (numeric(result.remaining)) {
            sentences.push(t('Afvigelsen efter justering er ', 'Avviket etter justering er ')
              + withUnit(result.remaining, true) + t(' i forhold til målværdien.', ' i forhold til målverdien.'));
          }
        } else {
          sentences.push(t('Justering er markeret som udført. Aflæsningerne før og efter er ufuldstændige.',
            'Justering er markert som utført. Avlesningene før og etter er ufullstendige.'));
        }
      } else if (entry.decision === 'unchanged') {
        sentences.push(t('Beslutningen er at bevare transmitterens indstilling.', 'Beslutningen er å beholde transmitterens innstilling.'));
        if (validInput(entry.after)) {
          sentences.push(t('Slutvurderingen bruger aflæsningen ved afslutning på ',
            'Sluttvurderingen bruker avlesningen ved avslutning på ') + withUnit(entry.after) + '.');
        } else if (!present(entry.after) && validInput(entry.before)) {
          sentences.push(t('Slutvurderingen bruger aflæsningen før beslutningen på ',
            'Sluttvurderingen bruker avlesningen før beslutningen på ') + withUnit(entry.before) + '.');
        } else if (!present(entry.after) && !present(entry.before) && sample && validInput(sample.readings[tx.id])) {
          sentences.push(t('Slutvurderingen bruger tankaflæsningen fra den valgte prøve på ',
            'Sluttvurderingen bruker tankavlesningen fra den valgte prøven på ') + withUnit(sample.readings[tx.id]) + '.');
        }
        if (numeric(result.remaining)) {
          sentences.push(t('Afvigelsen ved den registrerede beslutning er ', 'Avviket ved den registrerte beslutningen er ')
            + withUnit(result.remaining, true) + t(' i forhold til målværdien.', ' i forhold til målverdien.'));
        }
      } else {
        sentences.push(t('Beslutningen om justering afventer registrering.', 'Beslutningen om justering avventer registrering.'));
      }
      return '<p class="mdr-note mds-narrative">' + sentences.join(' ') + '</p>';
    }

    function adjustmentReport(tx, index) {
      const entry = sampling.adjustments[tx.id] || {};
      const result = core.adjustment(tx.id, doc);
      const sample = result.sample;
      const decision = Object.hasOwn(decisions, entry.decision) ? entry.decision : 'pending';
      const linked = present(entry.referenceTransmitterId);
      let facts = '';
      if (linked) {
        const source = result.referenceTransmitter;
        const sourceEntry = source ? sampling.adjustments[source.id] || {} : {};
        const sourceName = source ? transmitterName(source, transmitters.findIndex(item => item.id === source.id))
          : t('Referencetransmitter mangler', 'Referansetransmitter mangler');
        facts = definition(t('Valgt reference', 'Valgt referanse'), sourceName)
          + definition(result.sourceReady
            ? t('Referencens registrerede slutaflæsning', 'Referansens registrerte sluttavlesning')
            : t('Referencens indtastede efteraflæsning', 'Referansens oppgitte etteravlesning'), withUnit(result.referenceAfter))
          + definition(t('Referencens afslutning registreret', 'Referansens avslutning registrert'),
            result.sourceReady ? dateTime(sourceEntry.at) : empty);
        if (!result.sourceReady) facts += definition(t('Referencestatus', 'Referansestatus'), status('missing'));
        if (sample) facts += definition(t('Bagvedliggende laboratorieprøve', 'Underliggende laboratorieprøve'), sampleName(sample));
      } else {
        const basis = sample ? sampleName(sample) : t('Intet prøvegrundlag valgt', 'Ingen prøvegrunnlag valgt');
        facts = definition(t('Valgt prøvegrundlag', 'Valgt prøvegrunnlag'), basis);
      }
      facts += definition(t('Målværdi i tanken', 'Målverdi i tanken'), withUnit(result.target));
      if (decision !== 'pending') {
        facts += definition(t('Beslutning registreret', 'Beslutning registrert'), dateTime(entry.at));
      }
      if (sample) {
        facts += definition(t('Prøveudtagning i tanken', 'Prøvetaking i tanken'), dateTime(sample.tankAt))
          + definition('Måling i laboratoriet', dateTime(sample.labAt));
      }
      const beforeLabel = decision === 'adjusted'
        ? t('Aflæsning før justering', 'Avlesning før justering') : t('Aflæsning før beslutning', 'Avlesning før beslutning');
      facts += definition(beforeLabel, withUnit(entry.before))
        + definition(t('Beregnet korrektion', 'Beregnet korreksjon'), withUnit(result.recommended, true));
      if (decision === 'adjusted') {
        facts += definition(t('Aflæsning efter justering', 'Avlesning etter justering'), withUnit(entry.after))
          + definition(t('Registreret ændring', 'Registrert endring'), withUnit(result.actual, true));
      }
      if (decision === 'unchanged' && present(entry.after)) {
        facts += definition(t('Aflæsning ved afslutning', 'Avlesning ved avslutning'), withUnit(entry.after));
      }
      if (decision !== 'pending') {
        facts += definition(t('Afvigelse ved afslutning', 'Avvik ved avslutning'), withUnit(result.remaining, true))
          + definition(t('Slutvurdering', 'Sluttvurdering'), status(result.status));
      }
      const reason = present(entry.reason) ? '<div class="mds-reason"><h5>'
        + t('Teknikerens begrundelse', 'Teknikerens begrunnelse') + '</h5><p class="mdr-note">'
        + escape(entry.reason) + '</p></div>' : '';
      return '<section class="mds-adjustment"><header class="mds-sample-heading"><h4>'
        + transmitterName(tx, index) + '</h4><strong>' + decisions[decision] + '</strong></header>'
        + '<dl class="mdr-grid mds-adjustment-facts">' + facts + '</dl>'
        + adjustmentNarrative(tx, entry, result, index) + reason + '</section>';
    }

    const tolerance = window.MeasureCore.parseNumber(doc.tolerance) !== null && window.MeasureCore.parseNumber(doc.tolerance) >= 0
      ? '±' + measured(doc.tolerance).replace(/^\+/, '') + ' pH' : t('Ikke angivet', 'Ikke angitt');
    const offset = measured(sampling.offset, true);
    const method = '<div class="mds-rule">'
      + '<p><strong>' + t('Valgt forskydning fra tank til laboratorie', 'Valgt forskyvning fra tank til laboratorium')
      + '</strong> ' + offset + (numeric(sampling.offset) ? ' pH' : '') + '</p>'
      + signedRule(t('Forventet laboratorieværdi = tankaflæsning', 'Forventet laboratorieverdi = tankavlesning'), '+', sampling.offset)
      + signedRule(linkedReferences
        ? t('Målværdi fra laboratorieprøven = målt laboratorieværdi', 'Målverdi fra laboratorieprøven = målt laboratorieverdi')
        : t('Målværdi i tanken = målt laboratorieværdi', 'Målverdi i tanken = målt laboratorieverdi'), '-', sampling.offset)
      + (linkedReferences ? '<p>' + t('Ved reference til en anden transmitter bruges dens registrerede slutaflæsning direkte som målværdi.',
        'Ved referanse til en annen transmitter brukes dens registrerte sluttavlesning direkte som målverdi.') + '</p>' : '')
      + '<p class="mdr-caption">' + t('Forventet laboratorieværdi er beregnet ud fra tankaflæsningen. Målt laboratorieværdi er laboratoriets registrerede resultat for samme prøve.',
        'Forventet laboratorieverdi er beregnet fra tankavlesningen. Målt laboratorieverdi er laboratoriets registrerte resultat for samme prøve.') + '</p></div>'
      + (present(sampling.methodNote) ? '<p class="mdr-note mds-method-note">' + escape(sampling.methodNote) + '</p>' : '');
    const instruments = '<table class="mdr-table"><thead><tr><th scope="col">Transmitter</th><th scope="col">'
      + t('Fabrikat / model', 'Fabrikat / modell') + '</th><th scope="col">Serienummer</th></tr></thead><tbody>'
      + transmitters.map((tx, i) => '<tr><th scope="row">' + transmitterName(tx, i) + '</th><td>'
        + field(tx.model) + '</td><td>' + field(tx.serial) + '</td></tr>').join('') + '</tbody></table>';
    const lab = '<dl class="mdr-grid">' + definition('Laboratoriets måler', field(sampling.labInstrument))
      + definition(t('Registreret kalibreringsdato', 'Registrert kalibreringsdato'), dateTime(sampling.labCalibrationDate))
      + definition(t('Kalibreringsreference', 'Kalibreringsreferanse'), field(sampling.labCalibrationRef)) + '</dl>';
    // ISO local timestamps sort chronologically without timezone conversion.
    const orderedSamples = samples.map((sample, index) => ({ sample, index })).sort((a, b) => {
      const aKey = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(a.sample.tankAt) ? a.sample.tankAt : '\uffff';
      const bKey = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(b.sample.tankAt) ? b.sample.tankAt : '\uffff';
      return aKey.localeCompare(bKey) || a.index - b.index;
    });
    const comparisonText = '<p class="mdr-caption">'
      + (linkedReferences
        ? t('Her sammenlignes alle tankaflæsninger med målværdien fra laboratorieprøven. Afvigelse = tankaflæsning minus laboratorieberegnet målværdi. Den valgte reference for hver justering fremgår under beslutninger.',
          'Her sammenlignes alle tankavlesninger med målverdien fra laboratorieprøven. Avvik = tankavlesning minus laboratorieberegnet målverdi. Den valgte referansen for hver justering fremgår under beslutninger.')
        : t('Afvigelse = tankaflæsning minus målværdi i tanken. Den målte laboratorieværdi gælder alle transmittere for den samme prøve.',
          'Avvik = tankavlesning minus målverdi i tanken. Den målte laboratorieverdien gjelder alle transmittere for samme prøve.')) + '</p>';
    const overallStatus = core.overall(doc);
    const toleranceExplanation = !present(doc.tolerance) && overallStatus === 'unrated'
      ? '<p class="mdr-caption">' + escape(t(
        'Den tilladte afvigelse er ikke angivet, så målingerne er ikke vurderet mod en tolerance.',
        'Tillatt avvik er ikke angitt, så målingene er ikke vurdert mot en toleranse.')) + '</p>'
      : '';
    const summary = '<div class="mdr-result"><div><span class="mdr-label">'
      + t('Samlet slutvurdering', 'Samlet sluttvurdering') + '</span>' + status(overallStatus) + '</div>'
      + '<div><span class="mdr-label">' + t('Angivet tolerance', 'Angitt toleranse') + '</span><strong>' + tolerance + '</strong></div></div>' + toleranceExplanation;

    return '<article class="mdr-sheet mdr-sampling" lang="' + (norwegian ? 'nb' : 'da') + '">'
      + '<header class="mdr-header"><div><div class="mdr-brand"><img class="mdr-brand-mark" src="./brand/mark.png" alt="" width="28" height="28" /><span class="mdr-brand-name">TraceDok</span></div><h2>Kunderapport</h2><p>'
      + t('pH-kontrol med laboratorieprøver', 'pH-kontroll med laboratorieprøver') + '</p></div><dl class="mdr-header-meta">'
      + definition('Rapportnr.', field(doc.number)) + definition('Måledato', dateTime(doc.date)) + '</dl></header>'
      + section(t('Opgave', 'Oppdrag'), '<dl class="mdr-grid">'
        + definition('Kunde', field(doc.customer))
        + (present(doc.customerOrderNumber) ? definition('Kundens ordrenummer', field(doc.customerOrderNumber)) : '') + definition(t('Anlæg / placering', 'Anlegg / plassering'), field(doc.site))
        + definition('Tekniker', field(doc.technician))
        + (present(doc.tag) ? definition(t('Tank / udtag', 'Tank / uttak'), field(doc.tag)) : '') + '</dl>')
      + section('Transmittere i tanken', instruments)
      + section('Laboratoriemåler', lab)
      + section('Sammenligningsmetode', method)
      + section('Prøver og måleresultater', comparisonText
        + (orderedSamples.length ? orderedSamples.map(({ sample }) => sampleReport(sample)).join('')
          : '<p>' + t('Ingen prøver registreret.', 'Ingen prøver registrert.') + '</p>'))
      + section('Beslutninger og justeringer', summary
        + transmitters.map(adjustmentReport).join(''))
      + note(t('Udført arbejde', 'Utført arbeid'), doc.work)
      + note(t('Bemærkning til kunden', 'Merknad til kunden'), doc.customerNote)
      + '</article>';
  }

  window.SamplingReport = Object.freeze({ render });
})();
