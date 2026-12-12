/** Follow the sampled knot of the title chart; the incoming survey has its own deceleration. */
export const PASSAGE_MS = 1240
const unit = (v: number) => Math.max(0, Math.min(1, v))
const ease = (v: number) => { const x = unit(v); return x * x * (3 - 2 * x) }
export function passageFrame(progress: number, focus: {x:number; y:number}, view: {width:number; height:number}) {
  const t = unit(progress), advance = ease((t - .06) / .83), track = ease(t / .78)
  const bank = Math.sin(Math.PI * track), settle = 1 - ease((t - .48) / .52)
  return {
    dx: (view.width / 2 - focus.x) * track + Math.min(42, view.width * .027) * bank,
    dy: (view.height / 2 - focus.y) * track - Math.min(20, view.height * .024) * bank,
    scale: 1 + 5.8 * advance, roll: 5.8 * bank - 3.5 * advance,
    ink: 1 - ease((t - .57) / .38), surveyScale: 1 + .36 * settle,
    surveyY: settle ? -38 * settle : 0, surveyRoll: settle ? -3.5 * settle : 0,
  }
}
