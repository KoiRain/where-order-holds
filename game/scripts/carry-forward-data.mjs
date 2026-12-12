// 出新版前，把 Terry 的开发修改接进新版。
//
// 规则（T11.10 起）：
//   1. 本机有权威存档（%LOCALAPPDATA%\cunxu\developer-data.json）→ **整份照抄**，
//      不做任何合并。删除也是修改：你在上一版删掉的标题 / 波次，新版里就应该没有。
//   2. 没有权威存档（第一次）→ 播种：对**每个数据键**挑「最后写它的那份文件」整块取值，
//      不从旧版补键值内部的东西。这样既不会把旧版已有的键丢掉，也不会把删掉的子项补回来。
//   3. 播种完成后立刻写下权威存档，之后一直以它为准。
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseDoc, readStore, storeFile, writeStore } from './developer-store.mjs'

/** 所有候选快照：game/data 与各版本目录里的存档，带写入时间 */
export function collectCandidates(cwd) {
  const out = []
  const target = resolve(cwd, 'data/game-data.json')
  if (existsSync(target)) out.push({ file: target, path: target, at: statSync(target).mtimeMs, label: 'game/data' })
  const dist = resolve(cwd, 'dist')
  if (existsSync(dist)) {
    for (const gen of readdirSync(dist, { withFileTypes: true })) {
      if (!gen.isDirectory() || !/^T\d+$/.test(gen.name)) continue
      const genDir = join(dist, gen.name)
      for (const ver of readdirSync(genDir, { withFileTypes: true })) {
        if (!ver.isDirectory()) continue
        const file = join(genDir, ver.name, 'data/game-data.json')
        if (existsSync(file)) {
          out.push({ file, path: file, at: statSync(file).mtimeMs, label: `${gen.name}/${ver.name}` })
        }
      }
    }
  }
  out.sort((a, b) => a.at - b.at)
  return out
}

/**
 * 播种：每个键取「最后写它的那份文件」的整块值。
 * 同一份文件里没出现的键不参与 —— 没写过 ≠ 删掉。
 */
export function seedPerKey(candidates) {
  // 打包时会把 game/data 原样复制成 dist/.../data，副本的 mtime 比原件新。
  // 直接按 mtime 排，副本会假装成"最新的一次编辑"。所以先把内容完全相同的候选并成一组，
  // 用组里最早的时间当作这份内容真正出现的时间 —— 副本再多也不会抢走真编辑。
  const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : x))
  const groups = new Map()
  for (const candidate of candidates) {
    let doc = null
    try { doc = parseDoc(readFileSync(candidate.file, 'utf8')) } catch { doc = null }
    if (!doc) continue
    const sig = stable(doc.data)
    const group = groups.get(sig)
    if (group) {
      group.at = Math.min(group.at, candidate.at)
      if (!group.labels.includes(candidate.label)) group.labels.push(candidate.label)
    } else {
      groups.set(sig, { at: candidate.at, doc, labels: [candidate.label] })
    }
  }
  const ordered = [...groups.values()].sort((a, b) => a.at - b.at)
  const picked = new Map()
  for (const group of ordered) {
    for (const [key, value] of Object.entries(group.doc.data)) {
      picked.set(key, { value, label: group.labels.join('+'), at: group.at })
    }
  }
  const data = {}
  const from = {}
  for (const [key, entry] of picked) {
    data[key] = entry.value
    from[key] = entry.label
  }
  return { data, from }
}

/**
 * 指定「以哪一份为准」播种：先取这一份的全部键，缺的键再从别的候选里按时间补。
 * 首次迁移用：mtime 会被打包复制搅乱，只有人知道最后真正改的是哪一版。
 */
export function seedFrom(candidates, primaryPath) {
  const primary = candidates.find((c) => c.path === primaryPath)
  if (!primary) throw new Error(`找不到播种源：${primaryPath}`)
  const base = parseDoc(readFileSync(primary.file, 'utf8'))
  if (!base) throw new Error(`播种源格式不对：${primaryPath}`)
  const data = { ...base.data }
  const from = {}
  for (const key of Object.keys(data)) from[key] = primary.label
  for (const candidate of [...candidates].sort((a, b) => b.at - a.at)) {
    if (candidate.path === primaryPath) continue
    let doc = null
    try { doc = parseDoc(readFileSync(candidate.file, 'utf8')) } catch { doc = null }
    if (!doc) continue
    for (const [key, value] of Object.entries(doc.data)) {
      if (key in data) continue
      data[key] = value
      from[key] = candidate.label
    }
  }
  return { data, from }
}

export function carryForward(cwd) {
  const target = resolve(cwd, 'data/game-data.json')
  const store = readStore()
  if (store) {
    const after = JSON.stringify({ version: 1, data: store.data })
    const before = existsSync(target) ? readFileSync(target, 'utf8') : ''
    if (before.trim() === after) return { mode: 'store', changed: false, keys: Object.keys(store.data).length }
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, after)
    return { mode: 'store', changed: true, keys: Object.keys(store.data).length }
  }
  const candidates = collectCandidates(cwd)
  if (!candidates.length) return { mode: 'none', changed: false, keys: 0 }
  const { data, from } = seedPerKey(candidates)
  if (!Object.keys(data).length) return { mode: 'none', changed: false, keys: 0 }
  writeStore(data)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify({ version: 1, data }))
  return { mode: 'seed', changed: true, keys: Object.keys(data).length, from, store: storeFile() }
}

const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) {
  const seedArg = process.argv.indexOf('--seed-from')
  if (seedArg > 0) {
    const primaryPath = resolve(process.argv[seedArg + 1] ?? '')
    const candidates = collectCandidates(process.cwd())
    const { data } = seedFrom(candidates, primaryPath)
    writeStore(data)
    const out = resolve(process.cwd(), 'data/game-data.json')
    mkdirSync(dirname(out), { recursive: true })
    writeFileSync(out, JSON.stringify({ version: 1, data }))
    console.log(`承接开发存档：以 ${primaryPath} 为准播种 ${Object.keys(data).length} 个键 → ${storeFile()}`)
    process.exit(0)
  }
  const result = carryForward(process.cwd())
  if (result.mode === 'none') console.log('承接开发存档：没有可承接的存档（首次打包）')
  else if (result.mode === 'store') console.log(`承接开发存档：以本机权威存档为准（${result.keys} 个键${result.changed ? '，已写入 game/data' : '，已是最新'}）`)
  else console.log(`承接开发存档：首次播种 ${result.keys} 个键 → ${result.store}`)
}
