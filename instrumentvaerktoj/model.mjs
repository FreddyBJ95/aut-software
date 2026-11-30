export const pressureUnits = { bar: 100000, mbar: 100, Pa: 1, kPa: 1000, MPa: 1000000, psi: 6894.757293168 };
export const signalRanges = { '4–20 mA': [4, 20, 'mA'], '0–20 mA': [0, 20, 'mA'], '0–10 V': [0, 10, 'V'], '1–5 V': [1, 5, 'V'] };
export const gravity = 9.80665;

export function parseNumber(value) {
  const str = String(value ?? '').trim().replace('−', '-').replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(str)) return NaN;
  return Number(str);
}

export function resistance(temp, r0) {
  if (!Number.isFinite(temp) || temp < -200 || temp > 850 || ![100, 1000].includes(r0)) return NaN;
  const cold = temp < 0 ? -4.183e-12 * (temp - 100) * temp ** 3 : 0;
  return r0 * (1 + 3.9083e-3 * temp - 5.775e-7 * temp ** 2 + cold);
}

export function temperature(ohms, r0) {
  let lo = -200, hi = 850;
  const min = resistance(lo, r0), max = resistance(hi, r0);
  if (![ohms, min, max].every(Number.isFinite)) return NaN;
  // Accept the two-decimal values displayed at the limits.
  if (ohms < Math.min(min, Number(min.toFixed(2))) || ohms > Math.max(max, Number(max.toFixed(2)))) return NaN;
  if (ohms === r0) return 0;
  if (ohms <= min) return lo;
  if (ohms >= max) return hi;
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (resistance(mid, r0) < ohms) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function signal(value, lower, upper, range, fromSignal) {
  const [min, max] = range;
  if (lower === upper || ![value, lower, upper].every(Number.isFinite)) return null;
  const fraction = fromSignal ? (value - min) / (max - min) : (value - lower) / (upper - lower);
  return { value: fromSignal ? lower + fraction * (upper - lower) : min + fraction * (max - min), percent: fraction * 100 };
}

export function hydro(value, density, fromPressure) {
  if (value < 0 || density <= 0 || ![value, density].every(Number.isFinite)) return NaN;
  return fromPressure ? value * 100 / (density * gravity) : value * density * gravity / 100;
}

export function pressure(value, from, to) {
  return value * pressureUnits[from] / pressureUnits[to];
}

export function deviation(measured, reference, tolerance) {
  if (![measured, reference, tolerance].every(Number.isFinite) || tolerance < 0) return null;
  const error = measured - reference;
  const epsilon = Number.EPSILON * Math.max(1, Math.abs(measured), Math.abs(reference), tolerance) * 4;
  return { error, within: Math.abs(error) <= tolerance + epsilon };
}

export function ohm(a, b, pair) {
  if (![a, b].every(Number.isFinite) || b <= 0 || a < 0) return null;
  const voltage = pair === 'ir' ? a / 1000 * b : a;
  const current = pair === 'ui' ? b / 1000 : pair === 'ir' ? a / 1000 : a / b;
  const resistance = pair === 'ui' ? voltage / current : b;
  return { voltage, milliamps: current * 1000, resistance, watts: voltage * current };
}
