// N19 · 电弧弹道验收截图
//
// 用法：
//   node scripts/shoot-n19.mjs                             # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n19.mjs file:///D:/.../存序无终.html  # 直接给 file:// URL
//   node scripts/shoot-n19.mjs http://127.0.0.1:5199/       # dev server
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 三张（2x 渲染 + 相机放大 2.6 倍，裁中间一块）：
//   n19-plasma.png —— 集束电流 + 等离子体：必须是抖动的闪电，不是团块
//   n19-split.png  —— 再加分裂：裂出的小弹也是短电弧
//   n19-pierce.png —— 再加穿透：穿过后仍是电弧 + 穿越点横向电弧残段
//
// 说明：sim 的既有规则是「集束电流下穿透转为弹跳」（fire() 里 pierceLeft=0），
// 所以正常出弹不会产生 pierceLine。穿透那张为了验**渲染分支**，
// 在页面里把电弧弹的 pierceLeft 维持住（只动验收现场，不动 sim）。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const raw = process.argv[2]
const url = raw
  ? /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
    ? raw
    : pathToFileURL(resolve(process.cwd(), raw)).href
  : pathToFileURL(resolve(process.cwd(), 'dist/存序无终.html')).href
if (url.startsWith('file:') && !existsSync(fileURLToPath(url))) {
  console.error('找不到单文件成品：', fileURLToPath(url))
  process.exit(1)
}
console.log('url:', url)

const ID = {
  platform: 'pmw7iglaf0iv',
  power: 'pmw7ifa76li8',
  current: 'pmw7kum00g64',
  plasma: 'pmw7ktxz4yzd',
  split: 'pmw7jl8ajkas',
  pierce: 'pmw7jopnij6t',
}

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--mute-audio'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 2 },
})

