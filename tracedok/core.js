(() => {
  'use strict';
  const text = value => String(value ?? '').trim();
  const labels = {sampling: 'pH-prøver fra tanken', calibration: 'pH-kalibrering', check: 'pH-kontrol', general: 'Anden måling'};
  const statuses = {missing: 'Ufuldstændig', unrated: 'Ikke vurderet', pass: 'Inden for tolerance', fail: 'Uden for tolerance'};
  const formatter = new Intl.NumberFormat('da-DK', {maximumSignificantDigits: 17, useGrouping: false});
  function parseNumber(value) {
    const raw = text(value).replace(',', '.');
    if (raw.length > 80 || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return null;
    const number = Number(raw);
    return Number.isFinite(number) ? number : null;
  }
  // Compare the entered decimal values exactly at the tolerance boundary.
  function scaled(values) {
    const parts = values.map(v => text(v).replace(',', '.').split('.'));
    const places = Math.max(...parts.map(p => (p[1] || '').length));
    return {places, values: parts.map(([whole, fraction = '']) =>
      BigInt((whole || '0') + fraction.padEnd(places, '0')))};
  }
  function delta(point) {
    if ([point.reading, point.reference].some(v => parseNumber(v) === null)) return null;
    const data = scaled([point.reading, point.reference]);
    return Number(data.values[0] - data.values[1]) / (10 ** data.places);
  }
  function invalidOptional(value) {
    return text(value) !== '' && parseNumber(value) === null;
  }
  function pointStatus(point, doc) {
    if (parseNumber(point.reading) === null || invalidOptional(point.temp) ||
        (doc.type === 'calibration' && invalidOptional(point.before))) return 'missing';
    const withTolerance = text(doc.tolerance) !== '';
    if (doc.type === 'general' && !withTolerance && !text(point.reference)) return 'unrated';
    if (parseNumber(point.reference) === null) return 'missing';
    if (!withTolerance) return 'unrated';
    const limit = parseNumber(doc.tolerance);
    if (limit === null || limit < 0) return 'missing';
    const {values: [actual, reference, tolerance]} = scaled([point.reading, point.reference, doc.tolerance]);
    const difference = actual - reference;
    return (difference < 0n ? -difference : difference) <= tolerance ? 'pass' : 'fail';
  }
  function overall(doc) {
    if (doc.type === 'sampling') return window.SamplingCore.overall(doc);
    const states = doc.points.map(point => pointStatus(point, doc));
    if (doc.type === 'calibration' && [doc.slope, doc.zero].some(invalidOptional)) return 'missing';
    if (!states.length || states.includes('missing')) return 'missing';
    if (states.includes('fail')) return 'fail';
    if (states.includes('unrated')) return 'unrated';
    return 'pass';
  }
  function dateLabel(iso) {
    if (!/^\d{4}-\d\d-\d\d$/.test(text(iso))) return '—';
    const [y,m,d] = iso.split('-'); return d + '.' + m + '.' + y;
  }
  window.MeasureCore = {parseNumber, delta, pointStatus, overall, dateLabel,
    formatNumber: number => Number.isFinite(number) ? formatter.format(number) : '—',
    unit: doc => doc.type === 'general' ? text(doc.unit) : 'pH',
    typeLabel: doc => labels[doc.type] || 'Måling', statusLabel: status => statuses[status] || statuses.missing};
})();
