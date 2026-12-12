// N20 · 提亮 + 恢复灰蒙版 + 5★/6★ 真区别 —— 验收截图。
//
// 用法：
//   node scripts/shoot-n20.mjs                              # 默认读 dist/存序无终.html（file://）
//   node scripts/shoot-n20.mjs file:///D:/.../存序无终.html   # 直接给 file:// URL
//   node scripts/shoot-n20.mjs http://127.0.0.1:5199/        # dev server（改源码后没重新打包时用这个）
//
// 只用 browser.mjs 的 launchBrowser()，禁止直接 puppeteer.launch()。
//
// 出四张：
//   n20-list.png  —— 候选栏 1★/2★/3★/4★/5★ 同屏，含 is-poor 灰罩行
//   n20-star5.png —— 5★ 节点局部 3 倍（金属流光 + 3 枚闪鳞）
//   n20-star6.png —— 6★ 节点局部 3 倍（四色旋转 + 3 颗星芒粒子）
//   n20-dim.png   —— 提亮前 / 提亮后同画面对照
//
// 截图里的 5★/6★ 是游戏内真实节点（磁轨加速器 / 维度坍缩奇点），不是 CSS 探针。
import { launchBrowser } from './browser.mjs'
import { mkdirSync, existsSync } from 'node:fs'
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

const ID = {
  platform: 'pmw7iglaf0iv',
  power: 'pmw7ifa76li8',
  carrier4: 'pmw7kum00g64', // 集束电流：4 个口，候选栏 1~5★ + 接口不合的 is-poor 行
  power5: 'pv2-03', // 磁轨加速器 5★
  carrier6: 'pmwdbsbs05ty', // 维度坍缩奇点 6★
}

const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--mute-audio'],
  // 候选栏用 2000px 高，26 行候选能一屏看完（1★ 不会被滚出画面）
  defaultViewport: { width: 1600, height: 2000, deviceScaleFactor: 2 },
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
      t.level = 4 // 面板 Lv4：第 4 层口全开
      // 别让潮水/敌人呼吸影响面板帧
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

const closePanel = async () => {
  const close = await page.$('.lo4-close')
  if (close) await close.click()
  else await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.lo4-panel'), { timeout: 5000 }).catch(() => {})
  await sleep(350)
}

const freezeAnimations = async (times = {}) => {
  await page.evaluate((times) => {
    for (const a of document.getAnimations()) {
      a.pause()
      const name = a.animationName ?? ''
      a.currentTime = times[name] ?? times.__default ?? 0
    }
  }, times)
  await sleep(80)
}

// ── ① 候选栏：1~5★ + is-poor ─────────────────────────────────────
await enterGame()
await setTower({ platform: ID.platform, power: ID.power, carrier: ID.carrier4 })
await openPanel()
// view.slots 顺序：p / w / c / c/0 …；按 4 选中 c/0（候选 26 行，含大量接口不合）
await page.keyboard.press('4')
await page.waitForSelector('.lo4-item', { timeout: 5000 })
await sleep(500)
await freezeAnimations({ __default: 1000 })

const listInfo = await page.evaluate(() => {
  const items = [...document.querySelectorAll('.lo4-item')]
  const stars = [...new Set(items.map((el) => Number([...el.classList].find((c) => /^is-star\d+$/.test(c))?.slice(7) ?? 0)))]
  const poor = items.filter((el) => el.classList.contains('is-poor'))
  return {
    count: items.length,
    stars,
    poorCount: poor.length,
    poorSample: poor.slice(0, 3).map((el) => ({
      name: el.querySelector('.lo4-name')?.textContent,
      reason: el.querySelector('.lo4-reason')?.textContent,
      veil: getComputedStyle(el, '::after').backgroundColor,
      barOpacity: getComputedStyle(el.querySelector('.lo4-bar')).opacity,
      cursor: getComputedStyle(el).cursor,
    })),
  }
})
console.log('list:', JSON.stringify(listInfo, null, 1))
if (![1, 2, 3, 4, 5].every((s) => listInfo.stars.includes(s))) {
  throw new Error('候选栏没有同屏 1/2/3/4/5★：' + JSON.stringify(listInfo.stars))
}
if (listInfo.poorCount < 1) throw new Error('候选栏没有 is-poor 灰罩行')

// 悬停第一行装不上的，让「原因」也进画面
const firstPoor = await page.$('.lo4-item.is-poor')
if (firstPoor) await firstPoor.hover()
await sleep(160)

