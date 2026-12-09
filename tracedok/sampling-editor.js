(() => {
  'use strict';
  const core = window.SamplingCore;
  const measurement = window.MeasureCore;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
  const states = { tank: 'Ved tanken', lab: 'I prøverummet', adjust: 'Justering' };
  const badgeClass = status => ({ pass: 'success', fail: 'danger', missing: 'neutral', unrated: 'neutral' })[status];

  function createController(host, api) {
    let documentId = '';
    let sampleId = '';
    let stage = 'tank';
    let setupOpen = false;

    function rememberView() {
      try {
        sessionStorage.setItem('maaledok.sampling.view.' + documentId, JSON.stringify({ sampleId, stage }));
      } catch { /* The journal's storage indicator reports persistent storage failures. */ }
    }

    function now() {
      const date = new Date();
      const pad = n => String(n).padStart(2, '0');
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    function currentSample(doc) {
      return doc.sampling.samples.find(sample => sample.id === sampleId) || doc.sampling.samples[0];
    }

    function field(scope, entity, key, label, value, options = {}) {
      const id = ['sampling', scope, entity || 'job', key].join('-');
      const attrs = ' id="' + id + '" data-scope="' + scope + '" data-entity="' + escape(entity || '') + '" data-key="' + key + '"';
      let control;
      if (options.options) {
        control = '<select' + attrs + '>' + options.options.map(([v, text, disabled]) => '<option value="' + escape(v) + '"' + (value === v ? ' selected' : '') + (disabled ? ' disabled' : '') + '>' + escape(text) + '</option>').join('') + '</select>';
      } else if (options.multiline) {
        control = '<textarea' + attrs + ' rows="2">' + escape(value) + '</textarea>';
      } else {
        control = '<input' + attrs + ' type="' + (options.type || 'text') + '" value="' + escape(value) + '"' + (options.numeric ? ' inputmode="decimal" placeholder="—"' : '') + '>';
      }
      return '<div class="field' + (options.wide ? ' wide' : '') + '"><label for="' + id + '">' + escape(label) + '</label>' + control + (options.help ? '<p class="field-help">' + escape(options.help) + '</p>' : '') + '</div>';
    }

    function setup(doc) {
      const s = doc.sampling;
      return '<details class="sampling-setup" id="sampling-setup"' + (setupOpen ? ' open' : '') + '><summary>Transmittere og prøvemetode</summary><div class="field-grid">'
        + field('sampling', '', 'offset', 'Tillæg fra tank til prøverum (pH)', s.offset, { numeric: true })
        + field('sampling', '', 'methodNote', 'Prøvebehandling / metode', s.methodNote, { multiline: true, wide: true })
        + field('sampling', '', 'labInstrument', 'Måleudstyr i prøverummet', s.labInstrument)
        + field('sampling', '', 'labCalibrationDate', 'Udstyrets kalibreringsdato', s.labCalibrationDate, { type: 'date' })
        + field('sampling', '', 'labCalibrationRef', 'Kalibreringsreference / journalnr.', s.labCalibrationRef, { wide: true })
        + '</div><div class="transmitter-config">' + s.transmitters.map((tx, i) => '<section class="transmitter-card"><h3>Transmitter ' + (i + 1) + '</h3><div class="field-grid">'
          + field('transmitter', tx.id, 'tag', 'Navn / TAG', tx.tag)
          + field('transmitter', tx.id, 'model', 'Fabrikat / model', tx.model)
          + field('transmitter', tx.id, 'serial', 'Serienummer', tx.serial)
          + '</div></section>').join('') + '</div></details>';
    }

    function samplePicker(doc, sample) {
      return '<div class="sample-picker"><label for="sampling-sample-picker">Aktuel prøve</label><select id="sampling-sample-picker" data-s-control="sample">'
        + doc.sampling.samples.map(item => '<option value="' + item.id + '"' + (item.id === sample.id ? ' selected' : '') + '>' + escape(item.label || 'Prøve') + '</option>').join('')
        + '</select><button class="btn secondary" type="button" data-s-action="add">Ny prøve</button>'
        + (doc.sampling.samples.length > 1 ? '<button class="btn ghost small" type="button" data-s-action="remove">Fjern denne prøve</button>' : '') + '</div>';
    }

    function timestamp(sample, key, title) {
      return '<div class="sampling-time">' + field('sample', sample.id, key, title, sample[key], { type: 'datetime-local' })
        + '<button class="btn secondary small" type="button" data-s-action="time" data-key="' + key + '">Brug nu</button></div>';
    }

    function tank(doc, sample) {
      return '<section class="sampling-stage"><div class="sampling-heading"><h2>Aflæs begge transmittere</h2><p>Gem aflæsningerne, når prøven hentes ved tanken.</p></div><section class="sample-panel"><header><h3 data-current-sample>' + escape(sample.label) + '</h3><span class="pill neutral">Tank</span></header><div class="sample-body">'
        + timestamp(sample, 'tankAt', 'Prøvetidspunkt ved tanken')
        + '<div class="tank-readings">' + doc.sampling.transmitters.map(tx => '<section class="transmitter-reading"><h3 data-tx-name="' + tx.id + '">' + escape(tx.tag) + '</h3>'
          + field('reading', sample.id, tx.id, 'Aflæst pH ved tanken', sample.readings[tx.id], { numeric: true })
          + '<div class="conversion-line"><span>Forventet i prøverummet</span><strong class="conversion-value" data-s-expected="' + tx.id + '">—</strong></div></section>').join('') + '</div>'
        + '<div class="field-grid">' + field('sample', sample.id, 'label', 'Prøve-ID / navn', sample.label)
        + field('sample', sample.id, 'tankTemp', 'Temperatur ved tanken (°C)', sample.tankTemp, { numeric: true })
        + field('sample', sample.id, 'note', 'Bemærkning til prøven', sample.note, { multiline: true, wide: true, help: 'Kommer med i kunderapporten.' }) + '</div></div></section>'
        + '<footer class="stage-footer"><span class="source-hint">Aflæsningerne gemmes løbende.</span><button class="btn primary" type="button" data-s-stage="lab">Fortsæt til prøverummet</button></footer></section>';
    }

    function lab(doc, sample) {
      return '<section class="sampling-stage"><div class="sampling-heading"><h2>Mål prøven i prøverummet</h2><p>Brug den samme prøve, som transmitteraflæsningerne hører til.</p></div><section class="sample-panel"><header><h3 data-current-sample>' + escape(sample.label) + '</h3><span class="pill neutral">Prøverum</span></header><div class="sample-body">'
        + '<div class="method-rule" data-s-rule></div>'
        + '<div class="sampling-table" data-s-comparison></div>'
        + timestamp(sample, 'labAt', 'Måletidspunkt i prøverummet')
        + '<div class="lab-result">' + field('sample', sample.id, 'labReading', 'Målt pH i prøverummet', sample.labReading, { numeric: true })
        + '<div class="target-card"><span>Målværdi ved tanken</span><strong data-s-target>—</strong><span data-s-target-formula></span></div></div>'
        + field('sample', sample.id, 'labTemp', 'Temperatur i prøverummet (°C)', sample.labTemp, { numeric: true })
        + '<div class="sampling-table" data-s-lab-results></div></div></section><footer class="stage-footer"><button class="btn secondary" type="button" data-s-action="add">Tag en prøve mere</button><button class="btn primary" type="button" data-s-stage="adjust">Se grundlag for justering</button></footer></section>';
    }

    function basisValue(entry) {
      if (entry.referenceTransmitterId) return 'transmitter:' + entry.referenceTransmitterId;
      return entry.sampleId ? 'sample:' + entry.sampleId : '';
    }

    function basisOptions(tx, doc) {
      const sampling = doc.sampling;
      const samples = sampling.samples.map(sample => ['sample:' + sample.id, (sample.label || 'Prøve') + ' · prøverummet']);
      const transmitters = sampling.transmitters.filter(other => other.id !== tx.id).map(other => {
        const entry = sampling.adjustments[other.id];
        const validReading = measurement.parseNumber(entry.after) !== null;
        const description = entry.decision === 'adjusted' && validReading
          ? ' · efterværdi ' + core.display(entry.after) + ' pH'
          : ' · afventer registreret justering';
        return ['transmitter:' + other.id, other.tag + description, !core.canReference(tx.id, other.id, doc)];
      });
      return [['', 'Vælg grundlag'], ...samples, ...transmitters];
    }

    function assessment(doc) {
      return '<section class="sampling-assessment" id="sampling-assessment" aria-labelledby="sampling-assessment-title"><header><h3 id="sampling-assessment-title">Vurdering</h3><span class="pill neutral" data-assessment-status></span></header><div class="assessment-fields">'
        + field('document', '', 'tolerance', 'Tilladt afvigelse (± pH)', doc.tolerance, { numeric: true })
        + '<div class="assessment-explanation"><p id="sampling-assessment-help">Angiv kravet fra jeres procedure. Eksempel: 0,05 betyder ±0,05 pH.</p><p>Appen vurderer automatisk slutaflæsningen mod det valgte grundlag for hver transmitter.</p></div></div>'
        + '<p class="field-error" id="sampling-assessment-error" hidden></p><p class="assessment-feedback" data-assessment-feedback aria-live="polite"></p></section>';
    }

    function adjustments(doc) {
      const s = doc.sampling;
      return '<section class="sampling-stage"><div class="sampling-heading"><h2>Justering ved tanken</h2><p>Vælg en prøve eller en justeret transmitter som grundlag, og registrér det udførte arbejde.</p></div>'
        + assessment(doc) + '<div class="samples-overview"><header><h3>Registrerede prøver</h3></header><div class="sampling-table" data-s-overview></div></div>'
        + s.transmitters.map(tx => {
          const adj = s.adjustments[tx.id];
          const options = basisOptions(tx, doc);
          return '<section class="adjustment-card" data-adj-card="' + tx.id + '"><header><h3 data-tx-name="' + tx.id + '">' + escape(tx.tag) + '</h3><span class="pill neutral" data-adj-status="' + tx.id + '">Afventer</span></header><div class="sample-body">'
            + '<div class="adjustment-fields">' + field('basis', tx.id, 'source', 'Grundlag for justering · ' + tx.tag, basisValue(adj), { options })
            + field('adjustment', tx.id, 'decision', 'Udført handling for ' + tx.tag, adj.decision, { options: [['pending', 'Afventer beslutning'], ['adjusted', 'Justeret'], ['unchanged', 'Kontrolleret uden justering']] }) + '</div>'
            + '<p class="source-hint" data-adj-source="' + tx.id + '"></p><div class="adjustment-math"><div><span>Målværdi ved tanken</span><strong data-adj-target="' + tx.id + '">—</strong></div><div><span>Beregnet justering</span><strong data-adj-recommended="' + tx.id + '">—</strong></div><div><span>Registreret ændring</span><strong data-adj-actual="' + tx.id + '">—</strong></div></div>'
            + '<div class="adjustment-fields" data-adj-measurements="' + tx.id + '">' + field('adjustment', tx.id, 'before', 'Aflæst før justering · ' + tx.tag, adj.before, { numeric: true })
            + field('adjustment', tx.id, 'after', 'Aflæst efter justering · ' + tx.tag, adj.after, { numeric: true }) + '</div>'
            + '<div class="sampling-time">' + field('adjustment', tx.id, 'at', 'Tidspunkt for handling · ' + tx.tag, adj.at, { type: 'datetime-local' })
            + '<button class="btn secondary small" type="button" data-s-action="adjustment-time" data-tx="' + tx.id + '">Brug nu</button></div>'
            + '<div class="adjustment-reason">' + field('adjustment', tx.id, 'reason', 'Begrundelse / udført arbejde · ' + tx.tag, adj.reason, { multiline: true }) + '</div>'
            + '<div class="adjustment-result" data-adj-result="' + tx.id + '"></div></div></section>';
        }).join('') + '<footer class="stage-footer"><button class="btn secondary" type="button" data-s-stage="lab">Tilbage til prøverummet</button><button class="btn primary" type="button" data-action="preview">Vis kunderapport</button></footer></section>';
    }

    function render() {
      const doc = api.getDoc();
      if (doc.type !== 'sampling') return;
      if (documentId !== doc.id) {
        documentId = doc.id;
        sampleId = doc.sampling.samples[0].id;
        stage = 'tank';
        setupOpen = false;
        try {
          const saved = JSON.parse(sessionStorage.getItem('maaledok.sampling.view.' + documentId));
          if (saved && states[saved.stage]) stage = saved.stage;
          if (saved && doc.sampling.samples.some(s => s.id === saved.sampleId)) sampleId = saved.sampleId;
        } catch { /* Fall back to the first sample. */ }
      }
      const sample = currentSample(doc);
      sampleId = sample.id;
      host.innerHTML = '<nav class="sampling-tabs" aria-label="Prøvens arbejdsgang">' + Object.entries(states).map(([key, title]) => '<button type="button" data-s-stage="' + key + '" class="' + (stage === key ? 'active' : '') + '"' + (stage === key ? ' aria-current="step"' : '') + '>' + title + '</button>').join('') + '</nav>'
        + setup(doc) + (stage === 'adjust' ? '' : samplePicker(doc, sample))
        + (stage === 'tank' ? tank(doc, sample) : stage === 'lab' ? lab(doc, sample) : adjustments(doc));
      host.querySelector('#sampling-setup').addEventListener('toggle', event => { setupOpen = event.target.open; });
      update();
    }

    function setText(selector, value) {
      host.querySelectorAll(selector).forEach(el => { el.textContent = value; });
    }

    function update() {
      const doc = api.getDoc();
      if (doc.type !== 'sampling') return;
      const s = doc.sampling;
      const sample = currentSample(doc);
      const target = core.target(sample, s);
      setText('[data-current-sample]', sample.label);
      setText('[data-s-target]', core.display(target) + (target === null ? '' : ' pH'));
      setText('[data-s-target-formula]', core.display(sample.labReading) + ' − (' + core.display(s.offset) + ')');
      setText('[data-s-rule]', 'Tankaflæsning ' + core.display(s.offset, true) + ' pH = forventet i prøverummet');
      s.transmitters.forEach(tx => {
        setText('[data-tx-name="' + tx.id + '"]', tx.tag || 'Transmitter');
        setText('[data-s-expected="' + tx.id + '"]', core.display(core.expected(sample, tx.id, s)) + ' pH');
      });
      const comparison = host.querySelector('[data-s-comparison]');
      if (comparison) comparison.innerHTML = '<table><thead><tr><th>Transmitter</th><th>Aflæst ved tanken</th><th>Forventet i prøverummet</th></tr></thead><tbody>' + s.transmitters.map(tx => '<tr><th>' + escape(tx.tag) + '</th><td>' + core.display(sample.readings[tx.id]) + '</td><td><strong>' + core.display(core.expected(sample, tx.id, s)) + '</strong></td></tr>').join('') + '</tbody></table>';
      const results = host.querySelector('[data-s-lab-results]');
      if (results) results.innerHTML = '<table><thead><tr><th>Transmitter</th><th>Afvigelse fra målværdi</th><th>Beregnet justering</th></tr></thead><tbody>' + s.transmitters.map(tx => {
        const values = core.comparison(sample, tx.id, doc);
        return '<tr><th>' + escape(tx.tag) + '</th><td>' + core.display(values.error, true) + '</td><td><strong>' + core.display(values.correction, true) + '</strong></td></tr>';
      }).join('') + '</tbody></table>';
      const overview = host.querySelector('[data-s-overview]');
      if (overview) overview.innerHTML = '<table><thead><tr><th>Prøve</th>' + s.transmitters.map(tx => '<th>' + escape(tx.tag) + '</th>').join('') + '<th>Målt i prøverummet</th><th>Målværdi i tanken</th></tr></thead><tbody>'
        + s.samples.map(item => '<tr><th>' + escape(item.label) + '</th>' + s.transmitters.map(tx => '<td>' + core.display(item.readings[tx.id]) + '</td>').join('') + '<td>' + core.display(item.labReading) + '</td><td><strong>' + core.display(core.target(item, s)) + '</strong></td></tr>').join('') + '</tbody></table>';
      s.transmitters.forEach(tx => updateAdjustment(tx, doc));
      updateAssessment(doc);
      host.querySelectorAll('input[inputmode="decimal"]').forEach(input => {
        const invalid = input.value.trim() !== '' && (measurement.parseNumber(input.value) === null || (input.dataset.key === 'tolerance' && measurement.parseNumber(input.value) < 0));
        input.setAttribute('aria-invalid', String(invalid));
        input.title = invalid ? 'Indtast et gyldigt tal' : '';
      });
      const picker = host.querySelector('#sampling-sample-picker');
      if (picker) Array.from(picker.options).forEach(option => { option.textContent = s.samples.find(item => item.id === option.value)?.label || 'Prøve'; });
    }

    function updateAssessment(doc) {
      const panel = host.querySelector('#sampling-assessment');
      if (!panel) return;
      const input = panel.querySelector('[data-key="tolerance"]');
      const empty = !doc.tolerance.trim();
      const limit = measurement.parseNumber(doc.tolerance);
      const invalid = !empty && (limit === null || limit < 0);
      input.setAttribute('aria-describedby', 'sampling-assessment-help sampling-assessment-error');
      input.placeholder = 'Fx 0,05';
      const error = panel.querySelector('#sampling-assessment-error');
      error.textContent = invalid ? 'Angiv en tilladt afvigelse på 0 eller større, fx 0,05.' : '';
      error.hidden = !invalid;
      const state = core.overall(doc);
      const badge = panel.querySelector('[data-assessment-status]');
      badge.textContent = measurement.statusLabel(state);
      badge.className = 'pill ' + badgeClass(state);
      const feedback = empty
        ? 'Angiv den tilladte afvigelse her for at få en vurdering af målingerne.'
        : invalid ? 'Vurderingen kræver en gyldig tilladt afvigelse.'
        : state === 'missing'
          ? 'Udfyld prøvemålingerne samt grundlag, udført handling og nødvendige aflæsninger for begge transmittere. Vurderingen opdateres automatisk.'
          : 'Slutaflæsningerne er vurderet mod deres valgte grundlag med en tilladt afvigelse på ±' + core.display(doc.tolerance) + ' pH.';
      panel.querySelector('[data-assessment-feedback]').textContent = feedback;
    }

    function showAssessment() {
      if (api.getDoc().type !== 'sampling') return;
      stage = 'adjust';
      rememberView();
      render();
      host.querySelector('#sampling-assessment').scrollIntoView({ block: 'center' });
      host.querySelector('[data-scope="document"][data-key="tolerance"]').focus({ preventScroll: true });
    }

    function updateAdjustment(tx, doc) {
      const card = host.querySelector('[data-adj-card="' + tx.id + '"]');
      if (!card) return;
      const values = core.adjustment(tx.id, doc);
      const adj = doc.sampling.adjustments[tx.id];
      setText('[data-adj-target="' + tx.id + '"]', core.display(values.target));
      setText('[data-adj-recommended="' + tx.id + '"]', core.display(values.recommended, true));
      setText('[data-adj-actual="' + tx.id + '"]', core.display(values.actual, true));
      const source = values.sample;
      const reference = values.referenceTransmitter;
      let basis = 'Vælg en prøve eller den anden transmitter som grundlag.';
      if (reference) {
        basis = values.sourceReady
          ? reference.tag + ' · registreret efterværdi ' + core.display(values.referenceAfter) + ' pH er målværdien for ' + tx.tag + '.'
          : 'Registrér justeringen og efterværdien for ' + reference.tag + ', så målværdien kan beregnes.';
        if (source) basis += ' Prøvegrundlag for reference-transmitteren er ' + source.label + '.';
      } else if (source) {
        basis = source.label + ' · prøverum ' + core.display(source.labReading) + ' − (' + core.display(doc.sampling.offset) + ') = ' + core.display(values.target) + ' pH ved tanken.';
      }
      const basisSelect = card.querySelector('[data-scope="basis"]');
      basisSelect.innerHTML = basisOptions(tx, doc).map(([value, label, disabled]) => '<option value="' + escape(value) + '"' + (disabled ? ' disabled' : '') + '>' + escape(label) + '</option>').join('');
      basisSelect.value = basisValue(adj);
      card.querySelector('label[for="' + basisSelect.id + '"]').textContent = 'Grundlag for justering · ' + tx.tag;
      setText('[data-adj-source="' + tx.id + '"]', basis);
      const badge = card.querySelector('[data-adj-status]');
      badge.textContent = adj.decision === 'pending' ? 'Afventer handling' : measurement.statusLabel(values.status);
      badge.className = 'pill ' + badgeClass(values.status);
      const measurements = card.querySelector('[data-adj-measurements]');
      measurements.hidden = false;
      measurements.querySelector('label[for$="-before"]').textContent = (adj.decision === 'unchanged' ? 'Aflæst ved kontrollens start · ' : 'Aflæst før justering · ') + tx.tag;
      measurements.querySelector('label[for$="-after"]').textContent = (adj.decision === 'unchanged' ? 'Aflæst ved afslutning · ' : 'Aflæst efter justering · ') + tx.tag;
      const result = card.querySelector('[data-adj-result]');
      let message = source
        ? 'Beregnet justering bruger tankaflæsningen for ' + tx.tag + ' fra ' + source.label + '. En indtastet før-aflæsning bruges ved den aktuelle justering.'
        : 'Indtast en før-aflæsning og vælg grundlag for at beregne justeringen.';
      if (adj.before.trim()) message = 'Beregnet justering bruger den indtastede før-aflæsning.';
      if (adj.decision === 'adjusted') message = values.actual === null ? 'Registrér både før- og efter-aflæsning for at dokumentere den udførte ændring.' : 'Registreret ændring ' + core.display(values.actual, true) + ' pH. Slutafvigelse fra målværdi ' + core.display(values.remaining, true) + ' pH.';
      if (adj.decision === 'unchanged') {
        const observed = adj.after.trim() || adj.before.trim() || source?.readings[tx.id];
        message = 'Kontrollen vurderes ud fra ' + core.display(observed) + ' pH. Skriv begrundelsen for at afslutte uden justering.';
      }
      if (values.status === 'unrated') message += ' Angiv den tilladte afvigelse i Vurdering øverst for at få en vurdering.';
      result.textContent = message;
    }

    function write(input) {
      const { scope, entity, key } = input.dataset;
      if (!scope) return;
      let reopened = [];
      api.change(doc => {
        const sampling = doc.sampling;
        if (scope === 'basis') {
          const entry = sampling.adjustments[entity];
          if (!entry || basisValue(entry) === input.value) return;
          const [kind, sourceId] = input.value.split(':');
          if (kind === 'transmitter' && !core.canReference(entity, sourceId, doc)) {
            input.value = basisValue(entry);
            api.toast('Vælg et grundlag, der er uafhængigt af denne transmitter.');
            return;
          }
          if (kind === 'sample' && !sampling.samples.some(sample => sample.id === sourceId)) return;
          entry.referenceTransmitterId = kind === 'transmitter' ? sourceId : '';
          entry.sampleId = kind === 'sample' ? sourceId : '';
          reopened = core.invalidate(sampling, [entity]);
          return;
        }
        let target;
        if (scope === 'document') target = doc;
        if (scope === 'sampling') target = sampling;
        if (scope === 'transmitter') target = sampling.transmitters.find(tx => tx.id === entity);
        if (scope === 'sample') target = sampling.samples.find(sample => sample.id === entity);
        if (scope === 'reading') target = sampling.samples.find(sample => sample.id === entity)?.readings;
        if (scope === 'adjustment') target = sampling.adjustments[entity];
        if (!target || target[key] === input.value) return;
        target[key] = input.value;
        const affected = [];
        for (const tx of sampling.transmitters) {
          const adj = sampling.adjustments[tx.id];
          const rootSample = core.adjustment(tx.id, doc).sample;
          const offsetChanged = scope === 'sampling' && key === 'offset';
          const laboratoryChanged = scope === 'sample' && key === 'labReading' && rootSample?.id === entity;
          const tankChanged = scope === 'reading' && key === tx.id && rootSample?.id === entity;
          if (offsetChanged || laboratoryChanged || tankChanged) affected.push(tx.id);
        }
        if (scope === 'adjustment' && ['after', 'decision'].includes(key)) {
          affected.push(...core.dependents(sampling, entity));
        }
        reopened = core.invalidate(sampling, affected);
      });
      if (reopened.length) {
        host.querySelectorAll('[data-scope="adjustment"][data-key="decision"]').forEach(select => {
          select.value = api.getDoc().sampling.adjustments[select.dataset.entity].decision;
        });
        api.toast('Grundlaget er ændret. Vælg handlingen igen for de berørte transmittere.');
      }
      update();
    }

    function addSample() {
      const sampling = api.getDoc().sampling;
      let number = sampling.samples.length + 1;
      while (sampling.samples.some(sample => sample.label === 'Prøve ' + number)) number++;
      const sample = core.newSample(api.unique, sampling.transmitters, 'Prøve ' + number);
      api.change(doc => { doc.sampling.samples.push(sample); });
      sampleId = sample.id;
      stage = 'tank';
      rememberView();
      render();
      host.scrollIntoView({ block: 'start' });
    }

    host.addEventListener('input', event => {
      if (event.target.tagName !== 'SELECT') write(event.target);
    });
    host.addEventListener('change', event => {
      if (event.target.dataset.sControl === 'sample') {
        sampleId = event.target.value;
        rememberView();
        render();
      } else if (event.target.tagName === 'SELECT') {
        write(event.target);
      }
    });
    host.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.sStage) {
        stage = button.dataset.sStage;
        rememberView();
        render();
        host.scrollIntoView({ block: 'start' });
      }
      const action = button.dataset.sAction;
      if (action === 'add') addSample();
      if (action === 'time') {
        const input = host.querySelector('[data-scope="sample"][data-key="' + button.dataset.key + '"]');
        input.value = now();
        write(input);
      }
      if (action === 'adjustment-time') {
        const input = host.querySelector('[data-scope="adjustment"][data-entity="' + button.dataset.tx + '"][data-key="at"]');
        input.value = now();
        write(input);
      }
      if (action === 'remove') {
        const doc = api.getDoc();
        const sample = currentSample(doc);
        if (doc.sampling.samples.length < 2) return;
        const used = doc.sampling.transmitters.some(tx => core.adjustment(tx.id, doc).sample?.id === sample.id);
        const remove = () => {
          api.change(next => {
            const direct = next.sampling.transmitters.filter(tx => next.sampling.adjustments[tx.id].sampleId === sample.id).map(tx => tx.id);
            core.invalidate(next.sampling, direct);
            next.sampling.samples = next.sampling.samples.filter(item => item.id !== sample.id);
            next.sampling.transmitters.forEach(tx => {
              if (next.sampling.adjustments[tx.id].sampleId === sample.id) next.sampling.adjustments[tx.id] = core.newAdjustment();
            });
          });
          sampleId = api.getDoc().sampling.samples[0].id;
          rememberView();
          render();
        };
        api.confirm('Fjern ' + sample.label + '?', used ? 'Prøven fjernes. Direkte prøvegrundlag nulstilles, og berørte transmitterbeslutninger sættes til afventende.' : 'Prøvens tankaflæsninger og prøveresultat slettes fra opgaven.', 'Fjern prøve', remove);
      }
    });
    return { render, update, showAssessment };
  }
  window.SamplingEditor = { createController };
})();
