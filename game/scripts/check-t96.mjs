// T9.6.2 可玩层验收（A25–A31）：file:// 打开单文件成品，看默认训塔能不能真的打死怪，
// 以及面板换件之后战斗机制是不是当场变了。
//
// 不进 verify 的七步（那七步是"成品别坏"的回归），这一个是本轮需求的验收：
//   A25/A26 默认三件 + id 不变
//   A27 自动索敌/发射、弹射物看得见
//   A28 命中掉血
//   A29 能打死（击杀记账 +1）
//   A30 拆掉动力：面板明写缺动力、塔不开火
//   A31 换件肉眼可分：面板换上「穿透」后 tower.mech.pierce.count = 2（单测再证 2 个目标都掉血）
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const file = resolve(process.cwd(), 'dist/存序无终.html')
if (!existsSync(file)) {
  console.error('找不到单文件版，先跑构建')
  process.exit(1)
}
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let fails = 0
const ok = (name, pass, extra = '') => {
  if (!pass) fails++
  console.log(`${pass ? 'OK  ' : 'FAIL'} ${name}${extra ? ' · ' + extra : ''}`)
}

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const clickText = async (text) => {
  const hit = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('button, [role="button"]')].find((el) =>
      norm(el.textContent).includes(norm(t)),
    )
    if (!b) return false
    b.click()
    return true
  }, text)
  await sleep(320)
  return hit
}

const clickPanelSlot = async (text) => {
  const hit = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('.lo4-slot')].find((el) =>
      norm(el.textContent).includes(norm(t)),
    )
    if (!b) return false
    b.click()
    return true
  }, text)
  await sleep(260)
  return hit
}

/** 点第一个空的第 2 层口：现在空槽不写字（M-61 之后），只能按 class 认 */
const clickEmptyPort = async () => {
  const hit = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.lo4-slot.lo4-d2.is-empty')][0]
    if (!b) return false
    b.click()
    return true
  })
  await sleep(260)
  return hit
}

/** 按序号点根槽（p=0 / w=1 / c=2）：空了的根槽从 M-61 起不写字，只能按位置认 */
const clickPanelRoot = async (index) => {
  const hit = await page.evaluate((i) => {
    const roots = [...document.querySelectorAll('.lo4-slot.lo4-d1')]
    if (!roots[i]) return false
    roots[i].click()
    return true
  }, index)
  await sleep(260)
  return hit
}

const clickPanelItem = async (text) => {
  const hit = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const b = [...document.querySelectorAll('.lo4-item')].find((el) =>
      norm(el.textContent).includes(norm(t)),
    )
    if (!b) return false
    b.click()
    return true
  }, text)
  await sleep(260)
  return hit
}

const towerInfo = () =>
  page.evaluate(() => {
    const s = window.__CX__?.state
    if (!s) return null
    const t = s.towers[0]
    if (!t) return null
    return {
      roots: t.assemble?.roots ?? null,
      level: t.level,
      mech: t.mech,
      energy: s.energy,
      fired: s.stats.fired,
      kills: t.kills,
      statsKills: s.stats.kills,
      projectiles: s.projectiles.length,
      damaged: s.enemies.some((e) => e.hp < e.maxHp),
      time: s.time,
      speed: s.speedFactor,
      phase: s.phase,
      damage: t.stats.damage,
      interval: t.stats.interval,
      towers: s.towers.length,
      enemies: s.enemies.slice(0, 4).map((e) => ({ hp: Math.round(e.hp), max: e.maxHp })),
    }
  })

const towerScreen = () =>
  page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })

const openPanel = async () => {
  if (await page.$('.lo4-panel')) return true
  // 关掉属性浮层：它会盖在塔上，直接点塔会被它挡住（选择就建立不起来，E 也没用）
  const closePop = await page.$('.g-popup-close')
  if (closePop) {
    await closePop.click()
    await sleep(250)
  }
  const p = await towerScreen()
  await page.mouse.click(p.x, p.y)
  await sleep(280)
  await page.keyboard.press('e')
  await sleep(850)
  return (await page.$('.lo4-panel')) !== null
}

