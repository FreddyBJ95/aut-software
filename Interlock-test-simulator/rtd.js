// IEC 60751 nominal platinum RTD curve, in °C and Ω.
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
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (resistance(mid, r0) < ohms) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
