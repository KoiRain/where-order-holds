const UNITS = [
  [1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K'],
] as const

/** HUD only: leave balances untouched and never round up to the next unit. */
export function formatResourceAmount(value: number): string {
  const amount = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0
  if (amount <= 1000) return String(amount)
  if (amount >= 1e18) {
    // Finite JS numbers fit in at most five characters here (e.g. 1e308).
    const [mantissa, exponent] = amount.toExponential().split('e+')
    return `${mantissa![0]}e${exponent}`
  }
  for (const [scale, suffix] of UNITS) {
    if (amount < scale) continue
    const scaled = amount / scale
    const shown = scaled < 10 ? Math.floor(amount / (scale / 10)) / 10 : Math.floor(scaled)
    return `${shown}${suffix}`
  }
  return String(amount)
}
