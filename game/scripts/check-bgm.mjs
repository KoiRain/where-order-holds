// 验收：file:// 打开单文件成品，背景音乐能不能从 audio/ 目录读到并播放。
//
// 分两种模式：
//   · dist/audio/menu.mp3 存在 → 验播放（音量 / loop / 相对路径 / 时间在走）
//   · 不存在                  → 验"完全不请求"（不许有 <audio>，也不许有 404 红字）
import puppeteer from 'puppeteer-core'
import { launchBrowser } from './browser.mjs'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { standaloneTarget } from './standalone-target.mjs'

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const file = process.env.CX_STANDALONE
  ? resolve(process.cwd(), process.env.CX_STANDALONE)
  : standaloneTarget(process.cwd()).file
if (!existsSync(file)) {
  console.error(`找不到单文件版，先跑构建：${file}`)
  process.exit(1)
}
const haveMenu = existsSync(resolve(dirname(file), 'audio/menu.mp3'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let fails = 0
const ok = (n, p, extra = '') => {
  if (!p) fails++
  console.log(`${p ? 'OK  ' : 'FAIL'} ${n}${extra ? ' · ' + extra : ''}`)
}

if (!haveMenu) console.log('（dist/audio/menu.mp3 不在 → 只验"缺文件时不请求、不报错"）\n')

const browser = await launchBrowser({
  executablePath: EDGE,
  headless: true,
  args: ['--no-sandbox', '--hide-scrollbars', '--autoplay-policy=user-gesture-required'],
  defaultViewport: { width: 1440, height: 900 },
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[console] ${m.text()}`)
})

await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(1200)

const state = async () =>
  page.evaluate(() => {
    const el = document.querySelector('audio[data-bgm]')
    if (!el) return null
    return {
      track: el.dataset.bgm,
      src: el.getAttribute('src'),
      paused: el.paused,
      time: Number(el.currentTime.toFixed(2)),
      volume: Number(el.volume.toFixed(2)),
      loop: el.loop,
      error: el.error ? el.error.code : null,
    }
  })

const countAudio = async () => page.evaluate(() => document.querySelectorAll('audio').length)

const before = await state()
ok('进主菜单时先不出声（等首次手势）', before === null || before.paused, JSON.stringify(before))
ok('加载阶段没有报错', errors.length === 0, errors.slice(0, 2).join(' | '))

await page.mouse.click(700, 500)
await sleep(2500)

if (haveMenu) {
  const after = await state()
  ok('首次点击后 menu 开始播放', !!after && after.track === 'menu' && !after.paused, JSON.stringify(after))
  ok('音量压低到 0.28 附近', !!after && after.volume > 0.2 && after.volume <= 0.29, String(after?.volume))
  ok('loop 打开', !!after && after.loop)
  ok('资源路径是相对页面的 audio/', !!after && after.src === 'audio/menu.mp3', after?.src)
  ok('没有解码错误', !!after && after.error === null, String(after?.error))

  await sleep(1500)
  const t2 = await state()
  ok('时间在走（真的在播）', t2.time > after.time, `${after.time}s → ${t2.time}s`)
} else {
  const n = await countAudio()
  ok('没有音乐文件时根本不请求（页面上 0 个 <audio>）', n === 0, `count=${n}`)
}

const clickText = async (t) => {
  await page.evaluate((t2) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const el = [...document.querySelectorAll('button')].find((b) => norm(b.textContent).includes(norm(t2)))
    el?.click()
  }, t)
  await sleep(650)
}
await clickText('关卡选择')
await clickText('守序')
await clickText('开始')
await sleep(1500)

if (haveMenu) {
  const haveTide = existsSync(resolve(dirname(file), 'audio/tide.mp3'))
  const audio = await page.evaluate(() =>
    [...document.querySelectorAll('audio[data-bgm]')].map((e) => ({
      t: e.dataset.bgm,
      paused: e.paused,
      err: e.error ? e.error.code : null,
    })),
  )
  ok(
    haveTide ? '进对局后切到 tide' : '对局曲不在时不请求、不报错',
    haveTide ? audio.some((x) => x.t === 'tide' && x.err === null) : !audio.some((x) => x.t === 'tide'),
    JSON.stringify(audio),
  )
}

ok('全程没有页面异常 / 404 红字', errors.length === 0, errors.slice(0, 2).join(' | '))

console.log(fails === 0 ? '全部通过' : `${fails} 项失败`)
await browser.close()
process.exit(fails === 0 ? 0 : 1)
