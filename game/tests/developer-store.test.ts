// T11.10：开发者存档改成「本机权威文件」，不再跨版本深合并。
//
//   · 权威存档存在 → 整份照抄（删除也算修改，不会被旧版补回来）；
//   · 没有权威存档 → 播种：以指定那份为准，缺的键从别的候选补（没写过 ≠ 删掉）；
//   · 目录版服务端读写都过权威文件，所以任何一版里改的东西都是同一份。
import { describe, expect, it, beforeEach, afterEach } from 'vitest'
// @ts-expect-error node:fs 由 vitest 运行时提供
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
// @ts-expect-error node:os 由 vitest 运行时提供
import { tmpdir } from 'node:os'
// @ts-expect-error node:path 由 vitest 运行时提供
import { join } from 'node:path'
// @ts-expect-error 脚本是纯 JS
import { readStore, storeFile, writeStore } from '../scripts/developer-store.mjs'
// @ts-expect-error 脚本是纯 JS
import { carryForward, seedFrom } from '../scripts/carry-forward-data.mjs'

let dir: string
declare const process: { env: Record<string, string | undefined> }
const doc = (data: Record<string, unknown>) => JSON.stringify({ version: 1, data })

function makeCandidate(root: string, label: string, data: Record<string, unknown>, at: number) {
  const file = label === 'game/data'
    ? join(root, 'data/game-data.json')
    : join(root, 'dist/T11', label, 'data/game-data.json')
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, doc(data))
  return { file, path: file, at, label, }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cunxu-store-'))
  process.env.CUNXU_DEVELOPER_DIR = join(dir, 'store')
})
afterEach(() => {
  delete process.env.CUNXU_DEVELOPER_DIR
  rmSync(dir, { recursive: true, force: true })
})

describe('T11.10 本机开发者存档', () => {
  it('写得进、读得出；坏文件当没有', () => {
    expect(readStore()).toBeNull()
    const file = writeStore({ 'cunxu.map.0-1': { cols: 3, rows: 2, tiles: [1, 0, 1, 0, 0, 1] } })
    expect(file).toBe(storeFile())
    expect(readStore()?.data['cunxu.map.0-1']).toEqual({ cols: 3, rows: 2, tiles: [1, 0, 1, 0, 0, 1] })
    writeFileSync(file, '{ 这不是 json')
    expect(readStore()).toBeNull()
  })

  it('有权威存档时整份照抄：你删掉的标题不会回来', () => {
    const root = join(dir, 'cwd')
    // 旧版里带标题
    makeCandidate(root, 'T11.0.1', { 'cunxu.schedule.v1.0-1': { days: [{ tides: [{ id: 1, title: '终焉之日' }] }] } }, 1000)
    // 你最后一次编辑把它删了
    writeStore({ 'cunxu.schedule.v1.0-1': { days: [{ tides: [{ id: 1 }] }] }, 'cunxu.balance.v1': { anchor: 1 } })
    const result = carryForward(root)
    expect(result.mode).toBe('store')
    const target = JSON.parse(readFileSync(join(root, 'data/game-data.json'), 'utf8'))
    expect(target.data['cunxu.schedule.v1.0-1']).toEqual({ days: [{ tides: [{ id: 1 }] }] })
    expect(JSON.stringify(target)).not.toContain('终焉之日')
  })

  it('播种：以指定那份为准，缺的键从别的候选补，删掉的子项不复原', () => {
    const root = join(dir, 'cwd')
    const primary = makeCandidate(root, 'T11.0.2', {
      'cunxu.schedule.v1.0-1': { days: [{ tides: [{ id: 1 }] }] },
      'cunxu.map.0-1': { tiles: [1, 1] },
    }, 2000)
    makeCandidate(root, 'T11.0.1', {
      'cunxu.schedule.v1.0-1': { days: [{ tides: [{ id: 1, title: '破晓之时' }] }] },
      'cunxu.tunables.v1': { anchor: 9 },
    }, 1000)
    const candidates = [
      { file: join(root, 'dist/T11/T11.0.1/data/game-data.json'), path: join(root, 'dist/T11/T11.0.1/data/game-data.json'), at: 1000, label: 'T11/T11.0.1' },
      primary,
    ]
    const { data } = seedFrom(candidates, primary.path)
    // 以主份为准：标题不复活
    expect(JSON.stringify(data['cunxu.schedule.v1.0-1'])).not.toContain('破晓之时')
    // 主份没写过的键（属性）从旧版补回来
    expect(data['cunxu.tunables.v1']).toEqual({ anchor: 9 })
    expect(data['cunxu.map.0-1']).toEqual({ tiles: [1, 1] })
  })

  it('没有权威存档也没有候选时不乱写', () => {
    const root = join(dir, 'empty')
    mkdirSync(root, { recursive: true })
    const result = carryForward(root)
    expect(result.mode).toBe('none')
  })
})
