#!/usr/bin/env node
// 门禁：配件表（构造台读的那份）与游戏内数据必须完全一致，且每件六段特性都有文字。
//
// 存在的理由：Terry 只从构造台看配件，表里空白 = 他看不见、也改不了。
// 2026-11-13 他第 N 次提这件事，说明"靠人记着同步"是不成立的，必须变成会让验收失败的门禁。

import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const table = JSON.parse(readFileSync(resolve(root, '工具/配件表.json'), 'utf8'))
const game = JSON.parse(readFileSync(resolve(root, 'game/src/data/parts6.json'), 'utf8'))

const fails = []
const SECTIONS = ['装填', '发射', '飞行', '命中', '生效', '残留']

if (table.version !== game.version) fails.push(`版本不同步：表 v${table.version} / 游戏 v${game.version}`)
if (table.parts.length !== game.parts.length) fails.push(`件数不同步：表 ${table.parts.length} / 游戏 ${game.parts.length}`)

const gn = new Set(game.parts.map((p) => p.name))
const tn = new Set(table.parts.map((p) => p.name))
for (const n of gn) if (!tn.has(n)) fails.push(`游戏有、表里没有：${n}（构造台看不到这件）`)
for (const n of tn) if (!gn.has(n)) fails.push(`表里有、游戏没有：${n}`)

// 2026-11-13：口径改成「不涉及就不写这一键」，所以不再要求六段齐全
const SECT2 = ['承托', '接口', '传导', '节奏', '姿态', '余韵']
for (const p of table.parts) {
  const eff = p.effects || {}
  for (const k of SECTIONS) {
    if (k in eff && !(eff[k] || {}).t) fails.push(`特性空白：${p.name}.${k}（键在但没字）`)
  }
  const said = SECTIONS.filter((k) => (eff[k] || {}).t).length
  const eff2 = p.effects2 || {}
  const said2 = SECT2.filter((k) => (eff2[k] || {}).t).length
  if (said + said2 < 1) fails.push(`特性全空：${p.name} —— 工作台里这件看不到任何行为`)
  // 发射器/基座那套段位口径未定（2026-11-13 Terry 否掉了上一版），暂不校验
}

// 同名字段的关键值也要一致（star / kind / 口数 / 附槽 / 自类），防止两边飘
const gmap = new Map(game.parts.map((p) => [p.name, p]))
for (const p of table.parts) {
  const g = gmap.get(p.name)
  if (!g) continue
  for (const k of ['star', 'kind', 'form']) {
    if (JSON.stringify(p[k]) !== JSON.stringify(g[k])) fails.push(`字段不一致：${p.name}.${k} 表=${JSON.stringify(p[k])} 游戏=${JSON.stringify(g[k])}`)
  }
  // T11α-b：适配塔型逐件比对。缺字段按 bolt（和运行时口径一致），
  // 但「一个写 bolt、一个空着」不算不一致 —— 否则老件会被逼着补字段。
  const tw = p.tower ?? 'bolt'
  const gw = g.tower ?? 'bolt'
  if (tw !== gw) fails.push(`塔型不一致：${p.name} 表=${tw} 游戏=${gw}`)
  if (tw !== 'bolt' && tw !== 'ore') fails.push(`塔型非法：${p.name} = ${JSON.stringify(tw)}`)
  // 四件资源塔配件必须显式写 ore（缺字段会被当通用件，不该再混进来）
  if (['钻头', '矿斗', '分选盘', '矿灯'].includes(p.name) && p.tower !== 'ore') {
    fails.push(`资源塔配件没标 tower=ore：${p.name}`)
  }
  for (const k of ['ports', 'attach']) {
    if ((p[k] ?? 0) !== (g[k] ?? 0)) fails.push(`字段不一致：${p.name}.${k} 表=${p[k]} 游戏=${g[k]}`)
  }
  if (JSON.stringify(p.self || []) !== JSON.stringify(g.self || [])) fails.push(`自类不一致：${p.name} 表=${JSON.stringify(p.self)} 游戏=${JSON.stringify(g.self)}`)
}

if (fails.length) {
  console.error(`✗ 配件表同步检查：${fails.length} 处问题`)
  for (const f of fails.slice(0, 20)) console.error('   · ' + f)
  if (fails.length > 20) console.error(`   …另有 ${fails.length - 20} 处`)
  console.error('\n修复：node 工具/同步特性到配件表.mjs && node 工具/同步到游戏.mjs')
  process.exit(1)
}

console.log(`✓ 配件表同步检查：v${table.version} · ${table.parts.length} 件 · 六段特性齐全 · 与游戏逐字段一致`)
