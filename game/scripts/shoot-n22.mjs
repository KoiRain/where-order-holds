// N22 · 6★ 三环「上色」验收截图。
//
// 用法：
//   node scripts/shoot-n22.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n22.mjs file:///D:/.../存序无终.html   # 直接给 file:// URL
//   node scripts/shoot-n22.mjs http://127.0.0.1:5199/        # dev server
//
// 出三张：
//   n22-zoom.png    —— 6★ 节点 3 倍放大（deviceScaleFactor 3），要能看清环上的四色
//   n22-t0/t1.png   —— 同一节点间隔约 1.5s 连拍两帧，证明环在摆、颜色在流
//
// 只复用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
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
  console.error('先跑构建，或者把 dev server 地址当参数传进来。')
  process.exit(1)
}
console.log('url:', url)

const ID = {
  platform: 'pmw7iglaf0iv',
  power5: 'pv2-03', // 磁轨加速器 5★
  carrier6: 'pmwdbsbs05ty', // 维度坍缩奇点 6★
}

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--mute-audio'],
  // 3 倍像素密度：节点 80px → 截图 240px，能直接看清 1~2px 环线上的四色
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 3 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})

const clickText = async (text, scope = 'button, [role="button"], .sh-menu-item') => {
  const ok = await page.evaluate(
    (t, sel) => {
      const norm = (s) => (s ?? '').replace(/\s+/g, '')
      const el = [...document.querySelectorAll(sel)].find((n) => norm(n.textContent).includes(norm(t)))
      if (!el) return false
      el.click()
      return true
    },
    text,
    scope,
  )
  await sleep(360)
  return ok
}

const enterGame = async () => {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 30000 })
  if (!(await page.$('.game-canvas'))) {
    if (await page.$('.sh-start')) await clickText('关卡选择')
    await clickText('守序')
    await clickText('开始')
  }
  await page.waitForSelector('.game-canvas', { timeout: 30000 })
  await page.waitForFunction(() => (window.__CX__?.state.towers?.length ?? 0) > 0, { timeout: 30000 })
  await sleep(900)
  const popup = await page.$('.g-popup-close')
  if (popup) await popup.click()
  await sleep(300)
}

const setTower = async ({ platform, power, carrier }) => {
  await page.evaluate(
    ({ platform, power, carrier }) => {
      const { state } = window.__CX__
      const t = state.towers[0]
      t.assemble = { roots: { platform, power, carrier }, tree: {}, slots: {} }
      t.level = 4
      state.freezeT = 1e9
      if (Array.isArray(state.waves)) state.waves.length = 0
      if (Array.isArray(state.spawnQueue)) state.spawnQueue.length = 0
    },
    { platform, power, carrier },
  )
  await sleep(200)
}

const openPanel = async () => {
  const p = await page.evaluate(() => {
    const { state, camera } = window.__CX__
    const t = state.towers[0]
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    return {
      x: rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale,
      y: rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale,
    }
  })
  await page.mouse.click(p.x, p.y)
  await sleep(260)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel', { timeout: 8000 })
  await sleep(700)
}

const clipOf = async (sel, pad = 60) => {
  const b = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  }, sel)
  if (!b) throw new Error(`找不到节点：${sel}`)
  return {
    x: Math.max(0, Math.round(b.x - pad)),
    y: Math.max(0, Math.round(b.y - pad)),
    width: Math.round(b.width + pad * 2),
    height: Math.round(b.height + pad * 2),
  }
}

// 读三环的实时状态 —— 角度、摆动矩阵、线宽、透明度、渐变起点都要对得上 N22 规格
const ringState = async () =>
  page.evaluate(() => {
    const node = document.querySelector('.lo4-slot.is-star6')
    if (!node) return null
    return [...node.querySelectorAll('.lo4-irid')].map((el) => {
      const cs = getComputedStyle(el)
      return {
        cls: el.className.split(' ').pop(),
        angle: cs.getPropertyValue('--irid-angle').trim(),
        off: cs.getPropertyValue('--irid-off').trim(),
        base: cs.getPropertyValue('--irid-base').trim(),
        transform: cs.transform,
        size: `${cs.width} x ${cs.height}`,
        pad: cs.paddingTop,
        opacity: cs.opacity,
        bg: cs.backgroundImage.slice(0, 40),
      }
    })
  })

await enterGame()
await setTower({ platform: ID.platform, power: ID.power5, carrier: ID.carrier6 })
await openPanel()

const sixSel = '.lo4-slot.is-star6'
if (!(await page.$(sixSel))) throw new Error('面板里没有 6★ 节点')

// 节点自身约 80px；pad 50 让三环外沿（-25%）也进画面
const zoomClip = await clipOf(sixSel, 50)
const zoomBuf = await page.screenshot({ path: resolve(OUT, 'n22-zoom.png'), clip: zoomClip })
console.log('shot: n22-zoom.png', `${zoomBuf.length} bytes, clip=${JSON.stringify(zoomClip)}, dpr=3`)

// ── 同一节点间隔约 1.5s 连拍两帧（不冻结动画）────────────────────
const frames = []
for (let i = 0; i < 2; i++) {
  if (i > 0) await sleep(450) // 3 倍截图本身约 1s，实际间隔落在 ~1.5s
  const t = Date.now()
  const state = await ringState()
  const buf = await page.screenshot({ path: resolve(OUT, `n22-t${i}.png`), clip: zoomClip })
  frames.push({ i, at: t, buf: Buffer.from(buf), state })
  console.log(
    `shot: n22-t${i}.png @${t}`,
    JSON.stringify(state?.map((s) => ({ cls: s.cls, angle: s.angle, off: s.off, base: s.base, transform: s.transform, pad: s.pad, opacity: s.opacity, size: s.size }))),
  )
}

if (frames[0].buf.equals(frames[1].buf)) throw new Error('n22-t0 与 n22-t1 字节相同 —— 动画没跑')
const a0 = frames[0].state?.[0]?.angle
const a1 = frames[1].state?.[0]?.angle
if (!a0 || !a1 || a0 === a1) throw new Error(`--irid-angle 两帧没变：${a0} / ${a1}`)
const rot0 = frames[0].state?.map((s) => s.transform).join('|')
const rot1 = frames[1].state?.map((s) => s.transform).join('|')
if (rot0 === rot1) console.warn('注意：两帧三环 transform 相同（摆动周期可能刚好经过同一相位）')

// 规格硬值：线宽 / 透明度 / 渐变起点
const want = [
  { cls: 'lo4-irid-inner', pad: '2px', opacity: '0.62', off: '0deg' },
  { cls: 'lo4-irid-mid', pad: '1.5px', opacity: '0.46', off: '40deg' },
  { cls: 'lo4-irid-outer', pad: '1px', opacity: '0.32', off: '80deg' },
]
for (const w of want) {
  const got = frames[0].state?.find((s) => s.cls === w.cls)
  if (!got) throw new Error(`没读到 ${w.cls}`)
  if (got.pad !== w.pad) throw new Error(`${w.cls} 线宽 ${got.pad}，应为 ${w.pad}`)
  if (Number(got.opacity).toFixed(2) !== Number(w.opacity).toFixed(2)) throw new Error(`${w.cls} 透明度 ${got.opacity}，应为 ${w.opacity}`)
  if (got.off !== w.off) throw new Error(`${w.cls} 渐变起点 ${got.off}，应为 ${w.off}`)
  if (!got.bg.includes('conic-gradient')) throw new Error(`${w.cls} 没有 conic-gradient 背景：${got.bg}`)
}

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
