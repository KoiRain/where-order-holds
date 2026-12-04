import { TILE_ANCHOR, TILE_NORMAL, TILE_ORE, TILE_PATH, TILE_SPAWN, TILE_VEIN, type FlowField, type Junction } from './types'

export interface NavMap {
  /** Omitted on existing maps: the sole ground layer is layer zero. */
  layer?: number
  cols: number
  rows: number
  tiles: ArrayLike<number>
  dirt: ArrayLike<number>
  anchorCell: number
  junctions?: Junction[]
}

export function openTerrain(tile: number, dirt: number): boolean {
  return tile === TILE_PATH || tile === TILE_SPAWN || tile === TILE_ORE || tile === TILE_VEIN || (tile === TILE_NORMAL && dirt > 0.001)
}

export interface Nav {
  map: NavMap
  terrain: Uint8Array
  closed: ReadonlySet<number>
  surface: Uint8Array
  towers: ReadonlySet<number>
  goals: Set<number>
  edges: [number, number][][]
  sectors: (number[][] | undefined)[]
  open: Distance
  breach: Distance
  variants: Map<string, Exit[]>
}
interface Distance { dist: Float64Array; next: Int32Array }
interface Exit { path: number[]; distance: number; weight: number; breaches: number; corridor: number[] }

export interface SurfacePosition { cell: number; layer: number }
export interface SurfaceConnection { from: SurfacePosition; to: SurfacePosition }
export const ROAD_NARROW = 1
export const ROAD_WIDE = 2
export const ROAD_PLAZA = 3
export const ROAD_JUNCTION = 4

export function cardinal(cell: number, cols: number, rows: number): number[] {
  if (cell < 0 || cell >= cols * rows) return []
  const x = cell % cols, y = Math.floor(cell / cols)
  const ns: number[] = []
  if (x > 0) ns.push(cell - 1)
  if (x + 1 < cols) ns.push(cell + 1)
  if (y > 0) ns.push(cell - cols)
  if (y + 1 < rows) ns.push(cell + cols)
  return ns
}

function diagonalClear(cols: number, a: number, b: number, allowed: (i: number) => boolean): boolean {
  return allowed(Math.floor(a / cols) * cols + b % cols) && allowed(Math.floor(b / cols) * cols + a % cols)
}

function field(nav: Nav, allowBreach: boolean, exclude?: ReadonlySet<number>): Distance {
  const dist = new Float64Array(nav.terrain.length).fill(Infinity)
  const next = new Int32Array(dist.length).fill(-1)
  // Dense flags avoid hash lookups and a closure for every diagonal of every search.
  const tower = new Uint8Array(dist.length)
  for (const c of nav.towers) tower[c] = 1
  const blocked = allowBreach ? new Uint8Array(dist.length) : tower.slice()
  if (exclude) for (const c of exclude) blocked[c] = 1

  // Parallel heap arrays preserve the original tie order without allocating a tuple per push.
  const cells: number[] = []
  const distances: number[] = []
  let size = 0
  const push = (cell: number, distance: number): void => {
    let i = size++
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (distances[parent] <= distance) break
      cells[i] = cells[parent]
      distances[i] = distances[parent]
      i = parent
    }
    cells[i] = cell
    distances[i] = distance
  }
  const { cols } = nav.map
  // Any simple route is shorter than this penalty. Prefer fewer blocked cells before distance.
  const penalty = dist.length * Math.SQRT2 + 1
  for (const goal of nav.goals) if (!blocked[goal]) {
    dist[goal] = tower[goal] ? penalty : 0
    push(goal, dist[goal])
  }
  while (size > 0) {
    const c = cells[0], d = distances[0]
    const endCell = cells[--size], endDistance = distances[size]
    if (size > 0) {
      let i = 0
      while (i * 2 + 1 < size) {
        let j = i * 2 + 1
        if (j + 1 < size && distances[j + 1] < distances[j]) j++
        if (distances[j] >= endDistance) break
        cells[i] = cells[j]
        distances[i] = distances[j]
        i = j
      }
      cells[i] = endCell
      distances[i] = endDistance
    }
    if (d !== dist[c]) continue
    const x = c % cols, row = c - x
    for (const edge of nav.edges[c]) {
      const n = edge[0], length = edge[1]
      if (blocked[n]) continue
      // Never use a tower or excluded cell as the inside of a diagonal corner.
      if (length > 1) {
        const nx = n % cols
        const first = row + nx, second = n - nx + x
        if (tower[c] || tower[n] || tower[first] || tower[second] || blocked[first] || blocked[second]) continue
      }
      const alt = d + length + (tower[n] ? penalty : 0)
      if (alt >= dist[n]) continue
      dist[n] = alt
      next[n] = c
      push(n, alt)
    }
  }
  return { dist, next }
}

