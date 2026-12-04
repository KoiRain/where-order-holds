// 同一张网的展开尺寸、碰撞与渲染共用。数值单位为格、秒。
export const NET_LOOK = { folded: 0.10, open: 0.38, unfurl: 0.16, gather: 0.30, caught: 0.5, fade: 0.25 }
export const OIL = { radius: 1.5, life: 3, flameLife: 0.2, burnStep: 0.5 }
export function netOpening(age: number): number {
  const t = Math.max(0, Math.min(1, age / NET_LOOK.unfurl))
  return t * (2 - t)
}
export function netHalfWidth(age: number): number {
  return NET_LOOK.folded + (NET_LOOK.open - NET_LOOK.folded) * netOpening(age)
}
