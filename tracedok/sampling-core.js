(() => {
  'use strict';

  const core = window.MeasureCore;
  const text = value => String(value ?? '').trim();
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const idPattern = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
  const decimalPattern = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  const samplingFields = ['offset', 'methodNote', 'labInstrument', 'labCalibrationDate', 'labCalibrationRef'];
  const transmitterFields = ['id', 'tag', 'model', 'serial'];
  const sampleFields = ['id', 'label', 'tankAt', 'labAt', 'labReading', 'tankTemp', 'labTemp', 'note'];
  const adjustmentFields = ['sampleId', 'decision', 'before', 'after', 'at', 'reason'];

  function newAdjustment() {
    return {sampleId: '', referenceTransmitterId: '', decision: 'pending', before: '', after: '', at: '', reason: ''};
  }

  function newSample(unique, transmitters, label) {
    return {
      id: unique(), label, tankAt: '', labAt: '', labReading: '', tankTemp: '', labTemp: '', note: '',
      readings: Object.fromEntries(transmitters.map(transmitter => [transmitter.id, '']))
    };
  }

  function create(unique) {
    const transmitters = ['Transmitter X', 'Transmitter Y'].map(tag => ({
      id: unique(), tag, model: '', serial: ''
    }));
    return {
      offset: '2.00', methodNote: '', labInstrument: '', labCalibrationDate: '', labCalibrationRef: '',
      transmitters,
      samples: [newSample(unique, transmitters, 'Prøve 1')],
      adjustments: Object.fromEntries(transmitters.map(transmitter => [transmitter.id, newAdjustment()]))
    };
  }

  function stringFields(value, fields) {
    return object(value) && fields.every(field => own(value, field) && typeof value[field] === 'string');
  }

  function adjustmentEntry(sampling, transmitterId) {
    const entries = sampling?.adjustments;
    return object(entries) && own(entries, transmitterId) && object(entries[transmitterId])
      ? entries[transmitterId] : null;
  }

  function referenceId(entry) {
    if (!entry || !own(entry, 'referenceTransmitterId')) return '';
    return typeof entry.referenceTransmitterId === 'string' ? entry.referenceTransmitterId : null;
  }

  function canReference(transmitterId, candidateId, doc) {
    const sampling = doc?.sampling;
    if (!Array.isArray(sampling?.transmitters)) return false;
    const ids = new Set(sampling.transmitters.map(transmitter => transmitter?.id));
    if (!ids.has(transmitterId) || !ids.has(candidateId) || transmitterId === candidateId) return false;
    const visited = new Set([transmitterId]);
    let currentId = candidateId;
    while (currentId) {
      if (!ids.has(currentId) || visited.has(currentId)) return false;
      const entry = adjustmentEntry(sampling, currentId);
      if (!entry) return false;
      visited.add(currentId);
      currentId = referenceId(entry);
      if (currentId === null) return false;
    }
    return true;
  }

  function dependents(sampling, transmitterId) {
    const transmitters = Array.isArray(sampling?.transmitters) ? sampling.transmitters : [];
    if (!transmitters.some(transmitter => transmitter?.id === transmitterId)) return [];
    const queue = [transmitterId];
    const visited = new Set(queue);
    for (let index = 0; index < queue.length; index++) {
      for (const transmitter of transmitters) {
        const id = transmitter?.id;
        if (!visited.has(id) && referenceId(adjustmentEntry(sampling, id)) === queue[index]) {
          visited.add(id);
          queue.push(id);
        }
      }
    }
    return queue.slice(1);
  }

  function invalidate(sampling, transmitterIds) {
    if (!Array.isArray(transmitterIds) || !Array.isArray(sampling?.transmitters)) return [];
    const validIds = new Set(sampling.transmitters.map(transmitter => transmitter?.id));
    const affected = new Set();
    for (const id of transmitterIds) {
      if (!validIds.has(id)) continue;
      affected.add(id);
      for (const dependent of dependents(sampling, id)) affected.add(dependent);
    }
    const reset = [];
    for (const id of affected) {
      const entry = adjustmentEntry(sampling, id);
      if (entry && entry.decision !== 'pending') {
        entry.decision = 'pending';
        reset.push(id);
      }
    }
    return reset;
  }

  function validDate(value, withTime = false) {
    if (value === '') return true;
    const pattern = withTime
      ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/
      : /^(\d{4})-(\d{2})-(\d{2})$/;
    const parts = pattern.exec(value);
    if (!parts) return false;
    const [year, month, day] = parts.slice(1, 4).map(Number);
    const hour = Number(parts[4] ?? 0), minute = Number(parts[5] ?? 0), second = Number(parts[6] ?? 0);
    const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthDays = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    return year >= 1 && month >= 1 && month <= 12 && day >= 1 && day <= monthDays[month - 1]
      && hour < 24 && minute < 60 && second < 60;
  }

  function validate(sampling) {
    try {
      if (!stringFields(sampling, samplingFields) || !validDate(sampling.labCalibrationDate)
          || !Array.isArray(sampling.transmitters) || !Array.isArray(sampling.samples)
          || !object(sampling.adjustments)) return false;

      const ids = new Set();
      const transmitterIds = new Set();
      for (const transmitter of sampling.transmitters) {
        if (!stringFields(transmitter, transmitterFields) || !idPattern.test(transmitter.id)
            || ids.has(transmitter.id)) return false;
        ids.add(transmitter.id);
        transmitterIds.add(transmitter.id);
      }

      const sampleIds = new Set();
      for (const sample of sampling.samples) {
        if (!stringFields(sample, sampleFields) || !idPattern.test(sample.id) || ids.has(sample.id)
            || !validDate(sample.tankAt, true) || !validDate(sample.labAt, true)
            || !object(sample.readings)) return false;
        const readingIds = Object.keys(sample.readings);
        if (readingIds.length !== transmitterIds.size || !readingIds.every(id =>
          transmitterIds.has(id) && typeof sample.readings[id] === 'string')) return false;
        ids.add(sample.id);
        sampleIds.add(sample.id);
      }

      const adjustmentIds = Object.keys(sampling.adjustments);
      if (adjustmentIds.length !== transmitterIds.size) return false;
      return adjustmentIds.every(id => {
        const entry = sampling.adjustments[id];
        return transmitterIds.has(id) && stringFields(entry, adjustmentFields)
          && ['pending', 'adjusted', 'unchanged'].includes(entry.decision)
          && (entry.sampleId === '' || sampleIds.has(entry.sampleId)) && validDate(entry.at, true)
          && referenceId(entry) !== null
          && (referenceId(entry) === '' || canReference(id, referenceId(entry), {sampling}));
      });
    } catch {
      return false;
    }
  }

  // Decimal coefficients keep all entered digits exact, including tolerance boundaries.
  function decimal(value, input = true) {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const raw = text(value).replace(',', '.');
    if (input ? core.parseNumber(value) === null : !decimalPattern.test(raw)) return null;
    const negative = raw.startsWith('-');
    const [whole, fraction = ''] = raw.replace(/^[+-]/, '').split('.');
    const coefficient = BigInt((whole || '0') + fraction) * (negative ? -1n : 1n);
    return {coefficient, places: fraction.length};
  }

  function combine(left, right, sign = 1n) {
    if (!left || !right) return null;
    const places = Math.max(left.places, right.places);
    const coefficient = left.coefficient * 10n ** BigInt(places - left.places)
      + sign * right.coefficient * 10n ** BigInt(places - right.places);
    return {coefficient, places};
  }

  function canonical(value) {
    if (!value) return null;
    const negative = value.coefficient < 0n;
    const digits = (negative ? -value.coefficient : value.coefficient).toString().padStart(value.places + 1, '0');
    const whole = value.places ? digits.slice(0, -value.places) : digits;
    const fraction = value.places ? digits.slice(-value.places).replace(/0+$/, '') : '';
    return (negative ? '-' : '') + whole + (fraction ? '.' + fraction : '');
  }

  function add(left, right) {
    return canonical(combine(decimal(left), decimal(right)));
  }

  function subtract(left, right) {
    return canonical(combine(decimal(left), decimal(right), -1n));
  }

  function display(value, signed = false) {
    // Results may contain more characters than either accepted input.
    const parsed = decimal(value, false);
    if (!parsed) return '—';
    const [whole, fraction = ''] = canonical(parsed).split('.');
    const places = Math.max(2, parsed.places);
    const prefix = signed && parsed.coefficient > 0n ? '+' : '';
    return prefix + whole + ',' + fraction.padEnd(places, '0');
  }

  function originalReading(sample, transmitterId) {
    return object(sample?.readings) && own(sample.readings, transmitterId)
      ? decimal(sample.readings[transmitterId]) : null;
  }

  function targetValue(sample, sampling) {
    return combine(decimal(sample?.labReading), decimal(sampling?.offset), -1n);
  }

  function expected(sample, transmitterId, sampling) {
    return canonical(combine(originalReading(sample, transmitterId), decimal(sampling?.offset)));
  }

  function target(sample, sampling) {
    return canonical(targetValue(sample, sampling));
  }

  function invalidOptional(value) {
    return text(value) !== '' && decimal(value) === null;
  }

  function validTemperatures(sample) {
    return !invalidOptional(sample?.tankTemp) && !invalidOptional(sample?.labTemp);
  }

  function rate(difference, tolerance) {
    if (!difference) return 'missing';
    if (text(tolerance) === '') return 'unrated';
    const limit = decimal(tolerance);
    if (!limit || limit.coefficient < 0n) return 'missing';
    const magnitude = {...difference, coefficient: difference.coefficient < 0n
      ? -difference.coefficient : difference.coefficient};
    return combine(magnitude, limit, -1n).coefficient <= 0n ? 'pass' : 'fail';
  }

  function comparison(sample, transmitterId, doc) {
    const original = originalReading(sample, transmitterId);
    const desired = targetValue(sample, doc?.sampling);
    const difference = combine(original, desired, -1n);
    return {
      expected: canonical(combine(original, decimal(doc?.sampling?.offset))),
      target: canonical(desired),
      error: canonical(difference),
      correction: canonical(combine(desired, original, -1n)),
      status: validTemperatures(sample) ? rate(difference, doc?.tolerance) : 'missing'
    };
  }

  function resolveSource(transmitterId, sampling) {
    const unresolved = {sample: null, target: null};
    if (!Array.isArray(sampling?.transmitters)) return unresolved;
    const ids = new Set(sampling.transmitters.map(transmitter => transmitter?.id));
    const visited = new Set();
    const chain = [];
    let currentId = transmitterId;
    while (currentId) {
      if (!ids.has(currentId) || visited.has(currentId)) return unresolved;
      const entry = adjustmentEntry(sampling, currentId);
      if (!entry) return unresolved;
      visited.add(currentId);
      chain.push(entry);
      const nextId = referenceId(entry);
      if (nextId === null) return unresolved;
      if (nextId) {
        currentId = nextId;
        continue;
      }

      const sample = entry.sampleId && Array.isArray(sampling.samples)
        ? sampling.samples.find(item => item?.id === entry.sampleId) || null : null;
      let desired = targetValue(sample, sampling);
      // Each subsequent instrument uses its immediate reference's registered after reading.
      for (let index = chain.length - 1; index > 0; index--) {
        const source = chain[index];
        desired = desired && source.decision === 'adjusted' ? decimal(source.after) : null;
      }
      return {sample, target: desired};
    }
    return unresolved;
  }

  function adjustment(transmitterId, doc) {
    const sampling = doc?.sampling;
    const entry = adjustmentEntry(sampling, transmitterId);
    const sourceId = referenceId(entry);
    const referenceTransmitter = sourceId && sourceId !== transmitterId && Array.isArray(sampling?.transmitters)
      ? sampling.transmitters.find(transmitter => transmitter?.id === sourceId) || null : null;
    const referenceAfter = referenceTransmitter ? decimal(adjustmentEntry(sampling, sourceId)?.after) : null;
    const resolved = resolveSource(transmitterId, sampling);
    const sample = resolved.sample;
    const original = originalReading(sample, transmitterId);
    const desired = resolved.target;
    const before = decimal(entry?.before);
    const after = decimal(entry?.after);
    const baseline = text(entry?.before) ? before : original;
    let finalValue = null;
    let complete = false;

    if (entry?.decision === 'adjusted') {
      finalValue = after;
      complete = before !== null && after !== null;
    }
    if (entry?.decision === 'unchanged') {
      finalValue = text(entry.after) ? after : baseline;
      complete = text(entry.reason) !== '' && finalValue !== null;
    }

    const remaining = combine(finalValue, desired, -1n);
    const valid = complete && original !== null && desired !== null && validTemperatures(sample)
      && !invalidOptional(entry?.before) && !invalidOptional(entry?.after);
    return {
      sample,
      referenceTransmitter,
      referenceAfter: canonical(referenceAfter),
      sourceReady: desired !== null && (referenceTransmitter !== null || original !== null),
      target: canonical(desired),
      recommended: canonical(combine(desired, baseline, -1n)),
      actual: entry?.decision === 'adjusted' ? canonical(combine(after, before, -1n)) : null,
      remaining: canonical(remaining),
      status: valid ? rate(remaining, doc?.tolerance) : 'missing'
    };
  }

  function overall(doc) {
    const sampling = doc?.sampling;
    if (doc?.type !== 'sampling' || !validate(sampling)
        || !sampling.samples.length || !sampling.transmitters.length) return 'missing';
    const completeSamples = sampling.samples.every(sample => sampling.transmitters.every(transmitter =>
      comparison(sample, transmitter.id, doc).status !== 'missing'));
    if (!completeSamples) return 'missing';

    // The original comparisons remain in the record; completion uses the documented final results.
    const states = sampling.transmitters.map(transmitter => adjustment(transmitter.id, doc).status);
    if (states.includes('missing')) return 'missing';
    if (states.includes('fail')) return 'fail';
    if (states.includes('unrated')) return 'unrated';
    return 'pass';
  }

  window.SamplingCore = {
    create, newSample, newAdjustment, validate, add, subtract, display,
    expected, target, comparison, adjustment, overall, canReference, dependents, invalidate
  };
})();
