import { describe, expect, it } from 'vitest'
import { DEFAULT_FORM } from '../src/core/vfx6'
import {
  DAMAGE_FEEDBACK,
  damageFontSize,
  damageKindOf,
  damagePulseDurationMs,
  damagePulseScale,
} from '../src/core/damageFeedback'

describe('damage floating-number feedback', () => {
  it('classifies the visible projectile damage forms', () => {
    expect(damageKindOf(DEFAULT_FORM)).toBe('physical')
    expect(damageKindOf({ ...DEFAULT_FORM, glow: 'arc' })).toBe('arc')
    expect(damageKindOf({ ...DEFAULT_FORM, ion: true, glow: 'plasma' })).toBe('ion')
    expect(damageKindOf({ ...DEFAULT_FORM, jar: true, explosive: true })).toBe('burn')
    expect(damageKindOf({ ...DEFAULT_FORM, glow: 'pulse' })).toBe('energy')
    expect(damageKindOf({ ...DEFAULT_FORM, explosive: true })).toBe('blast')
    expect(damageKindOf({ ...DEFAULT_FORM, ice: true })).toBe('frost')
    expect(damageKindOf(undefined)).toBe('physical')
  })

  it('keeps the damage types visually distinct', () => {
    const colors = Object.values(DAMAGE_FEEDBACK.colors)
    expect(new Set(colors).size).toBe(7)
  })

  it('grows with damage and shrinks as nearby labels crowd it', () => {
    expect(damageFontSize(100, 0)).toBeGreaterThan(damageFontSize(10, 0))
    expect(damageFontSize(100, 2)).toBeLessThan(damageFontSize(100, 0))
    expect(damageFontSize(100, 100)).toBeGreaterThanOrEqual(DAMAGE_FEEDBACK.minFontSize)
    expect(damageFontSize(Number.MAX_VALUE, 0)).toBeLessThanOrEqual(DAMAGE_FEEDBACK.maxFontSize)
  })

  it('animates only damage above 500, over 100 to 200ms', () => {
    expect(damagePulseDurationMs(500)).toBe(0)
    expect(damagePulseDurationMs(501)).toBe(100)
    expect(damagePulseDurationMs(1500)).toBe(150)
    expect(damagePulseDurationMs(2500)).toBe(200)
    expect(damagePulseDurationMs(100_000)).toBe(200)
  })

  it('overshoots briefly, then settles by the end of the pulse', () => {
    const duration = damagePulseDurationMs(900)
    expect(damagePulseScale(0, duration)).toBeLessThan(1)
    expect(damagePulseScale(duration * 0.68, duration)).toBeGreaterThan(1)
    expect(damagePulseScale(duration, duration)).toBe(1)
    expect(damagePulseScale(0, 0)).toBe(1)
  })
})