const listBox = await page.evaluate(() => {
  const el = document.querySelector('.lo4-list')
  const r = el.getBoundingClientRect()
  return { x: r.x, y: r.y, width: r.width, height: r.height }
})
const listPath = resolve(OUT, 'n20-list.png')
await page.screenshot({ path: listPath, clip: listBox })
console.log('shot: n20-list.png', JSON.stringify(listBox))

// ── ②③ 5★ / 6★ 节点局部（3 倍） ────────────────────────────────
await closePanel()
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 3 })
await setTower({ platform: ID.platform, power: ID.power5, carrier: ID.carrier6 })
await openPanel()

const nodeInfo = await page.evaluate(() => {
  const five = document.querySelector('.lo4-slot.is-star5')
  const six = document.querySelector('.lo4-slot.is-star6')
  const anim = (el) =>
    el
      ? [...el.querySelectorAll('.lo4-flake, .lo4-part')].map((n) => ({
          cls: n.className,
          name: getComputedStyle(n).animationName,
          dur: getComputedStyle(n).animationDuration,
          delay: getComputedStyle(n).animationDelay,
        }))
      : []
  const ring = (sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const cs = getComputedStyle(el, '::before')
    return { bg: cs.backgroundImage.slice(0, 140), anim: cs.animationName, dur: cs.animationDuration, op: cs.opacity }
  }
  return {
    five: !!five,
    six: !!six,
    fiveFx: anim(five),
    sixFx: anim(six),
    fiveRing: ring('.lo4-slot.is-star5'),
    sixRing: ring('.lo4-slot.is-star6'),
  }
})
console.log('nodes:', JSON.stringify(nodeInfo, null, 1))
if (!nodeInfo.five || !nodeInfo.six) throw new Error('没同时画出自 5★ 和 6★ 节点')

const pad = 42
const clipOf = async (sel) => {
  const b = await page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect()
    return { x: r.x, y: r.y, width: r.width, height: r.height }
  }, sel)
  return {
    x: Math.max(0, Math.round(b.x - pad)),
    y: Math.max(0, Math.round(b.y - pad)),
    width: Math.round(b.width + pad * 2),
    height: Math.round(b.height + pad * 2),
  }
}

// 5★：流光停在中段，闪鳞 1 号在峰值
await freezeAnimations({
  __default: 1000, // 别把面板入场动画的 0% 帧（opacity 0）冻住
  'n20-star5-flow': 4000,
  'n20-flake': 200,
  'n20-star6-flow': 3000,
  'n20-part': 250,
})
const fiveClip = await clipOf('.lo4-slot.is-star5')
const fivePath = resolve(OUT, 'n20-star5.png')
await page.screenshot({ path: fivePath, clip: fiveClip })
console.log('shot: n20-star5.png', JSON.stringify(fiveClip))

// 6★：四色转到中段，3 颗粒子同时在飞
await freezeAnimations({
  __default: 1000,
  'n20-star5-flow': 4000,
  'n20-flake': 200,
  'n20-star6-flow': 3000,
  'n20-part': 250,
})
const sixClip = await clipOf('.lo4-slot.is-star6')
const sixPath = resolve(OUT, 'n20-star6.png')
await page.screenshot({ path: sixPath, clip: sixClip })
console.log('shot: n20-star6.png', JSON.stringify(sixClip))

// ── 星级变量：读的是当前 CSS（还没注旧值） ─────────────────────
const vars = await page.evaluate(() => {
  const layer = document.querySelector('.lo4-layer')
  const out = {}
  const probe = (n) => {
    const d = document.createElement('i')
    d.className = `is-star${n}`
    d.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:1px;height:1px;border:1px solid var(--star-edge)'
    layer.appendChild(d)
    const cs = getComputedStyle(d)
    const v = {
      aura: parseFloat(cs.getPropertyValue('--star-aura')),
      op: Number(cs.getPropertyValue('--star-op')),
      nameB: Number(cs.getPropertyValue('--star-name-b')),
      edgeB: Number(cs.getPropertyValue('--star-edge-b')),
      edge: cs.borderTopColor,
    }
    d.remove()
    return v
  }
  for (let n = 1; n <= 6; n++) out[n] = probe(n)
  return out
})
console.log('star vars:', JSON.stringify(vars, null, 1))
for (const k of ['aura', 'op', 'nameB', 'edgeB']) {
  if (!(vars[3][k] < vars[4][k])) throw new Error(`3★ ${k}=${vars[3][k]} 不严格小于 4★ ${vars[4][k]}`)
}
for (const k of ['aura', 'op', 'nameB', 'edgeB']) {
  if (!(vars[1][k] < vars[2][k] && vars[2][k] < vars[3][k])) {
    throw new Error(`1/2/3★ 没有拉开：${k} = ${vars[1][k]} / ${vars[2][k]} / ${vars[3][k]}`)
  }
}

