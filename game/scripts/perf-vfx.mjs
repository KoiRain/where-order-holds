// 54 号 §7-16：20 座塔满负荷开火的帧率对比（改动前 T9.6.2 vs 现在 T9.7.1）
// 同一台机器、同一场景、同一套装配与机制，只换 build。
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const BASE = resolve(process.cwd(), '.shots/perf-base.html')
const NOW = resolve(process.cwd(), 'dist/存序无终.html')

// 改动前的基准 = 提交 10a6169（P1a 之前）里的单文件成品；不存在就从 git 里取
if (!existsSync(BASE)) {
  mkdirSync(resolve(process.cwd(), '.shots'), { recursive: true })
  const root = resolve(process.cwd(), '..')
  const buf = execFileSync('git', ['show', '10a6169:game/dist/存序无终.html'], {
    cwd: root,
    maxBuffer: 20 * 1024 * 1024,
  })
  writeFileSync(BASE, buf)
  console.log('从 git 10a6169 取出基准成品 → .shots/perf-base.html')
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const ID = {
  platform: 'pmw7ihbbxve2',
  power: 'pmw7k46wzdb8',
  carrier: 'pmw7iehb6gty',
  charge: 'pmw7ihu4y1hz',
  powder: 'pmw7ilkbqbgp',
  steel: 'pmw7ilwblm7u',
  stone: 'pmw7k27qifkm',
}
const ASM = {
  roots: { platform: ID.platform, power: ID.power, carrier: ID.carrier },
  tree: { 'c/0': ID.charge, 'w/0': ID.stone },
  slots: { 'c/0': [ID.powder, ID.steel] },
}

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--disable-gpu', '--no-sandbox'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})

async function once(file, label) {
  const page = await browser.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
  const clickText = async (t) => {
    await page.evaluate((x) => {
      const n = (s) => (s ?? '').replace(/\s+/g, '')
      const b = [...document.querySelectorAll('button,[role="button"]')].find((el) => n(el.textContent).includes(n(x)))
      b?.click()
    }, t)
    await sleep(320)
  }
  if (!(await page.$('.game-canvas'))) {
    if (!(await page.$('.sh-select'))) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas')
  await sleep(900)
  const cl = await page.$('.g-popup-close')
  if (cl) await cl.click()

  await page.waitForFunction(() => (window.__CX__?.state.enemies.length ?? 0) > 0, { timeout: 30000 })
  const setup = await page.evaluate((ASM) => {
    const st = window.__CX__.state
    const cell = st.cell
    st.phase = 'running'
    st.freezeT = 1e9
    st.tide.total = 99999
    st.breathDone = true
    st.integrity = 1e12
    st.maxIntegrity = -1
    if (Array.isArray(st.waves)) st.waves.length = 0
    if (Array.isArray(st.spawnQueue)) st.spawnQueue.length = 0
    if (Array.isArray(st.planWaves)) st.planWaves.length = 0
    if ('decals' in st) st.decals.length = 0
    // 基准没有顿帧；为了让两边算同一份模拟量，压测时把现在的顿帧关掉
    if ('hitStopCd' in st) st.hitStopCd = 1e9
    const baseT = st.towers[0]
    st.towers.length = 0
    for (let i = 0; i < 20; i++) {
      const t = { ...baseT }
      t.id = 1000 + i
      t.cx = 2 + (i % 5)
      t.cy = 2 + Math.floor(i / 5)
      t.aim = 0
      t.cooldown = 0
      t.burstLeft = 0
      t.burstT = 0
      t.stats = { ...baseT.stats, interval: 0.35, range: 12, turn: 999, damage: 1, projectileSpeed: 260 }
      t.mech = {
        burst: { n: 4, spacing: 0.02 },
        splash: { targets: 3, radius: 0.8, ratio: 0.2 },
      }
      if (baseT.assemble) t.assemble = JSON.parse(JSON.stringify(ASM))
      st.towers.push(t)
    }
    const baseE = st.enemies[0]
    st.enemies.length = 0
    for (let i = 0; i < 80; i++) {
      const e = { ...baseE }
      e.id = 5000 + i
      // 目标放在塔列上方一条带里：弹丸要真的飞 1–5 格，才会同时存在多颗
      e.x = (1.2 + (i % 20) * 0.38) * cell
      e.y = (0.55 + Math.floor(i / 20) * 0.32) * cell
      e.hp = 1e9
      e.maxHp = 1e9
      e.dps = 0
      e.speed = 0.2
      e.attackInterval = 999
      e.bumpK = 0
      st.enemies.push(e)
    }
    return { towers: st.towers.length, enemies: st.enemies.length, cell }
  }, ASM)

  await sleep(2500)
  const res = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const st = window.__CX__.state
        const fired0 = st.stats.fired
        let maxProj = 0
        const deltas = []
        let last = performance.now()
        const t0 = last
        const tick = (now) => {
          deltas.push(now - last)
          maxProj = Math.max(maxProj, st.projectiles.length)
          last = now
          if (now - t0 < 6000) requestAnimationFrame(tick)
          else {
            const sorted = [...deltas].sort((a, b) => a - b)
            const sum = deltas.reduce((a, b) => a + b, 0)
            resolve({
              frames: deltas.length,
              meanMs: sum / deltas.length,
              fps: (deltas.length / (now - t0)) * 1000,
              p50: sorted[Math.floor(sorted.length * 0.5)],
              p95: sorted[Math.floor(sorted.length * 0.95)],
              max: sorted[sorted.length - 1],
              projectiles: st.projectiles.length,
              maxProj,
              fired: st.stats.fired - fired0,
              decals: st.decals?.length ?? 0,
            })
          }
        }
        requestAnimationFrame(tick)
      }),
  )
  await page.close()
  return { label, setup, ...res, errs }
}

const rows = []
for (let i = 0; i < 5; i++) {
  rows.push(await once(BASE, 'base'))
  rows.push(await once(NOW, 'now'))
}
console.log(JSON.stringify(rows, null, 1))
const avg = (label, key) => {
  const xs = rows.filter((r) => r.label === label).map((r) => r[key])
  return xs.reduce((a, b) => a + b, 0) / xs.length
}
for (const label of ['base', 'now']) {
  console.log(
    label,
    'fps',
    avg(label, 'fps').toFixed(1),
    'p95',
    avg(label, 'p95').toFixed(1),
    'max',
    avg(label, 'max').toFixed(1),
    'maxProj',
    avg(label, 'maxProj').toFixed(1),
    'fired',
    avg(label, 'fired').toFixed(0),
    'decals',
    avg(label, 'decals').toFixed(1),
  )
}
const drop = (1 - avg('now', 'fps') / avg('base', 'fps')) * 100
console.log('FPS 变化', drop.toFixed(1) + '%', drop <= 10 ? '✓ 在预算内' : '✗ 超出 10%')
await browser.close()
if (drop > 10) process.exitCode = 1
