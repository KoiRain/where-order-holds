// N14 · 同一配件换位 —— 验收截图。
//
// 用法：
//   node scripts/shoot-night-n14.mjs                                   # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-night-n14.mjs file:///D:/.../存序无终.html      # 直接给 file:// URL
//   node scripts/shoot-night-n14.mjs http://127.0.0.1:5199/            # 也可以给 dev server
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出两张：
//   night-n14-hint.png —— 第一次点按：提示「再次点按替换」+ 卡片/目标槽脉冲
//   night-n14-done.png —— 第二次点按：高压激光束从动力根移到载体根，动力根空出来
//
// 场景：先拆掉载体根（目标槽必须为空，才走「待替换」），
//       再把高压激光束装进动力根，然后去载体根点同一件两次。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const OUT = resolve(process.cwd(), '.shots')
mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// 默认 file:// 指向单文件成品；也接受 file:// / http:// 参数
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

// browser.mjs 里写死的带版本号路径会随 Edge 自动更新失效（本机 .42 → .46），
// 这里显式给路径：优先启动器，找不到再扫带版本号的真实二进制。
const EDGE_DIR = 'C:/Program Files (x86)/Microsoft/Edge/Application'
function edgeExe() {
  const launcher = `${EDGE_DIR}/msedge.exe`
  if (existsSync(launcher)) return launcher
  if (!existsSync(EDGE_DIR)) return undefined
  const v = readdirSync(EDGE_DIR).find((d) => /^\d+\./.test(d) && existsSync(`${EDGE_DIR}/${d}/msedge.exe`))
  return v ? `${EDGE_DIR}/${v}/msedge.exe` : undefined
}

const browser = await launchBrowser({
  executablePath: edgeExe(),
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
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

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 30000 })
if (!(await page.$('.game-canvas'))) {
  if (await page.$('.sh-start')) await clickText('关卡选择')
  await clickText('守序')
  await clickText('开始')
}
await page.waitForSelector('.game-canvas', { timeout: 30000 })
await page.waitForFunction(() => !!window.__CX__?.state, { timeout: 20000 })
await sleep(900)
const popup = await page.$('.g-popup-close')
if (popup) await popup.click()
await sleep(300)

// 点第一座塔 + E 开生长面板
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
await sleep(280)
await page.keyboard.press('e')
await page.waitForSelector('.lo4-panel', { timeout: 8000 })
await sleep(700)

const clickRoot = (i) =>
  page.evaluate((idx) => {
    const roots = [...document.querySelectorAll('.lo4-slot.lo4-d1')]
    if (!roots[idx]) return false
    roots[idx].click()
    return true
  }, i)
const clickItem = (name) =>
  page.evaluate((n) => {
    const el = [...document.querySelectorAll('.lo4-item')].find((x) => (x.textContent ?? '').includes(n))
    if (!el) return false
    el.click()
    return true
  }, name)
const readAsm = () =>
  page.evaluate(() => {
    const a = window.__CX__.state.towers[0].assemble
    return {
      roots: { ...a.roots },
      tree: { ...a.tree },
      msg: document.querySelector('.lo4-msg')?.textContent ?? null,
      pendingCard: [...document.querySelectorAll('.lo4-item.is-replace')].map((x) =>
        (x.textContent ?? '').replace(/\s+/g, ' ').trim(),
      ),
      targetSlot: document.querySelector('.lo4-slot.is-replace')?.textContent ?? null,
    }
  })

// ── 0) 目标槽清空：载体根 → 拆下这件 ────────────────────────────
if (!(await clickRoot(2))) throw new Error('找不到载体根槽')
if (!(await clickText('拆下这件'))) throw new Error('载体根没有「拆下这件」')
const emptied = await readAsm()
if (emptied.roots.carrier != null) throw new Error('载体根没拆掉：' + JSON.stringify(emptied.roots))

// ── 1) 高压激光束先装进动力根 ───────────────────────────────────
if (!(await clickRoot(1))) throw new Error('找不到动力根槽')
if (!(await clickItem('高压激光束'))) throw new Error('动力根候选里没有高压激光束')
await sleep(500)
const installed = await readAsm()
if (installed.roots.power !== 'pmw7l65tfk5l') {
  throw new Error('高压激光束没装上动力根：' + JSON.stringify(installed.roots))
}

// ── 2) 第一次点按：载体根选同一件 → 只提示，不安装 ──────────────
if (!(await clickRoot(2))) throw new Error('找不到载体根槽')
if (!(await clickItem('高压激光束'))) throw new Error('载体根候选里没有高压激光束')
await page.waitForFunction(
  () => (document.querySelector('.lo4-msg')?.textContent ?? '').includes('再次点按替换'),
  { timeout: 5000 },
)
await sleep(550) // 让脉冲动画走到可见相位
const hint = await readAsm()
console.log('hint:', JSON.stringify(hint))
if (hint.roots.power !== 'pmw7l65tfk5l' || hint.roots.carrier != null) {
  throw new Error('第一次点按不该安装：' + JSON.stringify(hint.roots))
}
await page.screenshot({ path: resolve(OUT, 'night-n14-hint.png') })
console.log('shot: night-n14-hint.png')

// ── 3) 第二次点按同一件：执行替换 ───────────────────────────────
if (!(await clickItem('高压激光束'))) throw new Error('第二次点不到高压激光束')
await page.waitForFunction(
  () => {
    const a = window.__CX__.state.towers[0].assemble
    return a.roots.carrier === 'pmw7l65tfk5l' && a.roots.power == null
  },
  { timeout: 5000 },
)
await sleep(700)
const done = await readAsm()
console.log('done:', JSON.stringify(done))
if (done.roots.carrier !== 'pmw7l65tfk5l') throw new Error('目标槽没装上：' + JSON.stringify(done.roots))
if (done.roots.power != null) throw new Error('原槽没清掉：' + JSON.stringify(done.roots))
await page.screenshot({ path: resolve(OUT, 'night-n14-done.png') })
console.log('shot: night-n14-done.png')

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')

await browser.close()
