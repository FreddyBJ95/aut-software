(() => {
  'use strict';

  const empty = '—';
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => entities[char]);
  const present = value => value != null && String(value).trim() !== '';
  const field = value => present(value) ? escape(value) : empty;

  function render(doc) {
    const core = window.MeasureCore;
    const norwegian = doc.reportLang === 'nb';
    const t = (da, nb) => norwegian ? nb : da;
    const calibration = doc.type === 'calibration';
    const ph = calibration || doc.type === 'check';
    const unit = core.unit(doc);
    const tableUnit = present(unit) ? ' (' + escape(unit) + ')' : '';
    const points = Array.isArray(doc.points) ? doc.points : [];

    function measurement(value) {
      const n = core.parseNumber(value);
      if (!present(value) || !Number.isFinite(n)) return empty;
      const raw = String(value).trim();
      // Keep the precision that the technician actually recorded.
      return escape(/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(raw)
        ? raw.replace('.', ',')
        : core.formatNumber(n));
    }

    function signedDelta(point) {
      const n = core.delta(point);
      if (!present(point.reference) || !present(point.reading) || !Number.isFinite(n)) return empty;
      const magnitude = core.formatNumber(Math.abs(n));
      const sign = core.parseNumber(String(magnitude)) === 0 ? '' : n > 0 ? '+' : n < 0 ? '−' : '';
      return sign + escape(magnitude);
    }

    function status(value) {
      const variant = ['pass', 'fail', 'missing', 'unrated'].includes(value) ? value : 'missing';
      const nbStatus = { pass: 'Innenfor toleranse', fail: 'Utenfor toleranse', missing: 'Ufullstendig', unrated: 'Ikke vurdert' };
      const label = norwegian ? nbStatus[variant] : variant === 'missing' ? 'Ufuldstændig' : core.statusLabel(variant);
      return '<span class="mdr-status mdr-' + variant + '">' + escape(label) + '</span>';
    }

    function definition(label, valueHtml) {
      return '<div class="mdr-field"><dt>' + escape(label) + '</dt><dd>' + valueHtml + '</dd></div>';
    }

    function note(title, value) {
      return present(value) ? '<section class="mdr-section"><h3>' + escape(title)
        + '</h3><p class="mdr-note">' + escape(value) + '</p></section>' : '';
    }

    function date(value) {
      if (!present(value)) return empty;
      if (!norwegian) return field(core.dateLabel(value));
      const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
      return iso ? iso[3] + '.' + iso[2] + '.' + iso[1] : field(value);
    }

    const pointName = (p, i) => present(p.label) ? field(p.label) : 'Punkt ' + (i + 1);
    const showTemperature = doc.includeTemperature !== false && (ph || points.some(p => present(p.temp)));
    const showReference = ph || points.some(p => present(p.reference));
    const columns = ['Målepunkt'];
    if (showReference) columns.push(t('Reference', 'Referanse') + tableUnit);
    if (calibration) columns.push('Før' + tableUnit);
    columns.push((calibration ? t('Efter', 'Etter') : t('Aflæst', 'Avlest')) + tableUnit);
    if (showReference) columns.push(t('Afvigelse', 'Avvik') + tableUnit);
    if (showTemperature) columns.push('Temp. (°C)');
    columns.push('Vurdering');

    const readings = points.map((p, i) => {
      const cells = [];
      if (showReference) cells.push(measurement(p.reference));
      if (calibration) cells.push(measurement(p.before));
      cells.push(measurement(p.reading));
      if (showReference) cells.push(signedDelta(p));
      if (showTemperature) cells.push(measurement(p.temp));
      return '<tr><th scope="row">' + pointName(p, i) + '</th>'
        + cells.map(cell => '<td class="mdr-num">' + cell + '</td>').join('')
        + '<td>' + status(core.pointStatus(p, doc)) + '</td></tr>';
    }).join('');

    const refPoints = points.map((p, i) => ({ p, i }))
      .filter(({ p }) => present(p.lot) || present(p.expiry));
    const references = !refPoints.length ? '' : '<section class="mdr-section"><h3>'
      + (ph ? t('Anvendte buffere', 'Brukte buffere') : t('Anvendte referencer', 'Brukte referanser')) + '</h3><table class="mdr-table"><thead><tr>'
      + '<th scope="col">Målepunkt</th><th scope="col">Lot / ID</th><th scope="col">' + t('Udløbsdato', 'Utløpsdato') + '</th></tr></thead><tbody>'
      + refPoints.map(({ p, i }) => '<tr><th scope="row">' + pointName(p, i) + '</th><td>'
        + field(p.lot) + '</td><td>' + date(p.expiry) + '</td></tr>').join('') + '</tbody></table></section>';

    const slope = measurement(doc.slope);
    const zero = measurement(doc.zero);
    const adjustment = !calibration || (slope === empty && zero === empty) ? '' :
      '<section class="mdr-section"><h3>Kalibreringsdata fra instrumentet</h3><dl class="mdr-grid mdr-compact">'
      + (slope !== empty ? definition(t('Hældning', 'Helning'), slope + ' %') : '')
      + (zero !== empty ? definition(t('Nulpunkt', 'Nullpunkt'), zero + ' mV') : '') + '</dl></section>';
    const tolerance = core.parseNumber(doc.tolerance);
    const limit = present(doc.tolerance) && Number.isFinite(tolerance) && tolerance >= 0
      ? '±' + measurement(doc.tolerance).replace(/^\+/, '') + (unit ? ' ' + escape(unit) : '')
      : t('Ikke angivet', 'Ikke angitt');

    const overallStatus = core.overall(doc);
    const toleranceExplanation = showReference && !present(doc.tolerance) && overallStatus === 'unrated'
      ? '<p class="mdr-caption">' + escape(t(
        'Den tilladte afvigelse er ikke angivet, så målingerne er ikke vurderet mod en tolerance.',
        'Tillatt avvik er ikke angitt, så målingene er ikke vurdert mot en toleranse.')) + '</p>'
      : '';
    const types = { calibration: 'pH-kalibrering', check: 'pH-kontroll uten justering', general: 'Generell måling' };
    const typeLabel = norwegian ? types[doc.type] : core.typeLabel(doc);
    const caption = showReference ? '<p class="mdr-caption">' + (calibration
      ? t('Afvigelse = aflæsning efter justering minus reference.', 'Avvik = avlesning etter justering minus referanse.')
      : t('Afvigelse = aflæst værdi minus reference.', 'Avvik = avlest verdi minus referanse.')) + '</p>' : '';

    return '<article class="mdr-sheet" lang="' + (norwegian ? 'nb' : 'da') + '"><header class="mdr-header"><div>'
      + '<div class="mdr-brand"><img class="mdr-brand-mark" src="./brand/mark.png" alt="" width="28" height="28" /><span class="mdr-brand-name">TraceDok</span></div><h2>Kunderapport</h2><p>' + field(typeLabel)
      + '</p></div><dl class="mdr-header-meta">' + definition('Rapportnr.', field(doc.number))
      + definition('Måledato', date(doc.date)) + '</dl></header>'
      + '<section class="mdr-section"><h3>' + t('Opgave og instrument', 'Oppdrag og instrument') + '</h3><dl class="mdr-grid">'
      + definition('Kunde', field(doc.customer))
        + (present(doc.customerOrderNumber) ? definition('Kundens ordrenummer', field(doc.customerOrderNumber)) : '') + definition(t('Anlæg / placering', 'Anlegg / plassering'), field(doc.site))
      + definition('Tekniker', field(doc.technician)) + definition('Instrument-TAG', field(doc.tag))
      + definition(t('Instrument / model', 'Instrument / modell'), field(doc.instrument)) + definition('Serienummer', field(doc.serial))
      + (!ph && present(doc.quantity) ? definition('Målestørrelse', field(doc.quantity)) : '') + '</dl></section>'
      + '<section class="mdr-section"><h3>Måleresultater</h3>'
      + '<div class="mdr-result"><div><span class="mdr-label">Samlet vurdering</span>' + status(overallStatus)
      + '</div><div><span class="mdr-label">' + t('Tilladt afvigelse', 'Tillatt avvik') + '</span><strong>' + limit + '</strong></div></div>' + toleranceExplanation
      + '<table class="mdr-table"><thead><tr>' + columns.map(c => '<th scope="col">' + c + '</th>').join('')
      + '</tr></thead><tbody>' + (readings || '<tr><td colspan="' + columns.length + '">'
        + t('Ingen registrerede målepunkter', 'Ingen registrerte målepunkter') + '</td></tr>')
      + '</tbody></table>' + caption + '</section>' + references + adjustment
      + note(t('Udført arbejde', 'Utført arbeid'), doc.work)
      + note(t('Bemærkning til kunden', 'Merknad til kunden'), doc.customerNote) + '</article>';
  }

  window.MeasureReport = Object.freeze({ render });
})();