async function shot(name, extraTrees, pierceHack) {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
  const clickText = async (t) => {
    await page.evaluate((x) => {
      const n = (s) => (s ?? '').replace(/\s+/g, '')
      const b = [...document.querySelectorAll('button,[role="button"],.sh-menu-item')].find((el) =>
        n(el.textContent).includes(n(x)),
      )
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
  await page.waitForFunction(() => (window.__CX__?.state.enemies.length ?? 0) > 0, { timeout: 30000 })
  await sleep(500)
  const close = await page.$('.g-popup-close')
  if (close) await close.click()

  const info = await page.evaluate(
    ({ ID, extraTrees, pierceHack }) => {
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
      if (Array.isArray(st.fx)) st.fx.length = 0
      if ('decals' in st) st.decals.length = 0
      if ('hitStopCd' in st) st.hitStopCd = 1e9

      const cx = 4
      const cy = 7
      const tower = { ...st.towers[0] }
      tower.id = 9001
      tower.cx = cx
      tower.cy = cy
      tower.aim = 0
      tower.cooldown = 0
      tower.burstLeft = 0
      tower.burstT = 0
      tower.flash = 0
      tower.assemble = {
        roots: { platform: ID.platform, power: ID.power, carrier: ID.current },
        tree: { 'c/0': ID.plasma, ...extraTrees },
        slots: {},
      }
      tower.stats = {
        ...tower.stats,
        interval: 0.5,
        range: 14,
        turn: 999,
        damage: 1,
        projectileSpeed: 2,
        structure: 1e9,
      }
      // 截图只看弹体本身：先不挂 chain（集束电流的连锁会把画面连线弄得很花）。
      // 分裂那张单独挂 split；它和集束电流的合法组合见 parts6.json 的 note。
      tower.mech = {}
      if (extraTrees['c/0/0'] === ID.split) {
        tower.mech.split = { n: 2, spread: 0.7, ratio: 0.55, depth: 1 }
      }
      st.towers.length = 0
      st.towers.push(tower)

      const baseE = st.enemies[0]
      st.enemies.length = 0
      const ox = (cx + 0.5) * cell
      const oy = (cy + 0.5) * cell
      for (let i = 0; i < 5; i++) {
        const e = { ...baseE }
        e.id = 9100 + i
        e.x = ox + (3.2 + i * 1.35) * cell
        e.y = oy
        e.hp = 1e9
        e.maxHp = 1e9
        e.dps = 0
        e.speed = 0
        e.attackInterval = 999
        e.bumpK = 0
        e.slowPct = 0
        e.slowT = 0
        e.netT = 0
        st.enemies.push(e)
      }

      // 相机放大到弹道的中间段
      const cam = window.__CX__.camera
      const vp = window.__CX__.viewport ?? { w: 1600, h: 1000 }
      cam.scale = 4
      cam.x = vp.w / 2 - (ox + 2.4 * cell) * cam.scale
      cam.y = vp.h / 2 - oy * cam.scale

      if (pierceHack) {
        if (window.__n19pierce) clearInterval(window.__n19pierce)
        window.__n19PierceN = 0
        window.__n19LastPierce = 0
        window.__n19Seen = {}
        window.__n19pierce = setInterval(() => {
          for (const p of st.projectiles) {
            if (p.form?.glow === 'arc' && (p.splitDepth ?? 0) === 0) {
              p.pierceLeft = Math.max(p.pierceLeft ?? 0, 3)
            }
            // fx 在同一帧里被消费，定时器看不到；用 hitIds 的增长判断"刚穿了一次"
            const n = p.hitIds?.length ?? 0
            const prev = window.__n19Seen[p.id] ?? 0
            if (n > prev) {
              window.__n19PierceN += n - prev
              window.__n19LastPierce = performance.now()
            }
            window.__n19Seen[p.id] = n
          }
        }, 8)
      }
      return { cell, vp, ox, oy }
    },
    { ID, extraTrees, pierceHack },
  )

  // 至少两发在飞、且确实已经是电弧形态
  await page.waitForFunction(
    () =>
      (window.__CX__?.state.projectiles ?? []).filter((p) => p.form?.glow === 'arc').length >= 2,
    { timeout: 15000 },
  )
  if (pierceHack) {
    // 0.15s 的电弧残段寿命很短：等到刚刚穿透的一瞬间再拍
    await page
      .waitForFunction(
        () => performance.now() - (window.__n19LastPierce ?? 0) < 70,
        { timeout: 15000, polling: 10 },
      )
      .catch(() => {})
  } else {
    await sleep(220)
  }
  const clipW = 760
  const clipH = 470
  await page.screenshot({
    path: resolve(OUT, `${name}.png`),
    clip: {
      x: Math.max(0, info.vp.w / 2 - clipW / 2),
      y: Math.max(0, info.vp.h / 2 - clipH / 2),
      width: clipW,
      height: clipH,
    },
  })
  const stats = await page.evaluate(() => {
    const st = window.__CX__.state
    return {
      projectiles: st.projectiles.length,
      arcs: st.projectiles.filter((p) => p.form?.glow === 'arc').length,
      splits: st.projectiles.filter((p) => (p.splitDepth ?? 0) > 0).length,
      plasmaCore: st.projectiles.filter((p) => p.form?.plasmaCore).length,
      pierces: window.__n19PierceN ?? 0,
    }
  })
  // 穿透/分裂的留痕数量不在 state 里（渲染层私有），只看弹丸数即可
  console.log(name, JSON.stringify(stats), errors.length ? `errors=${errors.length}` : '')
  if (errors.length) console.log('  ', errors.slice(0, 3).join('\n   '))
  await page.close()
  return stats
}

await shot('n19-plasma', {}, false)
await shot('n19-split', { 'c/0/0': ID.split }, false)
await shot('n19-pierce', { 'c/0/0': ID.pierce }, true)

await browser.close()
console.log('截图：')
console.log(' ', resolve(OUT, 'n19-plasma.png'))
console.log(' ', resolve(OUT, 'n19-split.png'))
console.log(' ', resolve(OUT, 'n19-pierce.png'))