function sameObstacles(a: ReadonlySet<number>, b: ReadonlySet<number>, terrain: Uint8Array, closed: ReadonlySet<number>): boolean {
  for (const c of a) if (terrain[c] && !closed.has(c) && !b.has(c)) return false
  for (const c of b) if (terrain[c] && !closed.has(c) && !a.has(c)) return false
  return true
}

/** `ground` is the unoccupied terrain. `previous`, if supplied, was built on that same ground. */
export function createNavigation(map: NavMap, towers: ReadonlySet<number> = new Set(), ground?: Nav, previous?: Nav): Nav {
  const { cols, rows, tiles, dirt, anchorCell } = map
  const terrain = ground?.terrain ?? Uint8Array.from(tiles, (t, i) => +openTerrain(t, dirt[i]))
  // A junction annotates traversable cells; it must never turn a wall into a doorway.
  const closed = ground?.closed ?? closedTerrain(map, terrain)
  // Towers outside traversable terrain affect live threat sensing, but do not change routes.
  const cached = previous ?? ground
  if (cached && sameObstacles(towers, cached.towers, terrain, closed)) {
    return { ...cached, towers }
  }
  if (ground && cached !== ground && sameObstacles(towers, ground.towers, terrain, closed)) {
    return { ...ground, towers }
  }
  const pass = (c: number) => terrain[c] && !closed.has(c)
  const goals = ground?.goals ?? new Set(tiles[anchorCell] === TILE_ANCHOR ? cardinal(anchorCell, cols, rows).filter(pass) : [])
  const edges = ground?.edges ?? Array.from(terrain, (_, c) => {
    const out: [number, number][] = []
    if (!pass(c)) return out
    const x = c % cols, y = Math.floor(c / cols)
    for (const n of cardinal(c, cols, rows)) if (pass(n)) out.push([n, 1])
    for (const dy of [-1, 1]) for (const dx of [-1, 1]) {
      if (x + dx < 0 || x + dx >= cols || y + dy < 0 || y + dy >= rows) continue
      const n = c + dx + dy * cols
      if (pass(c + dx) && pass(c + dy * cols) && pass(n)) out.push([n, Math.SQRT2])
    }
    return out
  })
  const sectorAt = (c: number): number[][] | undefined => {
    const list = edges[c]
    if (list.length < 2) return undefined
    const remaining = new Set(list.filter(([n, length]) => length === 1 || diagonalClear(cols, c, n, i => !towers.has(i))).map(([n]) => n))
    const groups: number[][] = []
    for (const c of remaining) {
      remaining.delete(c)
      const group = [c]
      groups.push(group)
      for (const u of group) for (const [v, length] of edges[u]) if (length === 1 && remaining.delete(v)) group.push(v)
    }
    return groups.length > 1 ? groups : undefined
  }
  const sectors = ground ? ground.sectors.slice() : edges.map((_, c) => sectorAt(c))
  if (ground) {
    // Only sectors beside a tower can lose a diagonal through that tower's cell.
    const affected = new Set<number>()
    for (const c of towers) if (pass(c)) for (const n of cardinal(c, cols, rows)) affected.add(n)
    for (const c of affected) sectors[c] = sectorAt(c)
  }
  const surface = new Uint8Array(terrain.length)
  for (let c = 0; c < surface.length; c++) if (pass(c) && !towers.has(c)) surface[c] = ROAD_NARROW
  // Mark the entire square, including its boundary and cells off the representative route.
  for (const size of [ROAD_WIDE, ROAD_PLAZA]) {
    for (let y = 0; y + size <= rows; y++) for (let x = 0; x + size <= cols; x++) {
      const first = y * cols + x
      if (!surface[first]) continue
      let open = true
      for (let dy = 0; open && dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        if (!surface[first + dy * cols + dx]) { open = false; break }
      }
      if (!open) continue
      for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) {
        surface[first + dy * cols + dx] = size
      }
    }
  }
  for (let c = 0; c < surface.length; c++) {
    if (surface[c] && (sectors[c]?.length ?? 0) > 2) surface[c] = ROAD_JUNCTION
  }
  for (const j of map.junctions ?? []) for (const g of j.groups) {
    for (const c of g.cells) if (surface[c]) surface[c] = ROAD_JUNCTION
  }
  const nav: Nav = { map, terrain, closed, surface, towers, goals, edges, sectors,
    open: { dist: new Float64Array(), next: new Int32Array() },
    breach: { dist: new Float64Array(), next: new Int32Array() }, variants: new Map() }
  nav.open = field(nav, false)
  nav.breach = towers.size ? field(nav, true) : nav.open
  return nav
}