// ── ④ 提亮前 / 后对照 ──────────────────────────────────────────
// 重新进一局，避免上一轮暂停动画 / 关闭面板留下的状态干扰
await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 })
await enterGame()
await setTower({ platform: ID.platform, power: ID.power, carrier: ID.carrier4 })
await openPanel()
await page.keyboard.press('2') // 动力根：候选刚好 1~5★ 七行
await page.waitForSelector('.lo4-item', { timeout: 5000 })
await sleep(400)
await freezeAnimations({ __default: 1000 })
const afterBuf = await page.screenshot()

// 把 N18 的旧值 + 旧底色注回去，模拟「提亮前」
await page.addStyleTag({
  content: `
    .lo4-layer { background: rgba(var(--void-rgb), 0.94) !important; }
    .lo4-panel { background: radial-gradient(circle at 50% 46%, rgba(var(--order-rgb), 0.1), transparent 44%), var(--bg) !important; }
    .lo4-list { background: rgba(var(--ink-rgb), 0.92) !important; }
    .lo4-slot.is-empty { border-color: var(--gray-500) !important; background-color: rgba(var(--bg-deep-rgb), 0.72) !important; }
    .lo4-slot.is-filled { background-color: var(--panel-2) !important; }
    .lo4-item { background-color: transparent !important; background-image: none !important; animation: none !important; }
    .lo4-item.is-star5, .lo4-item.is-star6 { background-color: transparent !important; background-image: none !important; animation: none !important; }
    .lo4-flake, .lo4-part { display: none !important; }
    .lo4-slot.is-star5 .lo4-aura { box-shadow: 0 0 16px -2px var(--star), 0 0 30px -8px var(--star) !important; }
    .lo4-slot.is-star6 .lo4-aura {
      border-color: color-mix(in srgb, var(--star-6-pink) 50%, transparent) !important;
      box-shadow: 0 0 10px -2px color-mix(in srgb, var(--star-6-pink) 30%, transparent), 0 0 16px -4px color-mix(in srgb, var(--star-6-blue) 30%, transparent), 0 0 22px -6px color-mix(in srgb, var(--star-6-green) 28%, transparent), 0 0 28px -8px color-mix(in srgb, var(--star-6-yellow) 25%, transparent) !important;
    }
    .lo4-layer .is-star1 { --star-aura: 4px; --star-op: 0.10; --star-name-b: 0.62; --star-edge-b: 0.45; }
    .lo4-layer .is-star2 { --star-aura: 7px; --star-op: 0.17; --star-name-b: 0.78; --star-edge-b: 0.60; }
    .lo4-layer .is-star3 { --star-aura: 10px; --star-op: 0.25; --star-name-b: 0.92; --star-edge-b: 0.78; }
    .lo4-layer .is-star4 { --star-aura: 12px; --star-op: 0.35; --star-name-b: 0.96; --star-edge-b: 1; }
    .lo4-layer .is-star5 { --star-op: 0.32; }
    .lo4-layer .is-star6 { --star-op: 0.30; }
    .lo4-slot.is-filled.is-star5:not(.is-just)::before {
      background: conic-gradient(from var(--n17-angle, 0deg), transparent 0deg 240deg, var(--star-5-line) 240deg 360deg) !important;
      opacity: 0.6 !important;
    }
    .lo4-slot.is-filled.is-star6:not(.is-just)::before { filter: saturate(0.45) !important; opacity: 0.75 !important; }
  `,
})
await sleep(300)
const beforeBuf = await page.screenshot()

// Puppeteer 25 返回 Uint8Array，不能直接 .toString('base64')
const b64 = (buf) => `data:image/png;base64,${Buffer.from(buf).toString('base64')}`
const compose = await browser.newPage()
await compose.setViewport({ width: 3264, height: 1080, deviceScaleFactor: 1 })
await compose.setContent(
  `<html><body style="margin:0;background:#07090b;color:#c9d2da;font:14px system-ui,sans-serif">
    <div style="display:flex;gap:16px;padding:16px">
      <div><div style="padding:6px 0">提亮前</div><img width="1600" src="${b64(beforeBuf)}"></div>
      <div><div style="padding:6px 0">提亮后</div><img width="1600" src="${b64(afterBuf)}"></div>
    </div>
  </body></html>`,
)
await sleep(300)
const dimPath = resolve(OUT, 'n20-dim.png')
await compose.screenshot({ path: dimPath })
console.log('shot: n20-dim.png 3264x1080')
await compose.close()

console.log('--- errors ---')
console.log(errors.length ? errors.join('\n') : '(none)')
await browser.close()