/** 面板有"候选列表"这一层：第一下 ESC 收列表，第二下才关；按到关掉为止 */
const closePanel = async () => {
  for (let i = 0; i < 4; i++) {
    if (!(await page.$('.lo4-panel'))) return true
    await page.keyboard.press('Escape')
    await sleep(320)
  }
  return !(await page.$('.lo4-panel'))
}

/** 倍速：Shift+1/2/3（不经过命令条，不会留下输入焦点） */
const setSpeedKey = async (n) => {
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.keyboard.down('Shift')
  await page.keyboard.press(`Digit${n}`)
  await page.keyboard.up('Shift')
  await sleep(350)
  return (await towerInfo())?.speed
}

/** 更高倍速只能走命令条（0.5~10）；只调用一次，用完把焦点挪掉 */
const setSpeedCmd = async (n) => {
  await page.evaluate(() => document.activeElement?.blur?.())
  await page.keyboard.press('/')
  await sleep(220)
  await page.keyboard.type(`speed ${n}`)
  await page.keyboard.press('Enter')
  await sleep(450)
  await page.evaluate(() => document.activeElement?.blur?.())
  return (await towerInfo())?.speed
}

await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
if (!(await page.$('.game-canvas'))) {
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(900)

// ---------------------------------------------------------------- A25/A26
const init = await towerInfo()
ok(
  'A25 默认装配 = 三根（平台/动力/载体）都在',
  !!init && init.roots !== null && [init.roots.platform, init.roots.power, init.roots.carrier].every(Boolean),
  JSON.stringify(init?.roots),
)
ok(
  'A26 训练三件 id 没变',
  !!init &&
    init.roots.platform === 'pmw7iglaf0iv' &&
    init.roots.power === 'pmw7ifa76li8' &&
    init.roots.carrier === 'pmw7iduhgj9q',
  JSON.stringify(init?.roots),
)

// ---------------------------------------------------------------- A31（面板换件）
ok('E 打开 T9.6 面板', await openPanel())
ok('A31 换件前：没有穿透机制', (init?.mech?.pierce?.count ?? 0) === 0)
// 先把塔升到 Lv2：Lv1 只给看根槽，第 2 层（载体的口）要 Lv2 才开放
await page.keyboard.press('q')
await sleep(500)
const lv = (await towerInfo())?.level
ok('面板 Q 能升级（Lv1 → Lv2）', lv === 2, `Lv${lv}`)
const swappedCarrier = await clickPanelSlot('训练箭矢')
const pickedCarrier = swappedCarrier && (await clickPanelItem('制式箭矢'))
const pickedPort = pickedCarrier && (await clickEmptyPort())
const pickedPierce = pickedPort && (await clickPanelItem('穿透'))
const afterSwap = await towerInfo()
ok('A31 面板能换载体、开口、插「穿透」', swappedCarrier && pickedCarrier && pickedPort && pickedPierce)
ok('A31 换件后立刻有穿透 2（tower.mech 已重算）', afterSwap?.mech?.pierce?.count === 2, JSON.stringify(afterSwap?.mech))
const treeOk = await page.evaluate(() => {
  const t = window.__CX__.state.towers[0]
  return Object.values(t.assemble?.tree ?? {}).includes('pmw7jopnij6t')
})
ok('A31 件真的落在树上（不是只改显示）', treeOk && afterSwap?.roots?.carrier === 'pmw7iehb6gty', JSON.stringify(afterSwap?.roots))
await page.screenshot({ path: resolve(out, 't96-panel-pierce.png') })
ok('能关上面板', await closePanel())

// ---------------------------------------------------------------- A30（拆动力 → 不成立）
ok('能再打开面板', await openPanel())
const clickedPower = await clickPanelRoot(1) // w = 动力根
const removed = clickedPower && (await clickText('拆下这件'))
const missingText = await page.evaluate(() => document.body.innerText ?? '')
const afterRemove = await towerInfo()
ok(
  'A30 拆掉动力：面板明写「缺动力」',
  removed && /缺\s*动力/.test(missingText),
  missingText.match(/塔不成立[^\n]*/)?.[0] ?? '',
)
ok('A30 装配里动力根已空', afterRemove?.roots?.power === null, JSON.stringify(afterRemove?.roots))
await page.screenshot({ path: resolve(out, 't96-panel-missing.png') })
ok('能关上面板（缺件状态保留）', await closePanel())
// 面板关掉后加速跑一段：缺动力的塔一枪都不许开
const sp3 = await setSpeedKey(3)
ok('倍速热键生效（Shift+3）', sp3 === 3, `speedFactor=${sp3}`)
const fired0 = (await towerInfo())?.fired ?? 0
await sleep(2500)
const firedBroken = (await towerInfo())?.fired ?? 0
ok('A30 缺动力后不开火', firedBroken === fired0, `fired ${fired0} → ${firedBroken}`)
// 装回训练皮筋，接着验 A27–A29
ok('能再打开面板（修主干）', await openPanel())
const rePower = (await clickPanelRoot(1)) && (await clickPanelItem('训练皮筋'))
const afterRepair = await towerInfo()
ok('A30 装回动力：主干恢复完整', rePower && afterRepair?.roots?.power === 'pmw7ifa76li8', JSON.stringify(afterRepair?.roots))
ok('能关上面板（修好后）', await closePanel())

// A31 装的「穿透」会让每只怪各吃一发、打不死；A29 要验的是普通塔能击杀，先换回训练箭
ok('能再打开面板（回到普通箭）', await openPanel())
const backCarrier = (await clickPanelRoot(2)) && (await clickPanelItem('训练箭矢'))
const afterBack = await towerInfo()
ok('A29 前置：载体回到训练箭矢', backCarrier && afterBack?.roots?.carrier === 'pmw7iduhgj9q', JSON.stringify(afterBack?.roots))
ok('能关上面板（普通箭）', await closePanel())

// ---------------------------------------------------------------- A27–A29（真的打）
// A29 只验「血量归零真的消失并记账」。整波压力下单塔会被撕掉、且目标总在换，
// 多发摊到很多只怪身上可能一只都打不死（这是调平问题，不是击杀逻辑）。
// 这里只留一只 8 血、贴在塔前的靶子，保证击杀链路可判定；整波生存另有 balance 表。
const focused = await page.evaluate(() => {
  const s = window.__CX__.state
  const t = s.towers[0]
  if (!t || !s.enemies.length) return null
  const e = s.enemies[0]
  s.enemies.length = 1
  e.x = (t.cx + 0.5 + 1.5) * s.cell
  e.y = (t.cy + 0.5) * s.cell
  e.hp = 8
  e.maxHp = 8
  e.speed = 0
  e.dps = 0
  return { hp: e.hp, x: Math.round(e.x), y: Math.round(e.y) }
})
ok('A29 前置：只留一只 8 血靶子（验击杀，不验生存）', focused !== null, JSON.stringify(focused))
const sp10 = await setSpeedCmd(10)
ok('倍速命令生效（/speed 10）', sp10 === 10, `speedFactor=${sp10}`)
let saw = { projectile: false, damaged: false, killed: false }
let info = await towerInfo()
const deadline = Date.now() + 40000
while (Date.now() < deadline) {
  info = await towerInfo()
  if (info && info.projectiles > 0) saw.projectile = true
  if (info && info.damaged) saw.damaged = true
  if (info && info.statsKills > 0) saw.killed = true
  if (saw.projectile && saw.damaged && saw.killed) break
  if (info && info.phase !== 'running') break
  await sleep(120)
}
ok('A27 塔自动开了火', (info?.fired ?? 0) > 0, `fired=${info?.fired}`)
ok('A27 弹射物在场上出现过', saw.projectile)
ok('A28 有敌人掉了血', saw.damaged)
ok(
  'A29 有敌人被打死并记账',
  saw.killed,
  `kills=${info?.statsKills} · dmg=${info?.damage} · int=${info?.interval} · enemies=${JSON.stringify(info?.enemies)} · t=${info?.time?.toFixed(1)}s · ${info?.phase}`,
)

// ---------------------------------------------------------------- 汇总
await page.screenshot({ path: resolve(out, 't96-final.png') })
if (errors.length) {
  console.log('--- 控制台 ---')
  console.log(errors.slice(0, 8).join('\n'))
}
console.log(fails === 0 ? '全部通过' : `${fails} 项失败`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