function closedTerrain(map: NavMap, terrain: Uint8Array): Set<number> {
  const closed = new Set<number>()
  for (const junction of map.junctions ?? []) for (const group of junction.groups) {
    if (group.weight === 0) for (const c of group.cells) if (terrain[c]) closed.add(c)
  }
  return closed
}

export function asFlowField(nav: Nav): FlowField {
  const { dist, next } = nav.open
  const out = Int32Array.from(dist, d => Number.isFinite(d) ? Math.ceil(d) + 1 : -1)
  const hops = Int32Array.from(next)
  if (nav.map.tiles[nav.map.anchorCell] === TILE_ANCHOR) out[nav.map.anchorCell] = 0
  for (const goal of nav.goals) if (!nav.towers.has(goal)) hops[goal] = nav.map.anchorCell
  return { dist: out, next: hops }
}

function follow(f: Distance, start: number): number[] {
  if (!Number.isFinite(f.dist[start])) return []
  const out = [start]
  while (f.next[out[out.length - 1]] >= 0) out.push(f.next[out[out.length - 1]])
  return out
}

function connect(nav: Nav, start: number, groups: number[][], seen: Set<number>, allowBreach: boolean): Exit[] {
  const c = start, exits: Exit[] = []
  const all = groups.flat()
  for (const group of groups) {
    const deny = new Set(seen)
    deny.add(c)
    const others = all.filter(n => !group.includes(n))
    // Deny re-entry via the junction, not the other corridor: both branches may merge downriver.
    for (const n of others) deny.add(n)
    const f = field(nav, allowBreach, deny)
    let best: Exit | undefined
    for (const [n, length] of nav.edges[c]) {
      if (!group.includes(n) || deny.has(n) || !Number.isFinite(f.dist[n])) continue
      if (length > 1 && (nav.towers.has(n) ||
        !diagonalClear(nav.map.cols, c, n, i => !deny.has(i) && !nav.towers.has(i)))) continue
      const path = follow(f, n)
      if (!best || f.dist[n] + length < best.distance) best = {
        path, distance: f.dist[n] + length, breaches: path.filter(i => nav.towers.has(i)).length, weight: 1, corridor: group,
      }
    }
    if (best) exits.push(best)
  }
  // Only markers before the reconvergence of any two branches belong to this junction.
  const shared = new Map<number, number>()
  for (const e of exits) for (const p of e.path) shared.set(p, (shared.get(p) ?? 0) + 1)
  for (const j of nav.map.junctions ?? []) {
    const hits = exits.map(exit => {
      for (const p of exit.path) {
        if ((shared.get(p) ?? 0) > 1) break
        const i = j.groups.findIndex(g => g.cells.includes(p))
        if (i >= 0) return i
      }
      return -1
    })
    if (new Set(hits.filter(i => i >= 0)).size < 2) continue
    for (let i = 0; i < exits.length; i++) if (hits[i] >= 0) exits[i].weight *= Math.max(0, j.groups[hits[i]].weight)
  }
  return exits
}

interface RouteOptions {
  vision: number
  near: number
  threat: number
  roll: (at: number, exits: number[]) => number
  memory?: Map<number, number>
  encounter?: (prefix: number[], exits: Exit[]) => void
}

const closest = (exits: Exit[]) => exits.reduce((a, b) => a.distance <= b.distance ? a : b)

