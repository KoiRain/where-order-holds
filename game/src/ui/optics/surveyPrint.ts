import type { SignalProject, SignalSurvey } from './signalProjection'

// A relief print: cut successive leaves out of the same sampled surface the pins use.
// Cut ends and engraving masks are world-space, so panning never reseeds the marks.
export function printSurvey(ctx: CanvasRenderingContext2D, survey: SignalSurvey, project: SignalProject,
  area: { left: number; top: number; right: number; bottom: number }) {
  const { mesh, contours } = survey.surface
  const spine = (u: number) => .48 + .17 * Math.sin(u * 3.7) - .08 * Math.sin(u * 8 + .3)
  const wash = ctx.createLinearGradient(0, area.top, 0, area.bottom)
  wash.addColorStop(0, '#151a1a'); wash.addColorStop(.55, '#283330'); wash.addColorStop(1, '#171d1c')
  ctx.fillStyle = wash
  ctx.fillRect(area.left, area.top, area.right - area.left, area.bottom - area.top)
  for (let r = 0; r < mesh.length; r += 2) {
    const row = mesh[r], v = row[0].v, front = survey.frontAt(v)
    const top = new Path2D(), edge = new Path2D(), fault = new Path2D(), dots = new Path2D()
    for (let i = 0; i < row.length - 1; i++) {
      const a = row[i], b = row[i+1], p = project(a.u,v,a.h), q = project(b.u,v,b.h)
      if (q.x < area.left || p.x > area.right || p.y < area.top-100 || p.y > area.bottom+100) continue
      const distance = Math.abs(v - spine(a.u)), phase = Math.sin(a.u*12 + v*7) + .42*Math.cos(v*22-a.u*4)
      if (distance > .29 + .055*phase || phase < -.92) {
        if (i%2===0 && r%4===0) dots.rect(p.x,p.y,1.4,1.4)
        continue
      }
      const tear = Math.abs(a.u-front-.04*Math.sin(v*29)) < .065 && Math.cos(v*18) > -.45
      const depth = 2.5 + 9*Math.max(0, .65+a.h) * (1-Math.min(1,distance*3))
      top.moveTo(p.x,p.y); top.lineTo(q.x,q.y); top.lineTo(q.x,q.y+depth); top.lineTo(p.x,p.y+depth); top.closePath()
      const lip = tear ? fault : edge
      lip.moveTo(p.x,p.y); lip.lineTo(q.x,q.y+(tear ? 3*Math.sin(i+r) : 0))
    }
    ctx.fillStyle = r%8 ? '#354541' : '#51645e'; ctx.fill(top)
    ctx.lineWidth = r%8 ? .95 : 1.7; ctx.strokeStyle = r%8 ? '#788e83' : '#b4cfc1'; ctx.stroke(edge)
    ctx.lineWidth = 2; ctx.strokeStyle = '#c2415e'; ctx.stroke(fault)
    ctx.fillStyle = '#62726d'; ctx.fill(dots)
  }
  // Broken elevation loops follow the relief, not a screen-space grid.
  const loops = new Path2D(), rule = new Path2D()
  for (const {a,b} of contours) {
    if (Math.abs(a.v-spine(a.u)) > .35 || Math.sin(a.u*10-a.v*11+a.h*4)<-.18) continue
    const p=project(a.u,a.v,a.h), q=project(b.u,b.v,b.h)
    loops.moveTo(p.x,p.y); loops.lineTo(q.x,q.y)
  }
  ctx.strokeStyle='#a8cfbe77'; ctx.lineWidth=.85; ctx.stroke(loops)
  for (let r=0;r<mesh.length;r+=3) {
    const v=mesh[r][0].v, u=survey.frontAt(v), p=project(u,v,survey.heightAt(u,v))
    const w=v+.018, k=survey.frontAt(w), q=project(k,w,survey.heightAt(k,w))
    rule.moveTo(p.x,p.y); rule.lineTo(q.x,q.y)
    if(r%12===0){rule.moveTo(q.x-4,q.y+1);rule.lineTo(q.x+4,q.y-1)}
  }
  ctx.strokeStyle='#c2415eb8'; ctx.lineWidth=1.1; ctx.stroke(rule)
}

// The cut is fixed; the ink on it is not. Narrow dashes crawl along the ridges and
// the elevation loops, and one bead travels each leaf, so the survey reads as running
// water rather than a printed plate. Only marks inside the visible band are built.
export function flowSurvey(ctx: CanvasRenderingContext2D, survey: SignalSurvey, project: SignalProject,
  area: { left: number; top: number; right: number; bottom: number }, t: number, still: boolean) {
  if (still) return
  const { mesh, contours } = survey.surface
  const spine = (u: number) => .48 + .17 * Math.sin(u * 3.7) - .08 * Math.sin(u * 8 + .3)
  const inside = (x: number, y: number) =>
    x > area.left - 32 && x < area.right + 32 && y > area.top - 32 && y < area.bottom + 32
  ctx.save()
  ctx.lineCap = 'butt'
  const ridge = new Path2D(), bead = new Path2D()
  for (let r = 0; r < mesh.length; r += 3) {
    const row = mesh[r], v = row[0].v
    let open = false
    for (let i = 0; i < row.length - 1; i++) {
      const a = row[i], b = row[i + 1]
      if (Math.abs(v - spine(a.u)) > .3) { open = false; continue }
      const p = project(a.u, v, a.h), q = project(b.u, v, b.h)
      if (!inside(p.x, p.y)) { open = false; continue }
      if (!open) { ridge.moveTo(p.x, p.y); open = true } else ridge.lineTo(p.x, p.y)
      if (i % 2 === 0) ridge.lineTo(q.x, q.y)
    }
    const walk = (t * .05 + r * .0183) % 1
    const u = .16 + walk * .74, h = survey.heightAt(u, v)
    const mark = project(u, v, h)
    if (Math.abs(v - spine(u)) < .3 && inside(mark.x, mark.y)) bead.rect(mark.x, mark.y - 1.1, 2.2, 2.2)
  }
  ctx.setLineDash([7, 39])
  ctx.lineDashOffset = -t * 34
  ctx.strokeStyle = '#bfe8da30'; ctx.lineWidth = 1.1; ctx.stroke(ridge)
  ctx.lineDashOffset = -t * 34 + 23
  ctx.strokeStyle = '#d8fbec8f'; ctx.lineWidth = 1.3; ctx.stroke(ridge)
  ctx.setLineDash([])
  ctx.fillStyle = '#effff5c9'; ctx.fill(bead)
  const loops = new Path2D()
  for (const { a, b } of contours) {
    if (Math.abs(a.v - spine(a.u)) > .35) continue
    const p = project(a.u, a.v, a.h), q = project(b.u, b.v, b.h)
    if (!inside(p.x, p.y)) continue
    loops.moveTo(p.x, p.y); loops.lineTo(q.x, q.y)
  }
  ctx.setLineDash([5, 23])
  ctx.lineDashOffset = t * 17
  ctx.strokeStyle = '#a9d4c2a8'; ctx.lineWidth = .95; ctx.stroke(loops)
  ctx.setLineDash([])
  const front = new Path2D()
  for (let r = 0; r < mesh.length; r += 2) {
    const v = mesh[r][0].v, u = survey.frontAt(v), p = project(u, v, survey.heightAt(u, v))
    if (inside(p.x, p.y)) front.rect(p.x - 1, p.y - 1, 2.4, 2.4)
  }
  ctx.fillStyle = '#e0647fbd'; ctx.fill(front)
  ctx.restore()
}
