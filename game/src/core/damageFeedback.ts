import type { Form } from './vfx6'

export const DAMAGE_KIND_LABELS = {
  physical: '物理', energy: '能量', blast: '爆炸', frost: '冰霜',
  burn: '燃烧', arc: '电弧', ion: '离子',
} as const
export type DamageKind = keyof typeof DAMAGE_KIND_LABELS
export function isDamageKind(value: unknown): value is DamageKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(DAMAGE_KIND_LABELS, value)
}

export const DAMAGE_FEEDBACK = {
  colors: {
    physical: '#c6cbd2',
    energy: '#7fe6ff',
    blast: '#ff4141',
    frost: '#4678e4',
    burn: '#ff7837',
    arc: '#f8d34f',
    ion: '#c387ff',
  } satisfies Record<DamageKind, string>,
  minFontSize: 9,
  maxFontSize: 18,
  baseFontSize: 10,
  damageFontGain: 2.2,
  crowdRadius: 34,
  crowdPenalty: 0.15,
  labelLifeMs: 720,
  maxLabels: 180,
  pulseThreshold: 500,
  pulseMinMs: 100,
  pulseMaxMs: 200,
  pulseRangeDamage: 2000,
  pulsePeakScale: 0.45,
} as const

export function damageKindOf(form?: Partial<Form>): DamageKind {
  if (!form) return 'physical'
  if (form.damageKind) return form.damageKind
  if (form.ice) return 'frost'
  if (form.jar) return 'burn'
  if (form.explosive) return 'blast'
  if (form.glow === 'arc') return 'arc'
  if (form.ion) return 'ion'
  if (form.plasmaCore || form.glow === 'plasma') return 'burn'
  if (form.glow === 'pulse') return 'energy'
  return 'physical'
}

export function damageFontSize(damage: number, nearbyLabels: number): number {
  const amount = Math.max(0, Number.isFinite(damage) ? damage : 0)
  const crowd = Math.max(0, Number.isFinite(nearbyLabels) ? nearbyLabels : 0)
  const damageSize = Math.min(DAMAGE_FEEDBACK.maxFontSize,
    DAMAGE_FEEDBACK.baseFontSize + Math.log10(1 + amount) * DAMAGE_FEEDBACK.damageFontGain)
  const densityFactor = 1 / (1 + crowd * DAMAGE_FEEDBACK.crowdPenalty)
  return DAMAGE_FEEDBACK.minFontSize + (damageSize - DAMAGE_FEEDBACK.minFontSize) * densityFactor
}

export function damagePulseDurationMs(damage: number): number {
  if (!(damage > DAMAGE_FEEDBACK.pulseThreshold)) return 0
  const progress = Math.min(
    1,
    (damage - DAMAGE_FEEDBACK.pulseThreshold) / DAMAGE_FEEDBACK.pulseRangeDamage,
  )
  return Math.round(
    DAMAGE_FEEDBACK.pulseMinMs +
      progress * (DAMAGE_FEEDBACK.pulseMaxMs - DAMAGE_FEEDBACK.pulseMinMs),
  )
}

export function damagePulseScale(ageMs: number, durationMs: number): number {
  if (!(durationMs > 0)) return 1
  const t = Math.min(1, Math.max(0, ageMs / durationMs))
  return 1 - 0.18 * (1 - t) + DAMAGE_FEEDBACK.pulsePeakScale * Math.sin(t * Math.PI)
}