export function navigate(nav: Nav, start: number, options?: RouteOptions): number[] {
  const allowBreach = !Number.isFinite(nav.open.dist[start])
  let tail = follow(allowBreach ? nav.breach : nav.open, start)
  if (!options || !tail.length) return tail
  const path: number[] = [], seen = new Set<number>()
  for (let i = 0; i < tail.length; i++) {
    const c = tail[i]
    path.push(c)
    if (nav.goals.has(c) || nav.towers.has(c)) break
    const groups = nav.sectors[c]
    if (groups && (i + 1 < tail.length)) {
      const possibilities = groups.filter(g => g.some(n => !seen.has(n)))
      if (possibilities.length > 1) {
        const key = `${+allowBreach}:${path.join(',')}`
        let exits = nav.variants.get(key)
        if (!exits) {
          const all = connect(nav, c, possibilities, seen, allowBreach)
          const minimum = all.reduce((min, x) => Math.min(min, x.breaches), Infinity)
          exits = all.filter(x => x.breaches === minimum)
          nav.variants.set(key, exits)
        }
        if (exits.length > 1) {
          const ids = exits.map(x => x.path[0])
          options.encounter?.(path, exits)
          const previous = options.memory?.get(c)
          let pick = exits.find(x => x.path[0] === previous)
          if (!pick) {
            const { cols, anchorCell } = nav.map
            const bearing = (cell: number) => Math.hypot(cell % cols - anchorCell % cols,
              Math.floor(cell / cols) - Math.floor(anchorCell / cols))
            const vision = Math.max(1, options.vision)
            const weights = exits.map(exit => {
              const towers = new Set<number>()
              if (options.threat > 0) for (const p of exit.path.slice(0, Math.ceil(options.vision))) {
                for (const n of cardinal(p, nav.map.cols, nav.map.rows)) if (nav.towers.has(n)) towers.add(n)
              }
              const sensed = exit.path[Math.min(exit.path.length - 1, Math.ceil(vision) - 1)]
              const progress = (bearing(c) - bearing(sensed)) / vision
              const bias = Math.atan(options.near) * progress + options.threat * Math.log1p(towers.size)
              return (exit.weight > 0 ? Math.log(exit.weight) : -Infinity) + bias
            })
            const max = Math.max(...weights)
            const positive = weights.map(w => Number.isFinite(max) ? Math.exp(w - max) : 1)
            let r = options.roll(c, ids) * positive.reduce((a, b) => a + b, 0)
            pick = exits.find((_, k) => (r -= positive[k]) < 0) ?? closest(exits)
            options.memory?.set(c, pick.path[0])
          }
          tail = pick.path
          i = -1
        }
      }
    }
    seen.add(c)
  }
  return path
}

/** Show every discovered branch without enumerating the Cartesian product of successive forks. */
export function navigationPreview(nav: Nav, spawns: number[], onFork?: (cell: number, branches: number[][]) => void): number[][] {
  const paths = new Map<string, number[]>()
  const queued = new Set<string>()
  const queue: { start: number; memory: Map<number, number> }[] = spawns.filter(c => Number.isFinite(nav.open.dist[c])).map(start => ({ start, memory: new Map() }))
  for (const { start, memory } of queue) {
    const p = navigate(nav, start, { near: 1, vision: 0, threat: 0, roll: () => 0, memory,
      encounter(prefix, exits) {
        const at = prefix[prefix.length - 1]
        onFork?.(at, exits.map(exit => exit.corridor))
        for (const exit of exits) {
          const next = exit.path[0], key = `${start}:${at}:${next}`
          if (queued.has(key)) continue
          queued.add(key)
          queue.push({ start, memory: new Map(memory).set(at, next) })
        }
      } })
    if (p.length) paths.set(p.join(','), p)
  }
  return [...paths.values()]
}

export function navEdgeOpen(nav: Nav, from: number, to: number): boolean {
  if (nav.towers.has(from) || nav.towers.has(to)) return false
  const length = nav.edges[from]?.find(([cell]) => cell === to)?.[1]
  if (length === undefined) return false
  if (length === 1) return true
  return diagonalClear(nav.map.cols, from, to, i => !nav.towers.has(i))
}

/** Exact swept circle against a box: test two slabs and the four rounded corners. */
export function segmentHitsBox(ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, half: number, radius: number): boolean {
  const dx = bx - ax, dy = by - ay
  const slab = (hx: number, hy: number): boolean => {
    let lo = 0, hi = 1
    if (dx === 0) { if (Math.abs(ax - cx) >= hx) return false }
    else { const a = (cx - hx - ax) / dx, b = (cx + hx - ax) / dx; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)) }
    if (dy === 0) { if (Math.abs(ay - cy) >= hy) return false }
    else { const a = (cy - hy - ay) / dy, b = (cy + hy - ay) / dy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)) }
    return lo < hi
  }
  if (slab(half + radius, half) || slab(half, half + radius)) return true
  const d2 = dx * dx + dy * dy
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = cx + sx * half, y = cy + sy * half
    const t = d2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / d2)) : 0
    if ((ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2 < radius ** 2 - 1e-8) return true
  }
  return false
}
