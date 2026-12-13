// T5 手动验收（10.3）的自动化版：用 file:// 打开单文件版，按清单逐条走。
// 覆盖：开始 → 选关 → 开局 → 塔条/连放/右键取消 → 空格 → ESC 暂停（冻结/设置/退出）
//       → 调试模式 → 属性页（改 999 / 防抖写盘 / 重进仍生效 / 新怪 999 / 已改清空）
//       → 调试模式暂停（退出调试模式 / 挡住调试中心）→ 回对局。
import { launchBrowser } from './browser.mjs'
import { copyFileSync, mkdirSync, mkdtempSync, existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomBytes } from 'node:crypto'
import { standaloneTarget } from './standalone-target.mjs'
import { createLocalServer } from './serve-local.mjs'

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
// 目录版才是玩家实际拿到的东西，而且 `developer.local` 只在目录版里生效：
// 编辑列表、调试中心这一整套断言都要开发者身份，单文件默认是玩家，走 file:// 必然红。
// 所以默认起本地服务跑目录版，数据复制到临时目录，检查不写回归档。
// CX_DEV_URL 指向已在跑的服务器；CX_STANDALONE 仍可强制走单文件（身份断言会失败）。
const out = resolve(process.cwd(), '.shots')
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

let server = null
let url
if (process.env.CX_DEV_URL) {
  url = process.env.CX_DEV_URL
} else if (process.env.CX_STANDALONE) {
  const file = resolve(process.cwd(), process.env.CX_STANDALONE)
  if (!existsSync(file)) {
    console.error(`找不到单文件版，先跑构建：${file}`)
    process.exit(1)
  }
  url = pathToFileURL(file).href
} else {
  const target = standaloneTarget(process.cwd())
  const release = resolve(target.folder, target.version)
  if (!existsSync(join(release, 'index.html'))) {
    console.error(`找不到目录版，先跑构建：${release}`)
    process.exit(1)
  }
  const proofFile = join(release, 'developer.local')
  if (!existsSync(proofFile)) {
    console.error(`目录版缺少 developer.local，无法载入开发者会话：${proofFile}`)
    process.exit(1)
  }
  mkdirSync(resolve(process.cwd(), '.tmp'), { recursive: true })
  const dataDir = mkdtempSync(resolve(process.cwd(), '.tmp/standalone-check-'))
  copyFileSync(join(release, 'data/game-data.json'), join(dataDir, 'game-data.json'))
  const token = randomBytes(24).toString('hex')
  const proof = readFileSync(proofFile, 'utf8').trim()
  server = createLocalServer(release, dataDir, { token, proof, connect: (response) => response.end() })
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready))
  url = `http://127.0.0.1:${server.address().port}/?local-files&launcher=${token}`
}
const browser = await launchBrowser({
  args: ['--disable-gpu', '--no-sandbox', '--hide-scrollbars'],
  defaultViewport: { width: 1600, height: 1000, deviceScaleFactor: 1 },
})
try {
const page = await browser.newPage()
const errors = []
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`[error] ${m.text()}`)
})
page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`))

const clickText = async (text) => {
  const ok = await page.evaluate((t) => {
    const norm = (s) => (s ?? '').replace(/\s+/g, '')
    const els = [...document.querySelectorAll('button, [role="button"], [role="radio"]')]
    const hit = els.find((el) => norm(el.textContent).includes(norm(t)))
    if (!hit) return false
    hit.click()
    return true
  }, text)
  await sleep(350)
  return ok
}

/** 精确打开调试中心的「属性」页签（按文本找会先撞上名字里含「属性」的引导条芯片） */
const openSpawnAttrsTab = async () => {
  const ok = await page.evaluate(() => {
    const btn = document.querySelector('[data-role="spawn-top-tab"][data-tab="attr"]')
    if (!btn) return false
    btn.click()
    return true
  })
  await sleep(350)
  return ok
}

const results = {}
const check = (name, ok, extra = '') => {
  results[name] = ok
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
}

/** 进游戏：开始 → 关卡选择 → 守序 → 开始 */
// T10.2：进关默认冻结等部署；每次进/回到对局都要按一下，否则时间永远 0
const ensureDeployed = async () => {
  for (let i = 0; i < 10; i++) {
    const btn = await page.$('.g-hud-deploy')
    if (btn) { await btn.click(); await sleep(400); return }
    await sleep(200)
  }
}

const enterGame = async () => {
  await page.waitForSelector('.sh-start, .sh-select, .game-canvas', { timeout: 20000 })
  if (await page.$('.game-canvas')) { await ensureDeployed(); return }
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  if (!(await page.$('.sh-detail'))) {
    const level = await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(button => button.querySelector('.sh-level-code')?.textContent?.trim() === '0-1'))
    await level.asElement().click()
  }
  const start = await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', { visible: true })
  await start.click()
  await page.waitForSelector('.game-canvas', { timeout: 20000 })
  await sleep(600)
  await sleep(1500)
  await ensureDeployed()
  await sleep(300)
}

/** 找 canvas 上的某个可建格 / 可走格（世界坐标 → 屏幕坐标） */
const findCell = (kind) =>
  page.evaluate((k) => {
    const { state, camera } = window.__CX__
    const rect = document.querySelector('.game-canvas').getBoundingClientRect()
    for (let y = 0; y < state.rows; y++) {
      for (let x = 0; x < state.cols; x++) {
        const i = y * state.cols + x
        if (state.towers.some((t) => t.cx === x && t.cy === y)) continue
        if (state.enemies.some((e) => Math.floor(e.y / state.cell) * state.cols + Math.floor(e.x / state.cell) === i)) continue
        if (k === 'build') {
          if (state.tiles[i] !== 1 || state.dirt[i] > 0.001) continue
        } else {
          if (state.tiles[i] !== 2) continue
        }
        const sx = rect.left + camera.x + (x + 0.5) * state.cell * camera.scale
        const sy = rect.top + camera.y + (y + 0.5) * state.cell * camera.scale
        // 调试模式的浮窗（调试中心 / 游戏属性控制器）可能盖住地图格。
        // 只挑真正落在画布上的格：否则鼠标移过去打在浮窗上，
        // 画布收不到 mousemove，/spawn 会报「鼠标不在图上」。
        const top = document.elementFromPoint(sx, sy)
        if (!top || !top.classList.contains('game-canvas')) continue
        return { x, y, sx, sy }
      }
    }
    return null
  }, kind)

/** 读一页状态 */
const gameInfo = () =>
  page.evaluate(() => {
    const s = window.__CX__?.state
    if (!s) return null
    return {
      time: s.time,
      energy: s.energy,
      towers: s.towers.length,
      enemies: s.enemies.length,
      maxHp: s.enemies[0]?.maxHp ?? null,
      integrity: s.integrity,
      maxIntegrity: s.maxIntegrity,
    }
  })

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForSelector('body', { timeout: 20000 })
await sleep(1000)
await page.screenshot({ path: resolve(out, 't5-01-start.png') })
check('开始界面渲染', await page.evaluate(() => (document.body.innerText ?? '').includes('存序无终')))

// ---- 选关：没有模式选择 ----
await clickText('关卡选择')
// 过场结束时焦点会从淡出层的宿主回到 body；等它走完再测命令条的聚焦
await sleep(900)

// ==================================================================
// T11β-b：选关页开发者模式（/ 再按 1）
// 覆盖：开关、四种操作、+ 新关卡可玩、刷新保持、回读校验失败显示未保存。
// 跑完会清掉 cunxu.levels.v1 并刷新，后面的既有验收看到的是原始关卡书。
// ==================================================================
const devBarVisible = () => page.evaluate(() => Boolean(document.querySelector('.sh-dev-bar')))
const cmdBarVisible = () => page.evaluate(() => Boolean(document.querySelector('.g-cmd')))
const cmdBarText = () => page.evaluate(() => document.querySelector('.g-cmd')?.textContent ?? '')
// T11β-c：按 / 浮出可见命令条 → 输入 1 回车
const pressSlashOne = async () => {
  await page.keyboard.press('/')
  await sleep(150)
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await sleep(320)
}
const levelNames = () => page.$$eval('.sh-level-card .sh-level-name', (els) => els.map((e) => e.textContent))
const sectorNames = () => page.$$eval('.sh-sector-head h2', (els) => els.map((e) => e.textContent))

/** 点第 index 张关卡卡片上的开发者按钮（改名/上移/下移/删除），第二次点删除即确认 */
const devLevelButton = async (index, label) => {
  const ok = await page.evaluate(
    ({ index, label }) => {
      const card = document.querySelectorAll('.sh-level-card')[index]
      if (!card) return false
      const norm = (s) => (s ?? '').replace(/\s+/g, '')
      const btn = [...card.querySelectorAll('.sh-level-dev button')].find(
        (b) => norm(b.textContent) === norm(label),
      )
      if (!btn) return false
      btn.click()
      return true
    },
    { index, label },
  )
  await sleep(260)
  return ok
}

/** 扇区头按钮：0 改名 / 1 上移 / 2 下移 */
const devSectorButton = async (index, buttonIndex) => {
  const ok = await page.evaluate(
    ({ index, buttonIndex }) => {
      const sector = document.querySelectorAll('.sh-sector')[index]
      const btn = sector?.querySelectorAll('.sh-sector-dev button')[buttonIndex]
      if (!btn) return false
      btn.click()
      return true
    },
    { index, buttonIndex },
  )
  await sleep(260)
  return ok
}

const renameInPlace = async (selector, text) => {
  await page.waitForSelector(selector, { timeout: 3000 })
  await sleep(120)
  // 受控 input 用原生 setter + input 事件最稳；直接把「用户填进去的值」交给组件，
  // 再按 Enter 走它自己的确认分支（和手输完全同一条代码路径）。
  await page.evaluate(
    ({ selector, text }) => {
      const el = document.querySelector(selector)
      if (!el) return
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(el, text)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    },
    { selector, text },
  )
  await sleep(80)
  await page.focus(selector)
  await page.keyboard.press('Enter')
  await sleep(320)
}

const reloadToSelect = async () => {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sleep(900)
  if (!(await page.$('.sh-select'))) await clickText('关卡选择')
  await sleep(320)
}

// ---- T11β-c 001：选关页按 / 浮出可见命令条 ----
check('T11β-c：选关页初始没有命令条', !(await cmdBarVisible()))
await page.keyboard.press('/')
await sleep(180)
const cmdFocused = await page.evaluate(() =>
  document.activeElement?.matches('.g-cmd input[aria-label="命令输入"]') ?? false,
)
check('T11β-c：按 / 浮出命令条且光标在输入框里', (await cmdBarVisible()) && cmdFocused)
await page.keyboard.type('abc')
await page.keyboard.press('Enter')
await sleep(150)
check(
  'T11β-c：未知命令只在条上回一句，不报错、不切模式',
  (await cmdBarText()).includes('未知命令') && (await cmdBarVisible()) && !(await devBarVisible()),
  await cmdBarText(),
)
await page.keyboard.press('Escape')
await sleep(150)
check(
  'T11β-c：命令条开着按 Esc → 条消失且模式不变',
  !(await cmdBarVisible()) && !(await devBarVisible()),
)

check('T11β-b：选关页初始没有开发者条', !(await devBarVisible()))
await pressSlashOne()
check('T11β-b：/ 1 打开开发者条', await devBarVisible())
await pressSlashOne()
check('T11β-b：再按 / 1 关闭开发者条', !(await devBarVisible()))
await pressSlashOne()

const devLabels = await page.$$eval('.sh-level-card .sh-level-dev button', (els) =>
  els.map((e) => (e.textContent ?? '').replace(/\s+/g, '')),
)
check(
  'T11β-b：关卡卡片出现改名/上移/下移/删除',
  ['改名', '上移', '下移', '删除'].every((t) => devLabels.includes(t)),
  devLabels.join('/'),
)

// ---- 改名：立即生效、刷新还在、空名回填 ----
await devLevelButton(0, '改名')
await renameInPlace('.sh-level-edit .sh-dev-input', '测试改名')
let names = await levelNames()
check('T11β-b：改名立即生效', names[0] === '测试改名', names.join(','))

await reloadToSelect()
names = await levelNames()
check('T11β-b：改名刷新后还在', names[0] === '测试改名', names.join(','))

await pressSlashOne()
await devLevelButton(0, '改名')
await renameInPlace('.sh-level-edit .sh-dev-input', '')
names = await levelNames()
check('T11β-b：空名回填原名', names[0] === '测试改名', names.join(','))

// ---- + 新关卡：自动编号、完整存盘、点开始能进对局 ----
const addClicked = await page.evaluate(() => {
  const btn = document.querySelector('.sh-level-add')
  if (!btn) return false
  btn.click()
  return true
})
await sleep(500)
const addTitle = await page.$eval('.sh-detail-title input', (e) => e.value).catch(() => '')
const autoSelected = await page.$eval('.sh-detail-title input', (e) =>
  e === document.activeElement && e.selectionStart === 0 && e.selectionEnd === e.value.length,
).catch(() => false)
const addSaved = await page.evaluate(() => {
  try {
    return JSON.parse(localStorage.getItem('cunxu.levels.v1') || 'null')
  } catch {
    return null
  }
})
check(
  'T11β-d：＋新关卡自动进详情，且是空关卡（无波无潮，emptyMap）',
  addClicked &&
    addTitle === '新关卡 2' && autoSelected &&
    addSaved?.added?.length === 1 &&
    Array.isArray(addSaved.added[0].spawn) &&
    addSaved.added[0].spawn.length === 0 &&
    addSaved.added[0].tide?.total === 0 &&
    addSaved.added[0].emptyMap === true,
  addTitle,
)

// 新关卡直接进详情页，详情页里也能就地改名
await page.keyboard.press('Escape')
const detailRename = await page.$('.sh-detail-rename')
check('T11β-b：详情页有改名入口', Boolean(detailRename))
if (detailRename) {
  await detailRename.click()
  await renameInPlace('.sh-detail-title .sh-dev-input', '详情改名')
}
const detailTitleNow = await page.$eval('.sh-detail-title', (e) => e.textContent ?? '').catch(() => '')
check('T11β-b：详情页改名立即生效', detailTitleNow.includes('详情改名'), detailTitleNow)

// 空关卡：开始被拦，改走「进去布置」——进关即打开图编
const setupBlocked = await page.evaluate(() => {
  const hint = document.querySelector('[data-role="setup-hint"]')
  const edit = document.querySelector('[data-role="start-edit"]')
  const start = [...document.querySelectorAll('.sh-modal-foot button')].find(
    (b) => (b.textContent ?? '').trim() === '开始',
  )
  return { hint: hint?.textContent ?? '', hasEdit: !!edit, startDisabled: !!start?.disabled }
})
check(
  'T11β-d：空关卡「开始」被拦，提示先说布置',
  setupBlocked.hasEdit && setupBlocked.startDisabled && setupBlocked.hint.includes('还是空的'),
  JSON.stringify(setupBlocked),
)
await page.click('[data-role="start-edit"]')
await page.waitForSelector('.game-canvas', { timeout: 20000 })
await sleep(1200)
check(
  'T11β-d：「进去布置」进关即打开图编',
  Boolean(await page.$('.game-canvas')) && Boolean(await page.$('.tile-strip')),
)

await reloadToSelect()
names = await levelNames()
check(
  'T11β-b：新增关卡刷新后还在',
  names.length === 2 && names.some((n) => n.includes('详情改名')),
  names.join(','),
)

// ---- 关卡排序：上移后换位，刷新保持 ----
await pressSlashOne()
await devLevelButton(1, '上移')
names = await levelNames()
check('T11β-b：关卡上移改变顺序', names[0].includes('详情改名'), names.join(','))

await reloadToSelect()
names = await levelNames()
check('T11β-b：关卡顺序刷新后保持', names[0].includes('详情改名'), names.join(','))

// ---- 扇区改名 / 排序：刷新保持 ----
await pressSlashOne()
await devSectorButton(0, 0)
await renameInPlace('.sh-sector-head .sh-dev-input', '试验区')
let sectors = await sectorNames()
check('T11β-b：扇区改名生效', sectors[0] === '试验区', sectors.join(','))

await devSectorButton(0, 2)
sectors = await sectorNames()
check('T11β-b：扇区下移换位', sectors[0] === '第一扇区' && sectors[1] === '试验区', sectors.join(','))

await reloadToSelect()
sectors = await sectorNames()
check(
  'T11β-b：扇区名字与顺序刷新后保持',
  sectors[0] === '第一扇区' && sectors[1] === '试验区',
  sectors.join(','),
)

// 把扇区顺序还原，方便后面找第零扇区
await pressSlashOne()
const restoredSector = await page.evaluate(() => {
  const sector = [...document.querySelectorAll('.sh-sector')].find((s) =>
    (s.querySelector('h2')?.textContent ?? '').includes('试验区'),
  )
  const btn = sector?.querySelectorAll('.sh-sector-dev button')[1]
  if (!btn) return false
  btn.click()
  return true
})
await sleep(300)
check('T11β-b：扇区上移还原', restoredSector && (await sectorNames())[0] === '试验区')

// ---- 删除：新增关卡真删；内置关卡只记 hidden，存档战绩不动 ----
await devLevelButton(0, '删除')
await devLevelButton(0, '确认删除')
names = await levelNames()
check(
  'T11β-b：删除新增关卡后列表少一项',
  names.length === 1 && !names.some((n) => n.includes('详情改名')),
  names.join(','),
)

const saveBeforeDelete = await page.evaluate(() => localStorage.getItem('cunxu.save'))
await devLevelButton(0, '删除')
await devLevelButton(0, '确认删除')
const afterDelete = await page.evaluate(() => {
  let parsed = null
  try {
    parsed = JSON.parse(localStorage.getItem('cunxu.levels.v1') || 'null')
  } catch {
    parsed = null
  }
  return {
    names: [...document.querySelectorAll('.sh-level-card .sh-level-name')].map((e) => e.textContent),
    parsed,
    save: localStorage.getItem('cunxu.save'),
  }
})
check('T11β-b：删除内置关卡后列表少一项', afterDelete.names.length === 0)
check(
  'T11β-b：内置关卡只记 hidden、新增记录已清掉',
  Boolean(afterDelete.parsed?.levels?.some((row) => row.id === '0-1' && row.hidden === true)) &&
    afterDelete.parsed?.added?.length === 0,
)
check('T11β-b：删除不抹存档战绩', afterDelete.save === saveBeforeDelete)

await reloadToSelect()
names = await levelNames()
check('T11β-b：删除内置关卡刷新不回来', names.length === 0, names.join(','))

// ---- 写盘回读校验：注入坏数据必须显示「未保存」 ----
await page.evaluate(() => localStorage.removeItem('cunxu.levels.v1'))
await reloadToSelect()
await pressSlashOne()
await page.evaluate(() => {
  const original = Storage.prototype.setItem
  window.__cxOriginalSetItem = original
  Storage.prototype.setItem = function setItem(key, value) {
    if (key === 'cunxu.levels.v1') {
      return original.call(this, key, String(value).slice(0, 16))
    }
    return original.call(this, key, value)
  }
})
await devLevelButton(0, '改名')
await renameInPlace('.sh-level-edit .sh-dev-input', '注入坏数据')
const devWarn = await page.evaluate(() => document.querySelector('.sh-dev-warn')?.textContent ?? '')
check('T11β-b：回读校验失败显示未保存', devWarn.includes('未保存'), devWarn)

await page.evaluate(() => {
  Storage.prototype.setItem = window.__cxOriginalSetItem
  delete window.__cxOriginalSetItem
})
await devLevelButton(0, '改名')
await renameInPlace('.sh-level-edit .sh-dev-input', '恢复保存')
const warnGone = await page.evaluate(() => !document.querySelector('.sh-dev-warn'))
names = await levelNames()
check('T11β-b：恢复后状态变回已保存', warnGone && names[0] === '恢复保存', names.join(','))

// 清掉本段产生的覆盖层，恢复内置关卡书，后面的验收不受影响
await page.evaluate(() => localStorage.removeItem('cunxu.levels.v1'))
await reloadToSelect()
names = await levelNames()
check('T11β-b：清掉覆盖层后回到原始关卡书', names[0] === '守序', names.join(','))

await clickText('守序')
check('关卡详情没有模式选择', await page.evaluate(() => !(document.body.innerText ?? '').includes('模式')))

// ---- T11β-c 001 / 003：详情页也有命令条；副标题与误导文案都没了 ----
const detailText = await page.evaluate(() => document.body.innerText ?? '')
check(
  'T11β-c：0-1 详情页没有副标题（湿地边缘 / 第一章）',
  !detailText.includes('湿地边缘') && !detailText.includes('第一章'),
  detailText.slice(0, 120),
)
check('T11β-c：任何界面都不再出现「需先进入关卡」', !detailText.includes('需先进入关卡'))
await page.keyboard.press('/')
await sleep(180)
check('T11β-c：关卡详情页按 / 也出命令条', await cmdBarVisible())
await page.keyboard.press('Escape')
await sleep(180)
check(
  'T11β-c：详情页 Esc 只关命令条，不关详情',
  !(await cmdBarVisible()) && Boolean(await page.$('.sh-detail')),
)

// ---- T10.5 过场：关卡详情 → 对局 ----
// 过场只有 220+300+260ms，靠 waitForSelector 再 evaluate 会被负载拖到节点已卸载。
// 先挂 MutationObserver，节点一出现就把背景/文案/pointer-events 存到 window 上。
await page.evaluate(() => {
  window.__fadeProbe = null
  const obs = new MutationObserver(() => {
    const el = document.querySelector('[data-transition]')
    if (el && !window.__fadeProbe) {
      window.__fadeProbe = {
        bg: getComputedStyle(el).backgroundColor,
        text: el.textContent ?? '',
        pointer: getComputedStyle(el).pointerEvents,
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      }
    }
  })
  obs.observe(document.body, { childList: true, subtree: true })
})
// 手动点「开始」并立刻取样：clickText 自带的 350ms 睡眠会错过 220ms 的淡入
const startClicked = await page.evaluate(() => {
  const norm = (s) => (s ?? '').replace(/\s+/g, '')
  const btn = [...document.querySelectorAll('button')].find(
    (b) => !b.disabled && norm(b.textContent).includes('开始'),
  )
  if (!btn) return false
  btn.click()
  return true
})
const fadeSeen = await page
  .waitForSelector('[data-transition]', { timeout: 2000 })
  .then(() => true)
  .catch(() => false)
const fade = await page.evaluate(() => {
  const probe = window.__fadeProbe
  if (probe) return probe
  // 兜底：观察器没触发时再现场读一次（可能已经卸载，返回 null）
  const el = document.querySelector('[data-transition]')
  return {
    bg: el ? getComputedStyle(el).backgroundColor : null,
    htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    text: el ? (el.textContent ?? '') : '',
    pointer: el ? getComputedStyle(el).pointerEvents : null,
  }
})
await page.waitForSelector('.game-canvas', { timeout: 20000 })
const fadeGone = await page
  .waitForFunction(() => !document.querySelector('[data-transition]'), { timeout: 5000 })
  .then(() => true)
  .catch(() => false)
await sleep(120)
const canvasOk = await page.evaluate(() => {
  const c = document.querySelector('.game-canvas')
  if (!c) return null
  const r = c.getBoundingClientRect()
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
  return { focused: document.activeElement === c, topmost: top === c }
})
check(
  '进关时出现过场层，结束后消失、画布可交互',
  startClicked &&
    fadeSeen &&
    fadeGone &&
    fade.text.includes('编织中') &&
    fade.pointer === 'none' &&
    canvasOk?.focused === true &&
    canvasOk?.topmost === true,
  JSON.stringify({ startClicked, fadeSeen, fadeGone, fade: { text: fade.text, pointer: fade.pointer }, canvasOk }),
)
check(
  '过场期间背景是 #0b0d10（不是白底）',
  fade.bg === 'rgb(11, 13, 16)' && fade.htmlBg === 'rgb(11, 13, 16)',
  JSON.stringify({ bg: fade.bg, htmlBg: fade.htmlBg }),
)

await sleep(1500)
await page.screenshot({ path: resolve(out, 't5-02-game.png') })

// ---- T10.0.10b：资源统一叫「序流」；开局写多少就是多少 ----
const startResource = await page.evaluate(() => {
  const s = window.__CX__?.state
  return {
    energy: s?.energy ?? null,
    difficulty: s?.cfg?.difficulty?.id ?? null,
    label: document.querySelector('.g-hud-energy-label')?.textContent ?? '',
    hasOldWord: (document.body.innerText ?? '').includes('序能'),
  }
})
check(
  '顶栏标签叫「序流」，整个界面搜不到「序能」',
  startResource.label === '序流' && startResource.hasOldWord === false,
  JSON.stringify(startResource),
)
check(
  '开局序流 = 设定值 170（难度不再乘起始资源）',
  startResource.energy === 170,
  JSON.stringify(startResource),
)

// ---- T11α：顶栏资源（基础矿物 / 高阶矿产）开局就是 0，不隐藏 ----
const stockHud = await page.evaluate(() => ({
  block: !!document.querySelector('.g-hud-stock'),
  text: (document.querySelector('.g-hud-stock')?.textContent ?? '').replace(/\s+/g, ''),
  values: [...document.querySelectorAll('.g-hud-stock-value')].map((e) => e.textContent ?? ''),
  state: window.__CX__?.state?.stock ?? null,
}))
check(
  '顶栏显示「基础矿物 0」「高阶矿产 0」（开局就在，不隐藏）',
  stockHud.block &&
    stockHud.text.includes('基础矿物') &&
    stockHud.text.includes('高阶矿产') &&
    stockHud.values.join('|') === '0|0' &&
    stockHud.state?.ore === 0 &&
    stockHud.state?.rare === 0,
  JSON.stringify(stockHud),
)

// ---- 塔引导条 ----
const strip = await page.evaluate(() => {
  const items = [...document.querySelectorAll('.tower-item')]
  return { count: items.length, text: items.map((e) => e.textContent).join('|') }
})
check(
  '右侧塔引导条',
  strip.count === 2 && strip.text.includes('弹射塔') && strip.text.includes('资源塔'),
  JSON.stringify(strip),
)

// ---- 放置后退出，详情显示；按数字键重新放置并隐藏详情 ----
await page.keyboard.press('1')
await sleep(200)
check('按 1 进入放置态（高亮）', (await page.evaluate(() => document.querySelectorAll('.tower-item.is-on').length)) === 1)

// T11α-d 回归：对局的数字选塔 / Shift+倍速不受图编分组影响
await page.keyboard.press('2')
await sleep(200)
const gameTower2 = await page.evaluate(
  () => document.querySelector('.tower-item.is-on')?.textContent ?? '',
)
await page.keyboard.down('Shift')
await page.keyboard.press('2')
await page.keyboard.up('Shift')
await sleep(200)
const gameSpeed2 = await page.evaluate(
  () => Number((document.querySelector('.g-hud-speed')?.textContent ?? '').replace(/[^\d]/g, '')),
)
check(
  '对局按 2 仍选资源塔、Shift+2 切 2 倍速',
  gameTower2.includes('资源塔') && gameSpeed2 === 2,
  JSON.stringify({ gameTower2, gameSpeed2 }),
)
// 回到 1 号弹射塔，测试放下一座后的退出与详情
await page.keyboard.press('1')
await sleep(200)

const spot1 = await findCell('build')
const before = await gameInfo()
if (spot1) {
  await page.mouse.click(spot1.sx, spot1.sy)
  await sleep(300)
  // 放置成功后退出，并显示刚放下的弹射塔详情。
  await page.waitForFunction(() => document.querySelectorAll('.tower-item.is-on').length === 0)
  await page.waitForSelector('.g-popup[aria-label*="详情"]')
  // 再按数字键进入放置态，详情随即隐藏，然后放第二座。
  await page.keyboard.press('1')
  await sleep(200)
  const popupHiddenWhilePlacing = await page.$('.g-popup') === null
  const spot2 = await findCell('build')
  if (spot2) await page.mouse.click(spot2.sx, spot2.sy)
  await sleep(300)
}
const afterPlace = await gameInfo()
check(
  '放置即退出、详情显隐正确，重新选塔后可再放置',
  afterPlace.towers === before.towers + 2 && afterPlace.energy === before.energy - 80 && popupHiddenWhilePlacing && (await page.$('.tower-item.is-on')) === null && await page.$('.g-popup[aria-label*="详情"]') !== null,
  JSON.stringify({ before, afterPlace, spot1, popupHiddenWhilePlacing }),
)

// ---- 右键取消放置态 + 浏览器菜单被拦 ----
// 监听放在 window 冒泡末端：事件经过画布 / 根节点后，看 defaultPrevented 是否已置位。
await page.evaluate(() => {
  window.__cxCtx = { fired: false, prevented: false }
  window.addEventListener(
    'contextmenu',
    (e) => {
      window.__cxCtx = { fired: true, prevented: e.defaultPrevented }
    },
    { once: true },
  )
})
const anyCell = await findCell('build')
if (anyCell) await page.mouse.click(anyCell.sx, anyCell.sy, { button: 'right' })
await sleep(200)
const ctxAfter = await page.evaluate(() => window.__cxCtx)
const placingAfterRight = await page.evaluate(() => document.querySelectorAll('.tower-item.is-on').length)
check('右键取消放置态', placingAfterRight === 0, JSON.stringify({ placingAfterRight }))
check(
  '右键画布：浏览器菜单被 preventDefault，且仍然取消放置',
  ctxAfter.fired && ctxAfter.prevented && placingAfterRight === 0,
  JSON.stringify(ctxAfter),
)

// ---- 空格切换倍速 ----
await ensureDeployed()   // 万一前面某步把世界重开成潮前，这里补一次
const t0 = (await gameInfo()).time
const beforeSpeed = await page.evaluate(() => window.__CX__.state.speedFactor)
await page.keyboard.press('Space')
await sleep(300)
const spaceState = await page.evaluate(() => ({
  pause: document.querySelectorAll('.g-pause').length,
  speed: window.__CX__.state.speedFactor,
}))
const t1 = (await gameInfo()).time
check('空格轮换倍速（不暂停、时间照走）', spaceState.pause === 0 && t1 > t0 &&
  spaceState.speed === (beforeSpeed >= 1 && beforeSpeed < 3 && Number.isInteger(beforeSpeed) ? beforeSpeed + 1 : 1),
  JSON.stringify({ spaceState, beforeSpeed, t0, t1 }))
await page.keyboard.down('Shift')
await page.keyboard.press('1')
await page.keyboard.up('Shift')

// ---- ESC 暂停弹窗 ----
await page.keyboard.press('Escape')
await sleep(300)
const pausedA = await page.evaluate(() => ({
  pause: document.querySelectorAll('.g-pause').length,
  title: document.querySelector('.g-pause-title')?.textContent ?? '',
  buttons: [...document.querySelectorAll('.g-pause-btn')].map((b) => b.textContent),
}))
const tPaused1 = (await gameInfo()).time
await sleep(700)
const tPaused2 = (await gameInfo()).time
check(
  'ESC 暂停弹窗 + 模拟冻结',
  pausedA.pause === 1 && pausedA.title.includes('暂停中') && Math.abs(tPaused2 - tPaused1) < 1e-9,
  JSON.stringify({ pausedA, tPaused1, tPaused2 }),
)
check(
  '暂停弹窗三个按钮',
  pausedA.buttons.join('|').includes('继续游戏|设置|退出游戏'),
  pausedA.buttons.join('|'),
)
await page.screenshot({ path: resolve(out, 't5-03-pause.png') })

// ---- 第二次 ESC 继续游戏 ----
await ensureDeployed()
await page.keyboard.press('Escape')
await sleep(400)
const resumed = await page.evaluate(() => ({
  pause: document.querySelectorAll('.g-pause').length,
  time: window.__CX__.state.time,
}))
check('第二次 ESC 继续游戏', resumed.pause === 0 && resumed.time > tPaused2, JSON.stringify(resumed))

// 再按一次回到弹窗，测设置 / 退出
await page.keyboard.press('Escape')
await sleep(300)

// ---- 设置 → 关闭 → 回到暂停弹窗 ----
await clickText('设置')
await sleep(300)
const settingsOpen = await page.evaluate(() => document.querySelectorAll('.sh-modal').length)
await clickText('关闭')
await sleep(300)
const backToPause = await page.evaluate(() => document.querySelectorAll('.g-pause').length)
check('弹窗里点设置能开设置、关掉回到暂停弹窗', settingsOpen === 1 && backToPause === 1, JSON.stringify({ settingsOpen, backToPause }))

// ---- 退出游戏 → 回选关 ----
await clickText('退出游戏')
await sleep(500)
check(
  '暂停弹窗「退出游戏」回选关',
  await page.evaluate(() => document.querySelectorAll('.sh-select').length === 1 && document.querySelectorAll('.game-canvas').length === 0),
)

// ---- 重进一局，进调试模式属性页改 999 ----
await enterGame()
await page.keyboard.press('/')
await sleep(250)
await page.keyboard.type('1')
await page.keyboard.press('Enter')
await sleep(600)
const debugUi = await page.evaluate(() => ({
  panel: document.querySelectorAll('.spawn-panel').length,
  strip: document.querySelectorAll('.tile-strip').length,
  text: document.body.innerText.includes('调试中心'),
}))
check('进入调试模式（调试中心 + 地块条）', debugUi.panel === 1 && debugUi.strip === 1 && debugUi.text, JSON.stringify(debugUi))

// ---- T11α：地块条有「矿产」「矿脉」，0-1 里两格矿都铺好了 ----
const oreUi = await page.evaluate(() => {
  const names = [...document.querySelectorAll('.tile-item .tile-name')].map((e) => e.textContent ?? '')
  const s = window.__CX__?.state
  let ore = 0
  let vein = 0
  if (s) for (const t of s.tiles) {
    if (t === 7) ore++
    if (t === 8) vein++
  }
  return { names, ore, vein }
})
check(
  '地块条有「矿产」「矿脉」刷子，0-1 至少 4 格矿产 / 2 格矿脉',
  oreUi.names.includes('矿产') && oreUi.names.includes('矿脉') && oreUi.ore >= 4 && oreUi.vein >= 2,
  JSON.stringify(oreUi),
)

// ---- T11α-j：地块条上方两个横页签，点一下换下面那一排 ----
const readStrip = () =>
  page.evaluate(() => {
    const tabs = [...document.querySelectorAll('.tile-tab')].map((b) => ({
      label: (b.textContent ?? '').trim(),
      on: b.getAttribute('aria-selected') === 'true',
    }))
    const row = document.querySelector('.tile-row')
    const items = row ? [...row.querySelectorAll('.tile-item')] : []
    const checked = items.find((b) => b.getAttribute('aria-checked') === 'true')
    return {
      tabs,
      section: row?.getAttribute('data-section') ?? null,
      aria: row?.getAttribute('aria-label') ?? '',
      keys: items.map((b) => b.querySelector('.tile-key')?.textContent ?? ''),
      names: items.map((b) => b.querySelector('.tile-name')?.textContent ?? ''),
      checked: checked?.querySelector('.tile-name')?.textContent ?? null,
      cursor: items.findIndex((b) => b.querySelector('.tile-key.is-cursor')),
    }
  })

const strip0 = await readStrip()
check(
  '地块条上方两个横页签（地图搭建 / 功能玩法），默认只显示地图搭建 6 格 1~6',
  strip0.tabs.length === 2 &&
    strip0.tabs[0]?.label === '地图搭建' && strip0.tabs[0]?.on &&
    strip0.tabs[1]?.label === '功能玩法' && !strip0.tabs[1]?.on &&
    strip0.section === 'map' &&
    strip0.aria === '地图搭建' &&
    strip0.keys.join(',') === '1,2,3,4,5,6' &&
    strip0.names.join(',') === '普通,路面,空置,墙,矿产,矿脉',
  JSON.stringify(strip0),
)

// 焦点从命令条放回页面，数字键才会走图编分支
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
const errBeforeKeys = errors.length

// 地图搭建页签：按 3 → 空置；按 7 没定义，无反应
await page.keyboard.press('3')
await sleep(250)
const mapAfter3 = await readStrip()
check(
  '地图搭建页签按 3 选到「空置」，角标亮第 3 颗',
  mapAfter3.checked === '空置' && mapAfter3.cursor === 2,
  JSON.stringify(mapAfter3),
)
await page.keyboard.press('7')
await sleep(200)
const mapAfter7 = await readStrip()
check(
  '地图搭建页签按 7 无反应（仍是空置，页面不报错）',
  mapAfter7.checked === '空置' && errors.length === errBeforeKeys,
  JSON.stringify({ checked: mapAfter7.checked, errors: errors.slice(errBeforeKeys, errBeforeKeys + 2) }),
)

// 点页签切到功能玩法：下面那排换成 4 格，选中的笔刷不变
await page.evaluate(() => {
  const tab = [...document.querySelectorAll('.tile-tab')].find((b) => (b.textContent ?? '').includes('功能玩法'))
  tab?.click()
})
await sleep(300)
const afterClick = await readStrip()
check(
  '点「功能玩法」页签：下面换成 4 格 1~4，选中的笔刷仍是空置',
  afterClick.section === 'play' &&
    afterClick.tabs[1]?.on && !afterClick.tabs[0]?.on &&
    afterClick.keys.join(',') === '1,2,3,4' &&
    afterClick.names.join(',') === '污浊,刷怪点,序锚,岔口' &&
    afterClick.checked === null,
  JSON.stringify(afterClick),
)

// 功能玩法页签：1 → 污浊；4 → 岔口；5/6 没有，不响应
await page.keyboard.press('1')
await sleep(200)
const playAfter1 = await readStrip()
await page.keyboard.press('4')
await sleep(200)
const playAfter4 = await readStrip()
await page.keyboard.press('5')
await sleep(200)
const playAfter5 = await readStrip()
check(
  '功能玩法页签按 1 选「污浊」、按 4 选「岔口」',
  playAfter1.checked === '污浊' && playAfter1.cursor === 0 && playAfter4.checked === '岔口' && playAfter4.cursor === 3,
  JSON.stringify({ one: playAfter1.checked, four: playAfter4.checked }),
)
check(
  '功能玩法页签按 5 / 6 无反应（仍是岔口，页面不报错）',
  playAfter5.checked === '岔口' && errors.length === errBeforeKeys,
  JSON.stringify({ checked: playAfter5.checked, errors: errors.slice(errBeforeKeys, errBeforeKeys + 2) }),
)

// 切回地图搭建页签，后面的用例仍从路面开始
await page.evaluate(() => {
  const tab = [...document.querySelectorAll('.tile-tab')].find((b) => (b.textContent ?? '').includes('地图搭建'))
  tab?.click()
})
await sleep(250)

// 后面的用例仍从默认刷子开始（路面），别被上面的 8 号岔口带偏
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.tile-item')].find((b) => (b.textContent ?? '').includes('路面'))
  btn?.click()
})
await sleep(250)

// T10.0.06：第一次进图编时，游戏属性控制器默认收成顶栏芯片，不再挡住地图左上角
const tuneDefault = await page.evaluate(() => ({
  chip: !!document.querySelector('.g-panel-chip-tune'),
  panel: !!document.querySelector('.tune-panel'),
}))
check('游戏属性控制器默认收成芯片（不展开挡地图）', tuneDefault.chip && !tuneDefault.panel, JSON.stringify(tuneDefault))

// ---- T10.0.06 波次系统：四行芯片，逐层下钻 ----
// /1 的命令条还开着；先关掉。万一它已经把暂停打开，点「继续游戏」。
await page.keyboard.press('Escape')
await sleep(300)
if (await page.$('.g-pause')) {
  await clickText('继续游戏')
  await sleep(300)
}

const waveTab = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.spawn-tabs-sub button')].find((b) => (b.textContent ?? '').includes('波次'))
  if (!btn) return false
  btn.click()
  return true
})
await sleep(400)

/**
 * 某一行当前的选择项（文字 / 是否选中）。
 * T10.0.07：天 / 波 / 批还是页签芯片；潮改成时间轴的段。
 */
const chipsOf = (kind) =>
  page.evaluate((k) => {
    if (k === 'tide') {
      return [...document.querySelectorAll('[data-chips="tide"] .spawn-tide-seg')].map((c) => ({
        label: c.querySelector('.spawn-tide-name')?.textContent ?? '',
        on: c.classList.contains('is-on'),
      }))
    }
    return [...document.querySelectorAll(`[data-chips="${k}"] .spawn-wchip`)].map((c) => ({
      label: c.querySelector('.spawn-wchip-txt')?.textContent ?? '',
      on: c.classList.contains('is-on'),
    }))
  }, kind)

/** 点某一行第 index 项（潮点时间轴的段；其余点 pick 按钮） */
const clickChip = async (kind, index) => {
  const ok = await page.evaluate(
    ({ k, i }) => {
      const el =
        k === 'tide'
          ? document.querySelectorAll('[data-chips="tide"] .spawn-tide-seg')[i]
          : document.querySelectorAll(`[data-chips="${k}"] .spawn-wchip-pick`)[i]
      if (!el) return false
      el.click()
      return true
    },
    { k: kind, i: index },
  )
  await sleep(400)
  return ok
}

/** 点某一行末尾的 ＋（潮是时间轴右端的 ＋） */
const clickAdd = async (kind) => {
  const ok = await page.evaluate((k) => {
    const el = document.querySelector(
      k === 'tide'
        ? '[data-chips="tide"] .spawn-tide-add'
        : `[data-chips="${k}"] .spawn-wchip-add`,
    )
    if (!el) return false
    el.click()
    return true
  }, kind)
  await sleep(500)
  return ok
}

/** 点选中芯片上的 ×（潮的删除在右栏，用不到这个 helper） */
const clickOnX = async (kind) => {
  const ok = await page.evaluate((k) => {
    const el = document.querySelector(`[data-chips="${k}"] .spawn-wchip.is-on .spawn-wchip-x`)
    if (!el) return false
    el.click()
    return true
  }, kind)
  await sleep(500)
  return ok
}

// 1. 四行芯片 + 行首标签 + 右栏 + 总览
const fourRows = await page.evaluate(() => {
  const kinds = ['day', 'tide', 'wave', 'batch']
  return {
    count: kinds.filter((k) => document.querySelector(`[data-chips="${k}"]`)).length,
    tags: kinds.map((k) => document.querySelector(`[data-chips="${k}"] .spawn-chip-tag`)?.textContent ?? ''),
    adds: kinds.map(
      (k) =>
        document.querySelectorAll(
          k === 'tide'
            ? '[data-chips="tide"] .spawn-tide-add'
            : `[data-chips="${k}"] .spawn-wchip-add`,
        ).length,
    ),
    panes: document.querySelectorAll('.spawn-editor-pane').length,
    overview: !!document.querySelector('[data-role="schedule-overview"]'),
  }
})
check(
  '四行芯片都在（天 / 潮 / 波 / 批，行首标签齐，右栏 + 总览）',
  waveTab &&
    fourRows.count === 4 &&
    fourRows.tags.join('|') === '天|潮|波|批' &&
    fourRows.adds.every((n) => n === 1) &&
    fourRows.panes === 1 &&
    fourRows.overview,
  JSON.stringify({ waveTab, fourRows }),
)

// 2. 换天会换潮：加一天、把第二天的第一个潮改名、来回切换
const dayBefore = (await chipsOf('day')).length
await clickAdd('day')
const dayAfterAdd = await chipsOf('day')
// 新天自动选中；点它的第一个潮，把名字改成「第二天潮」
await clickChip('tide', 0)
const tideNameInput = await page.$('[data-role="tide-name"]')
if (tideNameInput) {
  await tideNameInput.click()
  await tideNameInput.evaluate((e) => e.select())
  await page.keyboard.type('第二天潮')
  await page.keyboard.press('Tab')
  await sleep(500)
}
const day2Tides = (await chipsOf('tide')).map((c) => c.label)
await clickChip('day', 0)
const day1Tides = (await chipsOf('tide')).map((c) => c.label)
await clickChip('day', 1)
const day2TidesAgain = (await chipsOf('tide')).map((c) => c.label)
// 删掉第二天，恢复单天，后面的检查从第一天的第一个潮开始
const dayDeleted = await clickOnX('day')
const dayAfterDelete = (await chipsOf('day')).length
check(
  '换天会换潮（第二天有自己的潮，切回来不串）',
  dayAfterAdd.length === dayBefore + 1 &&
    dayAfterAdd.some((c) => c.on) &&
    day2Tides.length > 0 &&
    JSON.stringify(day1Tides) !== JSON.stringify(day2Tides) &&
    JSON.stringify(day2TidesAgain) === JSON.stringify(day2Tides) &&
    dayDeleted &&
    dayAfterDelete === dayBefore,
  JSON.stringify({ dayBefore, dayAfterAdd, day1Tides, day2Tides, day2TidesAgain, dayDeleted, dayAfterDelete }),
)

// 3. 换潮会换波：第一天的潮前没有波，点第二个潮（涨潮）后波的数量变
await clickChip('day', 0)
await clickChip('tide', 0)
const wavesAtTide0 = (await chipsOf('wave')).length
await clickChip('tide', 1)
const wavesAtTide1 = (await chipsOf('wave')).length
check(
  '换潮会换波（潮前 → 涨潮，波的数量变）',
  wavesAtTide0 !== wavesAtTide1,
  JSON.stringify({ wavesAtTide0, wavesAtTide1 }),
)

// 4. 选中的批：点第二片，右栏敌人选择器的值与第一片不同（满潮那波正好两批不同敌种）
await clickChip('tide', 2)
const tide2Waves = await chipsOf('wave')
await clickChip('wave', 0)
await clickChip('batch', 0)
const firstEnemy = await page.$eval('[data-role="batch-enemy"]', (e) => e.value)
await clickChip('batch', 1)
const secondEnemy = await page.$eval('[data-role="batch-enemy"]', (e) => e.value)
check(
  '选中的批：点第二片，右栏敌人选择器跟着换',
  tide2Waves.length >= 1 && firstEnemy !== secondEnemy,
  JSON.stringify({ tide2Waves, firstEnemy, secondEnemy }),
)

// 悬停详解：批编辑器里每个数字框 / 选择框都有 Tip 气泡
const tips = await page.evaluate(() => ({
  inputs: document.querySelectorAll('.spawn-editor-pane input[title], .spawn-editor-pane select[title], .spawn-editor-pane input[data-tip], .spawn-editor-pane select[data-tip]').length,
  marks: document.querySelectorAll('.spawn-editor-pane .tip-mark').length,
  bubbles: document.querySelectorAll('.spawn-editor-pane .tip-bubble').length,
}))
check(
  '悬停详解：批编辑器的输入框都带说明（共用气泡）',
  tips.inputs >= 5 && tips.marks >= 5 && tips.bubbles >= 5,
  JSON.stringify(tips),
)

// 5. 每行 ＋ 都能加一片，加完自动选中
const addResults = {}
for (const kind of ['day', 'tide', 'wave', 'batch']) {
  const before = (await chipsOf(kind)).length
  const clicked = await clickAdd(kind)
  const after = await chipsOf(kind)
  addResults[kind] = {
    before,
    clicked,
    after: after.length,
    selected: after.filter((c) => c.on).length,
  }
}
check(
  '每行 ＋ 都能加一片，加完自动选中',
  Object.values(addResults).every((r) => r.clicked && r.after === r.before + 1 && r.selected === 1),
  JSON.stringify(addResults),
)

// 6. 旧视图全部撤掉：时间轴 / 引导条 / 竖列表 / 批次表格 / 顶部组选择器
const oldNodes = await page.evaluate(() => ({
  timeline: document.querySelectorAll('.spawn-timeline, .spawn-timeline-pane, .spawn-timeline-seg, .spawn-timeline-tick').length,
  crumbs: document.querySelectorAll('.spawn-crumbbar, .spawn-crumb-row').length,
  sideList: document.querySelectorAll('.spawn-waves-side, .spawn-wave-item').length,
  batchTable: document.querySelectorAll('.spawn-batch-grid, .spawn-batch-row, .spawn-batch-head').length,
  groupSelect: document.querySelectorAll('.spawn-waves-group').length,
}))
check(
  '旧视图已撤掉（时间轴 / 引导条 / 竖列表 / 批次表格 / 顶部组选择器）',
  Object.values(oldNodes).every((n) => n === 0),
  JSON.stringify(oldNodes),
)

// 7. 批次里能勾两个组：先在刷怪点页建第二个组，再回来勾两片
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.spawn-tabs-sub button')].find((b) => (b.textContent ?? '').includes('刷怪点'))
  btn?.click()
})
await sleep(350)
// T10.0.06：默认图只有一个刷怪格，空组会让「完成」被校验挡住。
// 先用 4 号笔刷补一个刷怪格，再点它合并成组 B —— 两个组都真的有格子。
const extraSpawnCell = await findCell('path')
if (extraSpawnCell) {
  // 刷怪点在「功能玩法」页签里，先切页签再选笔刷
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('.tile-tab')].find((b) => (b.textContent ?? '').includes('功能玩法'))
    tab?.click()
  })
  await sleep(300)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.tile-item')].find((b) => (b.textContent ?? '').includes('刷怪点'))
    btn?.click()
  })
  await sleep(250)
  await page.mouse.click(extraSpawnCell.sx, extraSpawnCell.sy)
  await sleep(500)
  // 点「刚画的那一格」——刷怪格列表按格子下标排序，最后一片不一定是新的
  await page.evaluate(
    ({ x, y }) => {
      const list = document.querySelector('.spawn-sec .spawn-chips')
      const chips = list ? [...list.querySelectorAll('.spawn-chip')] : []
      const want = `(${x},${y})`
      const hit = chips.find((c) => (c.textContent ?? '').replace(/\s+/g, '') === want)
      ;(hit ?? chips[chips.length - 1])?.click()
    },
    { x: extraSpawnCell.x, y: extraSpawnCell.y },
  )
  await sleep(300)
  const merged = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('合并为组'))
    if (!btn || btn.disabled) return false
    btn.click()
    return true
  })
  await sleep(600)
  const spawnGroups = await page.evaluate(() => {
    const sections = [...document.querySelectorAll('.spawn-sec .spawn-chips')]
    return {
      spawns: sections[0] ? sections[0].querySelectorAll('.spawn-chip').length : -1,
      groups: [...document.querySelectorAll('.spawn-group')].map((g) => ({
        name: g.querySelector('input')?.value ?? '',
        cells: g.querySelectorAll('.spawn-chip').length,
        empty: !!g.querySelector('.spawn-warn'),
      })),
    }
  })
  check(
    '刷怪点页能补一个刷怪格并合并成第二个组',
    merged && spawnGroups.spawns >= 2 && spawnGroups.groups.filter((g) => g.cells > 0).length >= 2,
    JSON.stringify({ merged, spawnGroups }),
  )
}
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.spawn-tabs-sub button')].find((b) => (b.textContent ?? '').includes('波次'))
  btn?.click()
})
await sleep(500)
// 确保右栏是批编辑器；没有就选最后一波的第一批
let boxes = await page.$$('[data-role="batch-group"]')
if (boxes.length === 0) {
  const waveList = await chipsOf('wave')
  if (waveList.length > 0) await clickChip('wave', waveList.length - 1)
  const batchList = await chipsOf('batch')
  if (batchList.length > 0) await clickChip('batch', 0)
  boxes = await page.$$('[data-role="batch-group"]')
}
// 依次点两片（分开两个 task，避免同一次事件里读到同一份旧 state）
const emptyWarnShown = await (async () => {
  const ones = await page.$$('[data-role="batch-group"]')
  if (ones.length === 0) return null
  // 先全部取消，验证「这批不会出怪」
  for (const box of ones) {
    const checked = await box.evaluate((e) => e.checked)
    if (checked) {
      await box.click()
      await sleep(250)
    }
  }
  return page.evaluate(() => document.querySelector('[data-role="batch-groups-empty"]')?.textContent ?? null)
})()
for (let i = 0; i < 2; i++) {
  const box = (await page.$$('[data-role="batch-group"]'))[i]
  if (box && !(await box.evaluate((e) => e.checked))) {
    await box.click()
    await sleep(300)
  }
}
const groupPick = await page.evaluate(() => ({
  count: document.querySelectorAll('[data-role="batch-group"]').length,
  checked: [...document.querySelectorAll('[data-role="batch-group"]')].filter((x) => x.checked).length,
  emptyWarn: !!document.querySelector('[data-role="batch-groups-empty"]'),
}))
check(
  '批次里能勾两个组（全不勾时红字提示这批不会出怪）',
  boxes.length >= 2 &&
    groupPick.count >= 2 &&
    groupPick.checked >= 2 &&
    !groupPick.emptyWarn &&
    emptyWarnShown !== null &&
    emptyWarnShown.includes('这批不会出怪'),
  JSON.stringify({ boxes: boxes.length, groupPick, emptyWarnShown }),
)

await page.screenshot({ path: resolve(out, 't10-06-waves.png') })

// ---- T10.0.06 持久化：改潮时长 → 「完成」重开 → 刷新，改动都还在 ----
const SCHED_KEY = 'cunxu.schedule.v1.0-1'
const readScheduleStore = (key) =>
  page.evaluate((k) => {
    let raw = null
    try {
      raw = localStorage.getItem(k)
    } catch {
      raw = null
    }
    const badge = document.querySelector('[data-role="schedule-save-state"]')?.textContent ?? null
    if (!raw) return { raw: null, badge }
    const s = JSON.parse(raw)
    return {
      raw: true,
      badge,
      days: s.days?.length ?? 0,
      day1Tides: s.days?.[0]?.tides?.length ?? 0,
      seconds: s.days?.[0]?.tides?.[1]?.seconds ?? null,
    }
  }, key)

const openWaveTabAgain = async () => {
  const ok = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.spawn-tabs-sub button')].find((b) => (b.textContent ?? '').includes('波次'))
    if (!btn) return false
    btn.click()
    return true
  })
  await sleep(500)
  return ok
}

/**
 * 命令条 / 暂停的收尾：只在真的还开着时才按 ESC。
 *
 * 以前无条件按 ESC —— 如果 Enter 已经关掉命令条，这一下会把暂停弹窗打开，
 * 后面的断言就全在"世界冻结"状态下跑（T10.0.07 抓过一次）。
 */
const closeCommandBar = async () => {
  if (await page.$('.g-cmd-input')) {
    await page.keyboard.press('Escape')
    await sleep(250)
  }
  if (await page.$('.g-pause')) {
    await clickText('继续游戏')
    await sleep(350)
  }
}

/**
 * 进调试模式会把世界暂停（`paused = true`，但**不弹**暂停窗）。
 * 这里主动走一次「ESC → 继续游戏」把世界放开；不放开的话，
 * 后面给 state 设时间也不会推进（T10.0.07 的退潮用例踩过）。
 */
const resumeWorld = async () => {
  if (await page.$('.g-pause')) {
    await clickText('继续游戏')
    await sleep(350)
    return
  }
  // 调试模式是 paused=true 但没弹窗：点 HUD 上的「继续」最直接
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('.g-hud-btn')].find((b) =>
      (b.textContent ?? '').replace(/\s+/g, '').includes('继续'),
    )
    if (!btn) return false
    btn.click()
    return true
  })
  await sleep(400)
  // 兜底：某些布局下 HUD 按钮找不到，就走 ESC → 继续游戏
  if (!clicked || (await page.$('.g-pause'))) {
    if (!(await page.$('.g-pause'))) {
      await page.keyboard.press('Escape')
      await sleep(350)
    }
    if (await page.$('.g-pause')) {
      await clickText('继续游戏')
      await sleep(350)
    }
  }
}

/** /1 进调试模式（幂等：已经在调试模式就直接返回）；并把世界从调试暂停里放开 */
const enterDebugMode = async () => {
  if (await page.$('.spawn-panel')) {
    await resumeWorld()
    return true
  }
  if (await page.$('.g-cmd-input')) await closeCommandBar()
  if (!(await page.$('.g-cmd-input'))) {
    await page.keyboard.press('/')
    await sleep(300)
  }
  const cmd = await page.$('.g-cmd-input')
  if (!cmd) return false
  await cmd.click()
  await sleep(100)
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await sleep(700)
  await closeCommandBar()
  const opened = !!(await page.$('.spawn-panel'))
  if (opened) await resumeWorld()
  return opened
}

const selectedTideIndex = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-chips="tide"] .spawn-tide-seg')].findIndex((c) =>
      c.classList.contains('is-on'),
    ),
  )

const readSelectedTideSeconds = async () => {
  const idx = await selectedTideIndex()
  if (idx < 0) return { idx, seconds: null }
  await clickChip('tide', idx)
  const seconds = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll('.spawn-editor-pane .spawn-editor-fields input')]
    return inputs[1]?.value ?? null
  })
  return { idx, seconds }
}

/** 在存档里找一批勾了 ≥2 个组的批次，并一路点过去 */
const gotoFirstMultiGroupBatch = async () => {
  const target = await page.evaluate((key) => {
    let raw = null
    try {
      raw = localStorage.getItem(key)
    } catch {
      raw = null
    }
    if (!raw) return null
    const s = JSON.parse(raw)
    for (let di = 0; di < (s.days?.length ?? 0); di++) {
      for (let ti = 0; ti < (s.days[di].tides?.length ?? 0); ti++) {
        for (let wi = 0; wi < (s.days[di].tides[ti].waves?.length ?? 0); wi++) {
          const batches = s.days[di].tides[ti].waves[wi].batches ?? []
          for (let bi = 0; bi < batches.length; bi++) {
            if ((batches[bi].groups?.length ?? 0) >= 2) {
              return { di, ti, wi, bi, groups: batches[bi].groups }
            }
          }
        }
      }
    }
    return null
  }, SCHED_KEY)
  if (!target) return { target: null, checked: 0 }
  await clickChip('day', target.di)
  await clickChip('tide', target.ti)
  await clickChip('wave', target.wi)
  await clickChip('batch', target.bi)
  const checked = await page.evaluate(
    () => [...document.querySelectorAll('[data-role="batch-group"]')].filter((x) => x.checked).length,
  )
  return { target, checked }
}

// 1) 回第 1 天，把「涨潮」时长改成 35
await clickChip('day', 0)
await clickChip('tide', 1)
const tideInputs = await page.$$('.spawn-editor-pane .spawn-editor-fields input')
if (tideInputs[1]) {
  await tideInputs[1].click()
  await page.keyboard.type('35')
  await page.keyboard.press('Enter')
  await sleep(600)
}
const storedAfterTide = await readScheduleStore(SCHED_KEY)
check(
  '改潮时长立刻落盘（回读一致：2 天 / 涨潮 35s / 显示已保存）',
  storedAfterTide.raw === true &&
    storedAfterTide.days === 2 &&
    storedAfterTide.seconds === 35 &&
    storedAfterTide.badge === '已保存',
  JSON.stringify(storedAfterTide),
)

// 2) 点「完成」重开本局 → 再进图编，排程仍是新的
const finishGate = await page.evaluate(() => ({
  disabled: [...document.querySelectorAll('button')].find((b) => (b.textContent ?? '').replace(/\s+/g, '') === '完成')?.disabled ?? null,
  errors: document.querySelector('.g-editor-errors')?.textContent ?? null,
  ok: document.querySelector('.g-editor-ok')?.textContent ?? null,
}))
const finishClicked = await clickText('完成')
await sleep(1200)
await ensureDeployed()
const editorClosed = await page.evaluate(() => document.querySelectorAll('.spawn-panel').length === 0)
await enterDebugMode()
await openWaveTabAgain()
const afterFinishDays = (await chipsOf('day')).length
const afterFinishTide = await readSelectedTideSeconds()
const afterFinishMulti = await gotoFirstMultiGroupBatch()
check(
  '「完成」重开本局仍用新排程（2 天 / 选中涨潮 35s / 批次还勾两个组）',
  finishClicked &&
    editorClosed &&
    afterFinishDays === 2 &&
    afterFinishTide.seconds === '35' &&
    afterFinishMulti.checked >= 2,
  JSON.stringify({ finishGate, finishClicked, editorClosed, afterFinishDays, afterFinishTide, afterFinishMulti }),
)

// 3) 刷新页面 → 重进图编，值仍然在
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(1200)
await enterGame()
await enterDebugMode()
await openWaveTabAgain()
const reloadDays = (await chipsOf('day')).length
const reloadTide = await readSelectedTideSeconds()
const reloadMulti = await gotoFirstMultiGroupBatch()
check(
  '刷新页面后排程持久化（2 天 / 涨潮 35s / 批次两个组都还在）',
  reloadDays === 2 && reloadTide.seconds === '35' && reloadMulti.checked >= 2,
  JSON.stringify({ reloadDays, reloadTide, reloadMulti }),
)

await openSpawnAttrsTab()
await sleep(250)
const attrs = await page.evaluate(() => ({
  guide: !!document.querySelector('.spawn-panel [data-role="attribute-location"]'),
  duplicates: document.querySelectorAll('.spawn-panel .bal-table').length,
  globalTab: [...document.querySelectorAll('.spawn-tabs-sub button')].some(b => b.textContent.includes('全局')),
}))
check('调试参数仍可用，敌种编辑只留在属性控制器', attrs.guide && attrs.duplicates === 0 && attrs.globalTab, JSON.stringify(attrs))

// ---- T11β-c 004：属性 → 本关 → 本关最高等级 ----
const levelTabClicked = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.spawn-tabs-sub button')].find((b) =>
    (b.textContent ?? '').includes('本关'),
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(250)
const levelMaxUi = await page.evaluate(() => {
  const input = [...document.querySelectorAll('.bal-globals input')].find((i) =>
    (i.getAttribute('placeholder') ?? '').includes('继承'),
  )
  return {
    label: document.querySelector('.bal-globals .spawn-lbl')?.textContent ?? '',
    inherit: input?.getAttribute('placeholder') ?? '',
    shown: document.querySelector('.bal-globals .bal-note')?.textContent ?? '',
    input: Boolean(input),
  }
})
check(
  'T11β-c：「属性 / 本关」有本关最高等级，默认 4（继承）',
  levelTabClicked &&
    levelMaxUi.input &&
    levelMaxUi.label.includes('本关最高等级') &&
    levelMaxUi.inherit === '4（继承）' &&
    levelMaxUi.shown.includes('4（继承）'),
  JSON.stringify(levelMaxUi),
)

const levelMaxInput = await page.$('.bal-globals input')
if (levelMaxInput) {
  await levelMaxInput.click()
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await sleep(500)
  const stored = await page.evaluate(() => localStorage.getItem('cunxu.tunables.v1') ?? '')
  check('T11β-c：本关最高等级写进 cunxu.tunables.v1 关卡行', /"maxLevel"\s*:\s*2/.test(stored), stored.slice(0, 220))

  // 清回继承，别让后续用例被本关上限卡住（当前局已建，下一局才生效）
  const clearInput = await page.$('.bal-globals input')
  if (clearInput) {
    // NumField 聚焦即全选；直接清空再回车 = onClear → 退回继承
    await page.evaluate(() => {
      const el = document.querySelector('.bal-globals input')
      if (!(el instanceof HTMLInputElement)) return
      el.focus()
      el.select()
    })
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Enter')
    await sleep(400)
  }
  const cleared = await page.evaluate(() => localStorage.getItem('cunxu.tunables.v1') ?? '')
  check('T11β-c：清空本关最高等级 → 回到继承，不残留 maxLevel', !cleared.includes('maxLevel'), cleared.slice(0, 220))
}

const openEnemyAttributes = async () => {
  await page.evaluate(() => document.querySelector('.tune-nav [data-page-id="attributes"]')?.click())
  await page.evaluate(() => document.querySelector('[data-attribute-group="enemy"]')?.click())
  await page.evaluate(() => document.querySelector('.tune-card[data-enemy-id="mote"]')?.click())
  await page.waitForSelector('[data-role="attribute-page"] [data-field-key="hp"] input')
}
const enemyHpInput = '[data-role="attribute-page"] [data-field-key="hp"] input'
await openEnemyAttributes()
await page.locator(enemyHpInput).fill('999')
await page.focus(enemyHpInput)
await page.keyboard.press('Enter')
const hpOverride = () => page.evaluate(() => JSON.parse(localStorage.getItem('cunxu.tunables.v1') ?? '{}').enemies?.mote?.hp)
check('敌人生命改为 999，浏览器存储回读一致', await hpOverride() === 999)
await page.screenshot({ path: resolve(out, 't5-04-attrs.png') })

// ---- 刷新重进：覆盖层还在、新刷的怪血量确实是 999 ----
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(1200)
await enterGame()
await page.keyboard.press('/')
await sleep(250)
await page.keyboard.type('1')
await page.keyboard.press('Enter')
await sleep(600)
await openEnemyAttributes()
const reloadedHp = await page.$eval(enemyHpInput, el => el.value)
check('重进后属性覆盖仍生效（999）', reloadedHp === '999', reloadedHp)

// 用调试命令刷一只，验证出生血量 = 999（调试模式里直接刷，不用退出去）
const pathCell = await findCell('path')
if (pathCell) {
  await page.mouse.move(pathCell.sx, pathCell.sy)
  await sleep(200)
  await page.keyboard.press('/')
  await sleep(300)
  // 命令条可能还开着（/1 之后没有关），此时焦点不在输入框里；
  // 点一下输入框再打字，确保命令真的进了命令缓冲区。
  const cmdInput = await page.$('.g-cmd-input')
  if (cmdInput) {
    await cmdInput.click()
    await sleep(150)
  }
  // 命令条偶发没接住键盘（焦点在别处）会让这一条假红。最多重试三次。
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0 || !(await page.$('.g-cmd-input'))) {
      await page.keyboard.press('/')
      await sleep(250)
      const again = await page.$('.g-cmd-input')
      if (again) { await again.click(); await sleep(120) }
    }
    await page.keyboard.type('spawn mote')
    await page.keyboard.press('Enter')
    const got = await page
      .waitForFunction(() => (window.__CX__?.state?.enemies?.length ?? 0) > 0, { timeout: 2500 })
      .then(() => true)
      .catch(() => false)
    if (got) break
    await closeCommandBar()
    await sleep(200)
  }
  await sleep(200)
  const info = await gameInfo()
  // 出生血量 = 覆盖值 × 井浓度加成（净化会让井变浓，所以允许略高于 999）
  check(
    '新刷的熵体血量 ≈ 999（× 井浓度加成）',
    info && info.enemies > 0 && info.maxHp >= 999 && info.maxHp <= 1050,
    JSON.stringify(info),
  )
  await page.keyboard.press('Escape') // 关命令条（A2：命令条优先级最高）
  await sleep(250)
} else {
  check('新刷的熵体血量 = 999', false, '找不到可走格')
}

await page.evaluate(() => document.querySelector('[data-role="attribute-page"] [data-field-key="hp"] .tune-reset')?.click())
await page.waitForFunction(() => document.querySelector('[data-role="attribute-page"] [data-field-key="hp"] input')?.value === '64')
check('恢复单项默认（生命回到 64）', await hpOverride() === undefined)

// ---- 调试模式 ESC：第三个按钮 + 挡住调试中心 ----
await page.evaluate(() => document.activeElement?.blur?.())
await page.keyboard.press('Escape')
await sleep(300)
const debugPause = await page.evaluate(() => [...document.querySelectorAll('.g-pause-btn')].map((b) => b.textContent))
check('调试模式暂停弹窗第三个按钮 = 退出调试模式', debugPause.join('|').includes('退出调试模式'), debugPause.join('|'))

const through = await page.evaluate(() => {
  const panel = document.querySelector('.spawn-panel')
  if (!panel) return { panel: false }
  const r = panel.getBoundingClientRect()
  const el = document.elementFromPoint(r.left + r.width / 2, r.top + 20)
  return { panel: true, topmost: el?.className ?? null, blocked: !!el?.closest('.g-pause') }
})
check('暂停弹窗挡住调试中心（点不穿）', through.blocked, JSON.stringify(through))

await clickText('退出调试模式')
await sleep(500)
const backToGame = await page.evaluate(() => ({
  panel: document.querySelectorAll('.spawn-panel').length,
  pause: document.querySelectorAll('.g-pause').length,
  canvas: document.querySelectorAll('.game-canvas').length,
}))
check(
  '退出调试模式回到对局',
  backToGame.panel === 0 && backToGame.pause === 0 && backToGame.canvas === 1,
  JSON.stringify(backToGame),
)
await page.screenshot({ path: resolve(out, 't5-05-back.png') })

// ---- T10.0.10：装配页按 Q 升级要有等级色的颜色爆闪 ----
await ensureDeployed()
// 图编可能保留已删的初始塔；这个用例需要一座还未升级的塔。
for (const close of await page.$$('.g-popup-close')) await close.click()
if (!(await page.evaluate(() => window.__CX__.state.towers.some(t => t.level === 1)))) {
  await page.evaluate(() => { window.__CX__.state.energy = 9999 })
  const pad = await findCell('build')
  if (!pad) throw new Error('装配升级用例找不到可建格')
  await page.keyboard.press('1')
  await page.mouse.click(pad.sx, pad.sy)
  await page.mouse.click(pad.sx, pad.sy, { button: 'right' })
  for (const close of await page.$$('.g-popup-close')) await close.click()
}
const towerSpot = await page.evaluate(() => {
  const { state, camera } = window.__CX__ ?? {}
  if (!state || !camera) return null
  const t = state.towers.find(t => t.level === 1)
  if (!t) return null
  // 测试里给足序流，保证升级一定成功；
  // T10.0.11：塔等级受序锚等级卡（T9.9.0），锚还是 Lv1 时 Lv1 塔升不了 Lv2，这里一并抬锚。
  state.energy = 9999
  state.anchorLevel = Math.max(state.anchorLevel, 4)
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  const sx = rect.left + camera.x + (t.cx + 0.5) * state.cell * camera.scale
  const sy = rect.top + camera.y + (t.cy + 0.5) * state.cell * camera.scale
  const top = document.elementFromPoint(sx, sy)
  return { sx, sy, level: t.level, onCanvas: !!top?.classList.contains('game-canvas') }
})
let levelUpFx = null
if (towerSpot?.onCanvas) {
  await page.mouse.click(towerSpot.sx, towerSpot.sy)
  await sleep(350)
  await page.keyboard.press('e')
  await page.waitForSelector('.lo4-panel', { timeout: 3000 }).catch(() => {})
  await sleep(400)
  const beforeLevel = await page.$eval('.lo4-status', (el) => el.textContent ?? '').catch(() => '')
  await page.keyboard.press('q')
  const fxSeen = await page
    .waitForSelector('[data-fx="levelup"]', { timeout: 1500 })
    .then(() => true)
    .catch(() => false)
  await sleep(80)
  levelUpFx = await page.evaluate(() => {
    const fx = document.querySelector('[data-fx="levelup"]')
    if (!fx) return null
    const ring = fx.querySelector('.lo4-levelup-ring')
    const cs = ring ? getComputedStyle(ring) : null
    return {
      level: fx.getAttribute('data-level'),
      sparks: fx.querySelectorAll('.lo4-levelup-spark').length,
      ringColor: cs?.borderTopColor ?? null,
      ringWidth: cs?.borderTopWidth ?? null,
      tint: !!fx.querySelector('.lo4-levelup-tint'),
      status: document.querySelector('.lo4-status')?.textContent ?? '',
    }
  })
  await page.screenshot({ path: resolve(out, 't10-10-levelup.png') })
  await page.keyboard.press('Escape')
  await sleep(400)
  levelUpFx = { ...levelUpFx, fxSeen, beforeLevel }
}
check(
  '装配页按 Q 升级：出现等级色方框扩散 + ≥8 个方形粒子',
  !!levelUpFx &&
    levelUpFx.fxSeen &&
    levelUpFx.level === '2' &&
    levelUpFx.sparks >= 8 &&
    levelUpFx.ringColor !== 'rgba(0, 0, 0, 0)' &&
    levelUpFx.ringWidth === '2px' &&
    levelUpFx.tint === true &&
    levelUpFx.status.includes('Lv2'),
  JSON.stringify({ towerSpot, levelUpFx, state: await gameInfo() }),
)

// ======================================================================
// T10.0.07：引导条按图做、潮行时间轴、HUD 四色、退潮语义
// ======================================================================

// ---- 1) HUD 潮汐带：四色、到哪亮到哪（过去 + 当前原色，未到压暗） ----
// 把当天时钟推过 60%，保证既有"过去段"也有"当前段"和"未来段"。
await page.evaluate(() => {
  const s = window.__CX__?.state
  if (s?.tide) s.time = Math.max(1, Math.min(s.tide.total - 0.5, s.tide.total * 0.62))
})
await sleep(600)
const hudTide = await page.evaluate(() => {
  const segs = [...document.querySelectorAll('.g-hud-seg')]
  return segs.map((el) => {
    const cs = getComputedStyle(el)
    return {
      color: cs.backgroundColor,
      opacity: Number(cs.opacity),
      shadow: cs.boxShadow,
      outline: cs.outlineStyle,
      done: el.classList.contains('g-is-done'),
      active: el.classList.contains('g-is-active'),
      future: !el.classList.contains('g-is-done') && !el.classList.contains('g-is-active'),
    }
  })
})
const hudColors = new Set(hudTide.map((s) => s.color))
const hudDone = hudTide.filter((s) => s.done)
const hudActive = hudTide.find((s) => s.active)
const hudFuture = hudTide.filter((s) => s.future)
check(
  'HUD 潮汐带：≥4 种段色，过去/当前原色 1.0、未到压暗 0.32、无边框发光',
  hudTide.length >= 4 &&
    hudColors.size >= 4 &&
    hudDone.length > 0 &&
    !!hudActive &&
    hudFuture.length > 0 &&
    hudDone.every((s) => s.opacity === 1) &&
    hudActive.opacity === 1 &&
    hudFuture.every((s) => Math.abs(s.opacity - 0.32) < 0.01) &&
    hudTide.every((s) => s.shadow === 'none' && s.outline === 'none'),
  JSON.stringify({ n: hudTide.length, colors: [...hudColors], done: hudDone.length, future: hudFuture.length, active: hudActive }),
)

// ---- 2) 天/波/批是页签条：满宽等分、选中底边亮线、不是圆角 ----
await enterDebugMode()
await openWaveTabAgain()
await clickChip('day', 0)
await clickChip('tide', 2)
await clickChip('wave', 0)
await clickChip('batch', 0)
await sleep(300)

// ---- 2a) T10.0.10：潮汐子页签 / 强度梯度已删 ----
const removedUi = await page.evaluate(() => {
  const panel = document.querySelector('.spawn-panel')
  const text = panel?.textContent ?? ''
  return {
    subs: [...document.querySelectorAll('.spawn-tabs-sub button')].map((b) => (b.textContent ?? '').trim()),
    tideTab: [...document.querySelectorAll('.spawn-tabs-sub button')].some((b) => (b.textContent ?? '').includes('潮汐')),
    gradient: text.includes('强度梯度') || text.includes('线性梯度'),
    gradNodes: document.querySelectorAll('.spawn-gradient, .spawn-grad-row, .spawn-grad-name').length,
  }
})
check(
  '子页签只剩「刷怪点 / 波次」，强度梯度整块已删',
  !removedUi.tideTab &&
    removedUi.subs.join('|') === '刷怪点|波次' &&
    !removedUi.gradient &&
    removedUi.gradNodes === 0,
  JSON.stringify(removedUi),
)

// ---- 2b) T10.0.10b：潮行是引导条，不是时间进度轴 ----
// 只亮被点中的那一段（不透明 + 底部 2px 亮线），其它段 0.55、无底线；
// 不再按「已过去 / 未到」分亮暗（那是对局 HUD 的语义）。
const tideRail = await page.evaluate(() => {
  const segs = [...document.querySelectorAll('[data-role="tide-seg"]')]
  return {
    selected: segs.findIndex((el) => el.classList.contains('is-on')),
    labels: segs.map((el) => el.querySelector('.spawn-tide-name')?.textContent ?? ''),
    segs: segs.map((el, i) => {
      const cs = getComputedStyle(el)
      return {
        i,
        opacity: Number(cs.opacity),
        shadow: cs.boxShadow,
        outline: cs.outlineStyle,
        done: el.classList.contains('is-done'),
        future: el.classList.contains('is-future'),
      }
    }),
  }
})
const railSelected = tideRail.selected >= 0 ? tideRail.segs[tideRail.selected] : null
const railOthers = tideRail.segs.filter((s) => s.i !== tideRail.selected)
check(
  '潮行引导条：点「满潮」只亮满潮（opacity 1 + 底部 2px 亮线），其余 0.55 且无底线',
  tideRail.selected >= 0 &&
    tideRail.labels[tideRail.selected] === '满潮' &&
    !!railSelected &&
    railSelected.opacity === 1 &&
    railSelected.shadow !== 'none' &&
    /-2px/.test(railSelected.shadow) &&
    railOthers.length > 0 &&
    railOthers.every((s) => Math.abs(s.opacity - 0.55) < 0.01) &&
    railOthers.every((s) => s.shadow === 'none') &&
    tideRail.segs.every((s) => s.outline === 'none') &&
    tideRail.segs.every((s) => !s.done && !s.future),
  JSON.stringify(tideRail),
)

// ---- 2c) T10.0.10：波名默认「波次 N」，手动改名后才显示新名 ----
const defaultWaveNames = (await chipsOf('wave')).map((c) => c.label)
check(
  '波名默认是「波次 N」，不再拿潮名当波名',
  defaultWaveNames.length > 0 && defaultWaveNames.every((n) => /^波次 \d+$/.test(n)),
  JSON.stringify(defaultWaveNames),
)
const waveNameInput = await page.$('[data-role="wave-name"]')
if (waveNameInput) {
  await waveNameInput.click()
  await waveNameInput.evaluate((el) => el.select())
  await page.keyboard.type('手动波名')
  await page.keyboard.press('Tab')
  await sleep(350)
}
const renamedWaveNames = (await chipsOf('wave')).map((c) => c.label)
check(
  '手动改名后显示新名',
  !!waveNameInput && renamedWaveNames.includes('手动波名'),
  JSON.stringify(renamedWaveNames),
)
// 还原成空名，后面的用例仍按「波次 N」走
const clearNameInput = await page.$('[data-role="wave-name"]')
if (clearNameInput) {
  await clearNameInput.click()
  await clearNameInput.evaluate((el) => el.select())
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Tab')
  await sleep(300)
}

// ---- 2d) T10.0.10：潮前 / 退潮没波不再报警；中间潮没波仍然报 ----
// 排程校验的提示渲染在 `.spawn-issue`（`.spawn-warn` 是面板里别的局部警告）
const warnNoWave = await page.evaluate(() =>
  [...document.querySelectorAll('.spawn-issue')].map((el) => el.textContent ?? ''),
)
check(
  '潮前 / 退潮没有波不再报警',
  !warnNoWave.some((t) => t.includes('「潮前」没有波') || t.includes('「退潮」没有波')),
  JSON.stringify(warnNoWave.filter((t) => t.includes('没有波'))),
)
await clickAdd('tide')
const warnMiddle = await page.evaluate(() =>
  [...document.querySelectorAll('.spawn-issue')].map((el) => el.textContent ?? ''),
)
check(
  '人为造一个中间潮没波仍然报警',
  warnMiddle.some((t) => t.includes('没有波')),
  JSON.stringify(warnMiddle.filter((t) => t.includes('没有波'))),
)
// 删掉刚加的空潮，恢复原来的潮数
const removedExtraTide = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.spawn-pane-head button')].find(
    (b) => (b.textContent ?? '').trim() === '删',
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(400)
check('删掉测试用的空潮', removedExtraTide, String(removedExtraTide))

// 2d 加/删空潮后选中项可能落到「退潮」（没波）。先把落点收回有波的一潮，
// 下面这条只验页签条的样式与等分，不该被“当前潮没波”连带弄红。
await clickChip('day', 0)
await clickChip('tide', 1)
await clickChip('wave', 0)
await clickChip('batch', 0)

const tabStrip = await page.evaluate(() => {
  const out = {}
  for (const kind of ['day', 'wave', 'batch']) {
    const row = document.querySelector(`[data-chips="${kind}"]`)
    const items = row ? [...row.querySelectorAll('.spawn-wchip')] : []
    const on = items.find((el) => el.classList.contains('is-on'))
    const add = row?.querySelector('.spawn-wchip-add')
    const cs = on ? getComputedStyle(on) : null
    const widths = items.map((el) => el.getBoundingClientRect().width)
    const addW = add ? add.getBoundingClientRect().width : 0
    out[kind] = {
      n: items.length,
      selected: !!on,
      bottomWidth: cs?.borderBottomWidth ?? null,
      bottomColor: cs?.borderBottomColor ?? null,
      radius: cs?.borderTopLeftRadius ?? null,
      spread: widths.length > 1 ? Math.max(...widths) / Math.min(...widths) : 1,
      addW,
      itemW: widths[0] ?? 0,
    }
  }
  return out
})
check(
  '天/波/批页签条：满宽等分、选中项底边亮线（非圆角）、末尾窄＋',
  Object.values(tabStrip).every(
    (r) =>
      r.n >= 1 &&
      r.selected &&
      r.bottomWidth === '2px' &&
      r.bottomColor !== 'rgba(0, 0, 0, 0)' &&
      r.radius === '0px' &&
      r.spread <= 1.08 &&
      r.addW <= 40 &&
      r.itemW > r.addW,
  ),
  JSON.stringify(tabStrip),
)

// ---- 3) 潮行是时间轴：段数=潮数、宽度按秒数比例、四色互不相同 ----
const timeline = await page.evaluate(() => {
  const segs = [...document.querySelectorAll('[data-role="tide-seg"]')]
  const totalEl = document.querySelector('[data-role="tide-total"]')
  const total = Number.parseFloat(totalEl?.textContent ?? '0')
  const widths = segs.map((el) => el.getBoundingClientRect().width)
  const sum = widths.reduce((n, w) => n + w, 0)
  return {
    n: segs.length,
    total,
    sum,
    text: totalEl?.textContent ?? '',
    items: segs.map((el, i) => ({
      sec: Number(el.dataset.seconds),
      start: Number(el.dataset.start),
      w: widths[i],
      color: getComputedStyle(el).backgroundColor,
    })),
  }
})
const tideCountInRow = (await chipsOf('tide')).length
const ratioOk =
  timeline.total > 0 &&
  timeline.items.length > 0 &&
  timeline.items.every(
    (it) => Math.abs(it.w / timeline.sum - it.sec / timeline.total) < 0.05,
  )
const timelineColors = new Set(timeline.items.map((it) => it.color))
check(
  '潮行时间轴：段数=潮数、宽度≈秒数比例（<5%）、四色互不相同',
  timeline.n === tideCountInRow &&
    timeline.n >= 4 &&
    ratioOk &&
    timelineColors.size >= 4 &&
    Math.abs(timeline.items.reduce((n, it) => n + it.sec, 0) - timeline.total) < 0.2 &&
    /\d/.test(timeline.text) &&
    timeline.text.includes('s'),
  JSON.stringify({ ...timeline, tideCountInRow, colors: [...timelineColors] }),
)

// ---- 4) 拖潮段右边界：本潮变长、后潮起点顺延、总时长跟着变 ----
const dragBefore = await page.evaluate(() => {
  const segs = [...document.querySelectorAll('[data-role="tide-seg"]')]
  const s0 = segs[0]
  const s1 = segs[1]
  const h = s0?.querySelector('.spawn-tide-handle')?.getBoundingClientRect()
  return {
    sec0: Number(s0?.dataset.seconds),
    start0: Number(s0?.dataset.start),
    start1: Number(s1?.dataset.start),
    total: Number.parseFloat(document.querySelector('[data-role="tide-total"]')?.textContent ?? '0'),
    hx: h ? h.left + h.width / 2 : 0,
    hy: h ? h.top + h.height / 2 : 0,
  }
})
await page.mouse.move(dragBefore.hx, dragBefore.hy)
await page.mouse.down()
await page.mouse.move(dragBefore.hx + 40, dragBefore.hy, { steps: 6 })
await page.mouse.up()
await sleep(700)
const dragAfter = await page.evaluate(() => {
  const segs = [...document.querySelectorAll('[data-role="tide-seg"]')]
  const s0 = segs[0]
  const s1 = segs[1]
  return {
    sec0: Number(s0?.dataset.seconds),
    start0: Number(s0?.dataset.start),
    start1: Number(s1?.dataset.start),
    total: Number.parseFloat(document.querySelector('[data-role="tide-total"]')?.textContent ?? '0'),
  }
})
const dragDelta = dragAfter.sec0 - dragBefore.sec0
check(
  '拖潮段右边界：该潮秒数变化、后面潮起点顺延、总时长跟着变',
  dragDelta > 0.5 &&
    Math.abs(dragAfter.start0 - dragBefore.start0) < 0.01 &&
    Math.abs(dragAfter.start1 - (dragBefore.start1 + dragDelta)) < 0.2 &&
    Math.abs(dragAfter.total - (dragBefore.total + dragDelta)) < 0.2,
  JSON.stringify({ dragBefore, dragAfter, dragDelta }),
)

// ---- 5) 退潮 = 不再有新怪：场上熵体继续前进，到锚照扣 ----
// 把当天最后一个潮改成「退潮」，并在它下面排一波怪 —— 重开本局后，
// 如果引擎还在退潮时刷怪 / 让怪倒流，下面两条断言会直接抓到。
const lastTideIndex = (await chipsOf('tide')).length - 1
await clickChip('tide', lastTideIndex)
const lastTideName = await page.$eval('[data-role="tide-name"]', (el) => el.value).catch(() => '')
if (!lastTideName.includes('退潮')) {
  const nameInput = await page.$('[data-role="tide-name"]')
  if (nameInput) {
    await nameInput.click()
    await nameInput.evaluate((el) => el.select())
    await page.keyboard.type('退潮')
    await page.keyboard.press('Tab')
    await sleep(400)
  }
}
await clickAdd('wave')
await sleep(600)
const restartClicked = await clickText('完成')
await sleep(1500)
await ensureDeployed()

// 注意：调试模式里 `closePause` 会保持暂停（编辑时本来就不推进），
// 所以退潮用例必须回到正常对局里跑 —— 「完成」已经重开本局并关掉调试中心。

// 在最远离序锚的路面格上刷 6 只（clot 血厚，不会被残余塔立刻清光）
const farCell = await page.evaluate(() => {
  const { state, camera } = window.__CX__
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  const acx = state.anchorCell % state.cols
  const acy = Math.floor(state.anchorCell / state.cols)
  let best = null
  let bestD = -1
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      const i = y * state.cols + x
      if (state.tiles[i] !== 2) continue
      const d = Math.abs(x - acx) + Math.abs(y - acy)
      if (d <= bestD) continue
      const sx = rect.left + camera.x + (x + 0.5) * state.cell * camera.scale
      const sy = rect.top + camera.y + (y + 0.5) * state.cell * camera.scale
      const top = document.elementFromPoint(sx, sy)
      if (!top || !top.classList.contains('game-canvas')) continue
      bestD = d
      best = { sx, sy, x, y, d }
    }
  }
  return best
})
let retreatSpawned = false
if (farCell) {
  await page.mouse.move(farCell.sx, farCell.sy)
  await sleep(200)
  await page.keyboard.press('/')
  await sleep(300)
  const cmdInput = await page.$('.g-cmd-input')
  if (cmdInput) {
    await cmdInput.click()
    await sleep(100)
  }
  await page.keyboard.type('spawn clot 6')
  await page.keyboard.press('Enter')
  retreatSpawned = await page
    .waitForFunction(() => (window.__CX__?.state?.enemies?.length ?? 0) >= 6, { timeout: 3000 })
    .then(() => true)
    .catch(() => false)
  // Enter 通常已经关掉命令条；无条件 ESC 会把暂停弹窗打开、世界冻结
  await closeCommandBar()
  await sleep(200)
}
if (await page.$('.g-pause')) {
  await clickText('继续游戏')
  await sleep(300)
}

const ebbInfo = await page.evaluate(() => {
  const s = window.__CX__?.state
  if (!s) return { ok: false, why: 'no state' }
  if (s.deployPending) return { ok: false, why: 'deployPending' }
  const phases = s.tide?.phases ?? []
  const i = phases.findIndex((p) => p.name.includes('退潮'))
  if (i < 0) return { ok: false, why: 'no ebb', names: phases.map((p) => p.name) }
  const from = i > 0 ? phases[i - 1].to : 0
  s.time = from + 0.05
  return { ok: true, from, total: s.tide.total, ebbEnd: phases[i].to, count: s.enemies.length }
})
await sleep(450)
const sampleEbb = () =>
  page.evaluate(() => {
    const s = window.__CX__.state
    return {
      retreating: s.retreating,
      count: s.enemies.length,
      hits: s.stats.anchorHits,
      spans: s.enemies.map((e) => ({
        id: e.id,
        idx: e.pathIndex,
        dist: Math.hypot(e.x - s.anchor.x, e.y - s.anchor.y),
      })),
    }
  })
const atEbb = await sampleEbb()
await sleep(1600)
const laterEbb = await sampleEbb()
const keptMoving = atEbb.spans.some((a) => {
  const b = laterEbb.spans.find((x) => x.id === a.id)
  return !!b && (b.idx > a.idx || b.dist < a.dist - 0.5)
})
check(
  '退潮：场上熵体继续前进（不倒流），新怪数量为 0',
  restartClicked &&
    retreatSpawned &&
    ebbInfo.ok &&
    atEbb.retreating &&
    atEbb.count >= 6 &&
    laterEbb.count <= atEbb.count &&
    keptMoving,
  JSON.stringify({ restartClicked, retreatSpawned, farCell, ebbInfo, atEbb: { ...atEbb, spans: atEbb.spans.length }, later: { ...laterEbb, spans: laterEbb.spans.length }, keptMoving }),
)

// ---- 序锚血量/上限快照（防止 3000 的默认值被改坏） ----
const hp = await gameInfo()
check('序锚默认上限 3000', hp && hp.maxIntegrity === 3000, JSON.stringify(hp))

// ======================================================================
// T10.0.10b：六条收口（造价入口 / 本关继承 / 实时演算 / 方向键调速）
// ======================================================================
await enterDebugMode()

// ---- 3) 升级页：塔 / 序锚升级造价在最上面，字段名带（序流） ----
const tuneChip = await page.$('.g-panel-chip-tune')
if (tuneChip) {
  await tuneChip.click()
  await sleep(400)
}
const openedUpgrades = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.tune-nav button')].find((b) =>
    (b.textContent ?? '').includes('升级'),
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(350)
const costUi = await page.evaluate(() => {
  const panel = document.querySelector('.tune-panel')
  const labels = [...(panel?.querySelectorAll('.tune-lbl') ?? [])].map((x) =>
    (x.textContent ?? '').replace(/\s+/g, ''),
  )
  const sources = [...(panel?.querySelectorAll('[data-role="cost-source"]') ?? [])].map((x) =>
    (x.textContent ?? '').trim(),
  )
  return {
    labels,
    sources,
    tower: labels.some((x) => x.includes('塔Lv1→Lv2造价（序流）')),
    anchor: labels.some((x) => x.includes('序锚Lv1→Lv2造价（序流）')),
  }
})
check(
  '「升级」页：塔 / 序锚升级造价在最上面且字段带（序流），每行标来源',
  openedUpgrades && costUi.tower && costUi.anchor && costUi.sources.length >= 4 &&
    costUi.sources.every((s) => s === '全局' || s === '本关覆盖'),
  JSON.stringify(costUi),
)

// 点来源芯片 → 展开「本关覆盖」栏；空 = 继承全局，不写盘
const sourceClicked = await page.evaluate(() => {
  const btn = document.querySelector('.tune-panel [data-role="cost-source"]')
  if (!btn) return false
  btn.click()
  return true
})
await sleep(300)
const costLevelUi = await page.evaluate(() => {
  const row = document.querySelector('.tune-panel [data-role="cost-level-row"]')
  const input = row?.querySelector('input')
  const store = (() => {
    try {
      return JSON.parse(localStorage.getItem('cunxu.tunables.v1') || '{}')
    } catch {
      return {}
    }
  })()
  return {
    row: !!row,
    value: input?.value ?? null,
    placeholder: input?.placeholder ?? null,
    saved: store?.levels?.['0-1']?.['upgrade.levelCost.1'] ?? null,
  }
})
check(
  '造价来源可点开本关覆盖：空值显示全局值（继承），不写本关覆盖',
  sourceClicked &&
    costLevelUi.row &&
    costLevelUi.value === '' &&
    /（继承）$/.test(costLevelUi.placeholder ?? '') &&
    costLevelUi.saved === null,
  JSON.stringify(costLevelUi),
)

// ---- 3b) T10.1.02：升级 / 造价分家 + 改名 ----
const tuneTabs = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.tune-panel [data-role="tune-nav-page"]')]
  return {
    ids: btns.map((b) => b.dataset.pageId ?? ''),
    labels: btns.map((b) => (b.textContent ?? '').trim()),
    title: document.querySelector('.tune-panel .spawn-title')?.textContent ?? '',
    body: document.body.innerText,
  }
})
check(
  '「升级」和「造价」是两个独立页签',
  tuneTabs.ids.includes('upgrades') &&
    tuneTabs.ids.includes('build') &&
    tuneTabs.ids.indexOf('upgrades') !== tuneTabs.ids.indexOf('build') &&
    tuneTabs.labels.includes('升级') &&
    tuneTabs.labels.includes('造价'),
  JSON.stringify({ ids: tuneTabs.ids, labels: tuneTabs.labels }),
)
check(
  '改名：窗口标题 = 游戏属性控制器，页面旧名 0 处',
  tuneTabs.title === '游戏属性控制器' && !tuneTabs.body.includes('全局' + '属性控制器'),
  JSON.stringify({ title: tuneTabs.title }),
)

const openBuildPage = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.tune-panel [data-role="tune-nav-page"]')].find(
    (b) => (b.dataset.pageId ?? '') === 'build',
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(350)
const buildPageUi = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-role="build-cost-row"]')]
  return {
    rows: rows.length,
    ids: rows.map((r) => r.dataset.towerId ?? ''),
    value: rows[0]?.querySelector('input')?.value ?? null,
    hint: (document.querySelector('.tune-panel')?.innerText ?? '').includes(
      '建造造价 = 从手里放下这座塔花多少序流。',
    ),
    towerStats: (document.querySelector('.tune-panel')?.innerText ?? '').includes('基础破甲'),
    anchor: !!document.querySelector('[data-role="anchor-build-cost-row"]'),
  }
})
check(
  '造价页按 towers.json 列出全部塔（≥1），弹射塔那行可改，并写明建造造价',
  openBuildPage &&
    buildPageUi.rows >= 1 &&
    buildPageUi.ids.includes('bolt') &&
    buildPageUi.value === '40' &&
    buildPageUi.hint &&
    buildPageUi.towerStats &&
    buildPageUi.anchor,
  JSON.stringify(buildPageUi),
)

const buildInput = await page.$('[data-role="build-cost-row"][data-tower-id="bolt"] input')
let buildChanged = false
if (buildInput) {
  await buildInput.click({ clickCount: 3 })
  await page.keyboard.type('77')
  await page.keyboard.press('Enter')
  await sleep(450)
  buildChanged = true
}
const buildStored = await page.evaluate(() => {
  let row = {}
  try {
    row = JSON.parse(localStorage.getItem('cunxu.tunables.v1') || '{}')?.upgrades ?? {}
  } catch {
    row = {}
  }
  return {
    saved: row['towerCost.bolt'] ?? null,
    state: document.querySelector('[data-role="build-cost-save"]')?.textContent ?? '',
  }
})
check(
  '建造造价改成 77 → 写进全局覆盖并回读「已保存」',
  buildChanged && buildStored.saved === 77 && buildStored.state.includes('已保存'),
  JSON.stringify(buildStored),
)

// ---- 4) T10.0.12：本关初始序流搬到「经济」页（空 = 继承全局，不写覆盖） ----
const openEconomyTab = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.tune-panel .tune-nav button')].find(
    (b) => (b.textContent ?? '').trim() === '经济',
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(350)
const inheritUi = await page.evaluate(() => {
  const row = document.querySelector('[data-role="level-start-energy-row"]')
  const input = row?.querySelector('input')
  const store = (() => {
    try {
      return JSON.parse(localStorage.getItem('cunxu.tunables.v1') || '{}')
    } catch {
      return {}
    }
  })()
  return {
    row: !!row,
    value: input?.value ?? null,
    placeholder: input?.placeholder ?? null,
    title: input?.title ?? null,
    saved: store?.levels?.['0-1']?.startEnergy ?? null,
  }
})
check(
  '本关序流搬到「经济」页：空 = 继承全局（170）、悬停写继承值、不写覆盖',
  openEconomyTab &&
    inheritUi.row &&
    inheritUi.value === '' &&
    inheritUi.placeholder === '170（继承）' &&
    (inheritUi.title ?? '').includes('当前继承全局：170') &&
    inheritUi.saved === null,
  JSON.stringify(inheritUi),
)

// ---- 5) 实时演算：开关默认关；开着时碰到序锚消散、不扣血、面板计数 ----
const rtDefault = await page.evaluate(() => {
  const t = document.querySelector('[data-role="realtime-toggle"]')
  return {
    exists: !!t,
    checked: t?.checked ?? null,
    count: document.querySelector('[data-role="realtime-count"]')?.textContent ?? '',
  }
})
check(
  '调试中心有「实时演算」开关，默认关，面板显示「已消失 N 只 / 场上 M 只」',
  rtDefault.exists &&
    rtDefault.checked === false &&
    /已消失\s*0\s*只\s*\/\s*场上\s*\d+\s*只/.test(rtDefault.count),
  JSON.stringify(rtDefault),
)

await page.click('[data-role="realtime-toggle"]')
await sleep(400)
// 确保场上至少有一只，然后让它下一步就“碰到序锚”
let rtEnemies = await page.evaluate(() => window.__CX__.state.enemies.length)
if (rtEnemies === 0) {
  const walk = await findCell('walk')
  if (walk) {
    await page.mouse.move(walk.sx, walk.sy)
    await sleep(150)
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input', { timeout: 3000 }).catch(() => null)
    await page.keyboard.type('spawn clot 2')
    await page.keyboard.press('Enter')
    await sleep(500)
    await closeCommandBar()
  }
  rtEnemies = await page.evaluate(() => window.__CX__.state.enemies.length)
}
const rtBefore = await page.evaluate(() => {
  const s = window.__CX__.state
  s.maxIntegrity = 1000
  s.integrity = 500
  const e = s.enemies[0]
  if (e) {
    e.hp = Math.max(e.hp, 9999)
    e.behavior = 'normal'
    e.attacking = null
    e.bumpT = 0
    const ax = s.anchorCell % s.cols, ay = Math.floor(s.anchorCell / s.cols)
    const goal = [[ax - 1, ay], [ax + 1, ay], [ax, ay - 1], [ax, ay + 1]]
      .filter(([x, y]) => x >= 0 && y >= 0 && x < s.cols && y < s.rows)
      .map(([x, y]) => y * s.cols + x)
      .find(i => [2, 4, 7, 8].includes(s.tiles[i]) || (s.tiles[i] === 1 && s.dirt[i] > 0.001))
    if (goal === undefined) throw new Error('演算验收找不到合法的序锚邻格')
    e.path = [goal]
    e.pathIndex = 1
    e.cell = goal
    e.x = (goal % s.cols + 0.5) * s.cell
    e.y = (Math.floor(goal / s.cols) + 0.5) * s.cell
  }
  return {
    realtime: s.realtime === true,
    integrity: s.integrity,
    vanished: s.stats.vanished,
    enemies: s.enemies.length,
    hasEnemy: !!e,
  }
})
await sleep(700)
const rtAfter = await page.evaluate(() => {
  const s = window.__CX__.state
  return {
    realtime: s.realtime === true,
    integrity: s.integrity,
    vanished: s.stats.vanished,
    count: document.querySelector('[data-role="realtime-count"]')?.textContent ?? '',
  }
})
check(
  '演算模式：漏怪不扣 integrity、vanish 计数增加、面板显示已消失 / 场上',
  rtBefore.hasEnemy &&
    rtBefore.realtime &&
    rtAfter.realtime &&
    rtAfter.integrity === rtBefore.integrity &&
    rtAfter.vanished > rtBefore.vanished &&
    /已消失\s*\d+\s*只\s*\/\s*场上\s*\d+\s*只/.test(rtAfter.count),
  JSON.stringify({ rtEnemies, rtBefore, rtAfter }),
)

// 演算里能一键停下：点「停止」时间不走，点「继续」接着走
const stopBtn = await page.$('[data-role="realtime-stop"]')
let stopInfo = { exists: !!stopBtn, frozen: false, resumed: false }
if (stopBtn) {
  const label = (await stopBtn.evaluate((el) => el.textContent ?? '')).trim()
  await stopBtn.click()
  await sleep(500)
  const t0 = await page.evaluate(() => window.__CX__.state.time)
  await sleep(600)
  const t1 = await page.evaluate(() => window.__CX__.state.time)
  const nowLabel = (await page.$eval('[data-role="realtime-stop"]', (el) => el.textContent ?? '')).trim()
  await page.click('[data-role="realtime-stop"]')
  await sleep(700)
  const t2 = await page.evaluate(() => window.__CX__.state.time)
  stopInfo = {
    exists: true,
    label,
    nowLabel,
    frozen: Math.abs(t1 - t0) < 0.05,
    resumed: t2 > t1 + 0.05,
  }
}
check(
  '演算里点「停止」世界冻住、再点「继续」接着走',
  stopInfo.exists && stopInfo.label === '停止' && stopInfo.nowLabel === '继续' && stopInfo.frozen && stopInfo.resumed,
  JSON.stringify(stopInfo),
)

await page.click('[data-role="realtime-toggle"]')
await sleep(300)
const rtOff = await page.evaluate(() => window.__CX__.state.realtime)
check('关掉实时演算恢复原规则（state.realtime = false）', rtOff === false, String(rtOff))

// ---- 6) ↑ / ↓ 调速：图编 1~10，顶栏文字立刻变；输入框聚焦时不抢 ----
const speedNow = () =>
  page.$eval('.g-hud-speed', (el) => Number((el.textContent ?? '').replace(/[^\d]/g, '')))
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
const sp0 = await speedNow()
await page.keyboard.press('ArrowUp')
await sleep(200)
const sp1 = await speedNow()
await page.keyboard.press('ArrowDown')
await sleep(200)
const sp2 = await speedNow()
for (let i = 0; i < 14; i++) {
  await page.keyboard.press('ArrowUp')
  await sleep(40)
}
const spMax = await speedNow()
// 输入框聚焦：方向键只改输入框，不改倍速
const spBeforeInput = await speedNow()
await page.evaluate(() => {
  // 用复选框当“聚焦中的输入框”：全局监听看到 INPUT 会直接 return 且它不响应方向键
  const input = document.querySelector('[data-role="realtime-toggle"]')
  if (input) {
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
  }
})
await sleep(200)
const spAfterInput = await speedNow()
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
check(
  '↑ 加速一档、↓ 减速一档；图编上限 10；顶栏 3× / 10× 立刻变；输入框聚焦时不抢',
  sp0 >= 1 && sp1 === sp0 + 1 && sp2 === sp0 && spMax === 10 && spAfterInput === spBeforeInput,
  JSON.stringify({ sp0, sp1, sp2, spMax, spBeforeInput, spAfterInput }),
)

// ======================================================================
// T10.0.12：窗口化（页签拖出 / 点谁谁置顶 / 「-」窄条 / 「本关」搬家）
// ======================================================================

// ---- 1) 顶层页签只剩三个，没有「本关」 ----
const topTabs = await page.evaluate(() => {
  const btns = [...document.querySelectorAll('.spawn-tabs-top button')]
  const labels = btns.map((b) => (b.textContent ?? '').replace(/\s+/g, ''))
  return {
    count: btns.length,
    labels,
    hasLevel: labels.includes('本关'),
  }
})
check(
  '调试中心顶层页签 3 个（刷怪控制 / 属性 / 岔口），没有「本关」',
  topTabs.count === 3 && !topTabs.hasLevel && topTabs.labels.join('|') === '刷怪控制|属性|岔口',
  JSON.stringify(topTabs),
)

// ---- 2) 拖出「属性」页签 → 独立窗口 + 原窗口占位 ----
// z-index 按窗口身份读，不能拿 DOM 顺序当作层级顺序。
const readFloatStack = () => page.evaluate(() => {
  const z = (sel) => {
    const el = document.querySelector(sel)
    return el ? Number(getComputedStyle(el).zIndex) : null
  }
  return { spawn: z('.spawn-panel'), tune: z('.tune-panel'), attr: z('.cx-win[data-page="attr"]') }
})
const stackBeforeTearout = await readFloatStack()
const attrTab = await page.$('.spawn-tabs-top button[data-tab="attr"]')
const attrBox = attrTab ? await attrTab.boundingBox() : null
if (attrBox) {
  await page.mouse.move(attrBox.x + attrBox.width / 2, attrBox.y + attrBox.height / 2)
  await page.mouse.down()
  // 落到两扇原窗口之间，留出可真正点到的标题和正文。
  await page.mouse.move(790, 470, { steps: 10 })
  await page.mouse.up()
}
await sleep(500)
const draggedOut = await page.evaluate(() => ({
  win: document.querySelectorAll('.cx-win[data-page="attr"]').length,
  slot: document.querySelector('.spawn-panel [data-role="detached-slot"]')?.textContent ?? '',
  panel: document.querySelectorAll('.spawn-panel').length,
}))
check(
  '拖出「属性」页签 → 出现独立窗口，原窗口留下「已拖出」占位',
  !!attrBox && draggedOut.win === 1 && draggedOut.slot.includes('已拖出') && draggedOut.panel === 1,
  JSON.stringify({ attrBox, draggedOut }),
)

const floatGeo = await page.evaluate(() => {
  const win = document.querySelector('.cx-win[data-page="attr"]')
  const r = win?.getBoundingClientRect()
  const z = (sel) => {
    const el = document.querySelector(sel)
    return el ? Number(getComputedStyle(el).zIndex) || 0 : -1
  }
  let geo = null
  try {
    geo = JSON.parse(localStorage.getItem('cunxu.win.v1.spawn.attr') || 'null')
  } catch {
    geo = null
  }
  return {
    z: win ? Number(getComputedStyle(win).zIndex) || 0 : -1,
    spawnZ: z('.spawn-panel'),
    tuneZ: z('.tune-panel'),
    geo,
    rect: r
      ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }
      : null,
  }
})
check(
  '拖出独立窗口不置顶，原层级不动，位置 / 大小仍按页签名写盘',
  !!floatGeo.rect &&
    stackBeforeTearout.attr === null &&
    Number.isFinite(stackBeforeTearout.spawn) && Number.isFinite(stackBeforeTearout.tune) &&
    floatGeo.z < Math.min(floatGeo.spawnZ, floatGeo.tuneZ) &&
    floatGeo.spawnZ === stackBeforeTearout.spawn &&
    floatGeo.tuneZ === stackBeforeTearout.tune &&
    floatGeo.geo?.open === true &&
    Math.abs(floatGeo.geo.x - floatGeo.rect.x) <= 1 &&
    Math.abs(floatGeo.geo.y - floatGeo.rect.y) <= 1 &&
    Math.abs(floatGeo.geo.w - floatGeo.rect.w) <= 1 &&
    Math.abs(floatGeo.geo.h - floatGeo.rect.h) <= 1,
  JSON.stringify({ stackBeforeTearout, ...floatGeo }),
)

const visiblePoint = (selector, surface = false) => page.evaluate((sel, plain) => {
  const controls = 'button,input,textarea,select,label,a,[contenteditable],[role="button"],[role="slider"]'
  for (const root of document.querySelectorAll(sel)) {
    const r = root.getBoundingClientRect()
    for (let y = Math.max(0, r.top) + 4; y < Math.min(innerHeight, r.bottom); y += 8) {
      for (let x = Math.max(0, r.left) + 4; x < Math.min(innerWidth, r.right); x += 8) {
        const hit = document.elementFromPoint(x, y)
        if (root.contains(hit) && (!plain || !hit.closest(controls))) return { x, y }
      }
    }
  }
  return null
}, selector, surface)
const detachedAttr = '.cx-win[data-page="attr"]'
const dragHead = await visiblePoint(`${detachedAttr} .cx-win-head`, true)
const beforeMove = await readFloatStack()
let downStack, movingStack, releasedStack, movedRect
if (dragHead) {
  await page.mouse.move(dragHead.x, dragHead.y)
  await page.mouse.down()
  downStack = await readFloatStack()
  await page.mouse.move(dragHead.x + 40, dragHead.y + 28, { steps: 5 })
  movingStack = await readFloatStack()
  await page.mouse.up()
  await sleep(350)
  releasedStack = await readFloatStack()
  movedRect = await page.$eval(detachedAttr, (el) => {
    const r = el.getBoundingClientRect()
    return { x: Math.round(r.left), y: Math.round(r.top) }
  })
}
check('独立窗按下、拖动、松手都不提层；窗口确实移动',
  !!dragHead && !!floatGeo.rect &&
  movedRect?.x === floatGeo.rect.x + 40 && movedRect?.y === floatGeo.rect.y + 28 &&
  [downStack, movingStack, releasedStack].every((s) => JSON.stringify(s) === JSON.stringify(beforeMove)),
  JSON.stringify({ beforeMove, downStack, movingStack, releasedStack, movedRect }))
await page.screenshot({ path: resolve(out, 't126-float-drag.png') })

const clickVisible = async (sel, surface = true) => {
  const point = await visiblePoint(sel, surface)
  if (!point) return false
  await page.mouse.click(point.x, point.y)
  await sleep(150)
  return true
}
const isAttrTop = (s) => Number.isFinite(s.attr) && s.attr > Math.max(s.spawn, s.tune)
const clickedHead = await clickVisible(`${detachedAttr} .cx-win-head`)
const afterHead = await readFloatStack()
await page.screenshot({ path: resolve(out, 't126-float-click.png') })
const clickedSpawn = await clickVisible('.spawn-panel .spawn-head')
const beforeInput = await readFloatStack()
const clickedInput = await clickVisible(`${detachedAttr} .bal-globals input`, false)
const inputFocused = await page.evaluate((sel) => document.activeElement?.matches(sel), `${detachedAttr} input`)
const afterInput = await readFloatStack()
const clickedBody = await clickVisible(`${detachedAttr} .cx-win-body`)
const afterBody = await readFloatStack()
check('独立窗另点标题或正文才置顶，操作输入框不抢层级',
  clickedHead && isAttrTop(afterHead) && clickedSpawn && beforeInput.spawn > beforeInput.attr &&
  clickedInput && inputFocused && JSON.stringify(afterInput) === JSON.stringify(beforeInput) &&
  clickedBody && isAttrTop(afterBody),
  JSON.stringify({ clickedHead, afterHead, clickedSpawn, beforeInput, clickedInput, inputFocused, afterInput, clickedBody, afterBody }))

const slotClicked = await page.evaluate(() => {
  const slot = document.querySelector('.spawn-panel [data-role="detached-slot"]')
  if (!slot) return false
  slot.click()
  return true
})
await sleep(400)
const returned = await page.evaluate(() => ({
  win: document.querySelectorAll('.cx-win[data-page="attr"]').length,
  slot: document.querySelectorAll('.spawn-panel [data-role="detached-slot"]').length,
  body: !!document.querySelector('.spawn-panel [data-role="attribute-location"]'),
}))
check(
  '点占位把「属性」收回原窗口（独立窗口消失、正文回来）',
  slotClicked && returned.win === 0 && returned.slot === 0 && returned.body,
  JSON.stringify(returned),
)

// 属性控制器的页签同样能拖出 / 收回（用「经济」页做代表）
const econNav = await page.$('.tune-nav button[data-page-id="economy"]')
const econNavBox = econNav ? await econNav.boundingBox() : null
if (econNavBox) {
  await page.mouse.move(econNavBox.x + econNavBox.width / 2, econNavBox.y + econNavBox.height / 2)
  await page.mouse.down()
  await page.mouse.move(econNavBox.x + econNavBox.width / 2 + 130, econNavBox.y + econNavBox.height / 2 + 40, {
    steps: 10,
  })
  await page.mouse.up()
}
await sleep(500)
const tuneDetached = await page.evaluate(() => ({
  win: document.querySelectorAll('.cx-win[data-page="economy"]').length,
  slot: document.querySelector('.tune-panel [data-role="detached-slot"]')?.textContent ?? '',
  body: document.querySelector('.cx-win[data-page="economy"]')?.textContent ?? '',
}))
const tuneCloseClicked = await page.evaluate(() => {
  const x = document.querySelector('.cx-win[data-page="economy"] [data-role="cx-close"]')
  if (!x) return false
  x.click()
  return true
})
await sleep(400)
const tuneReturned = await page.evaluate(() => ({
  win: document.querySelectorAll('.cx-win[data-page="economy"]').length,
  slot: document.querySelectorAll('.tune-panel [data-role="detached-slot"]').length,
}))
check(
  '属性控制器的页签也能拖出（经济页独立窗口 + 原窗口占位），× 收回',
  !!econNavBox &&
    tuneDetached.win === 1 &&
    tuneDetached.slot.includes('已拖出') &&
    tuneDetached.body.includes('初始序流') &&
    tuneCloseClicked &&
    tuneReturned.win === 0 &&
    tuneReturned.slot === 0,
  JSON.stringify({ econNavBox, tuneDetached: { ...tuneDetached, body: tuneDetached.body.slice(0, 40) }, tuneCloseClicked, tuneReturned }),
)

// ---- 3) 两个窗口默认落位错开 ≥48px ----
const panelRects = await page.evaluate(() => {
  const a = document.querySelector('.spawn-panel')?.getBoundingClientRect()
  const b = document.querySelector('.tune-panel')?.getBoundingClientRect()
  if (!a || !b) return null
  return { ax: a.left, ay: a.top, bx: b.left, by: b.top }
})
check(
  '两个浮动窗口默认落位错开 ≥48px（不再叠死）',
  !!panelRects && (Math.abs(panelRects.ax - panelRects.bx) >= 48 || Math.abs(panelRects.ay - panelRects.by) >= 48),
  JSON.stringify(panelRects),
)

// ---- 4) 点谁谁置顶：调试中心 ↔ 属性控制器 ----
const zOf = (sel) => page.$eval(sel, (el) => Number(getComputedStyle(el).zIndex) || 0)
const clickHead = async (sel) => {
  const el = await page.$(sel)
  if (!el) return false
  const b = await el.boundingBox()
  if (!b) return false
  await page.mouse.click(b.x + 18, b.y + b.height / 2)
  await sleep(260)
  return true
}
const zPair = async () => ({
  spawn: await zOf('.spawn-panel'),
  tune: await zOf('.tune-panel'),
})
const clickSpawnHead = await clickHead('.spawn-panel .spawn-head')
const zAfterSpawn = await zPair()
const clickTuneHead = await clickHead('.tune-panel .spawn-head')
const zAfterTune = await zPair()
const clickSpawnAgain = await clickHead('.spawn-panel .spawn-head')
const zAfterSpawn2 = await zPair()
check(
  '点谁谁置顶：调试中心 → 属性控制器 → 调试中心（z 序跟着点击走）',
  clickSpawnHead &&
    clickTuneHead &&
    clickSpawnAgain &&
    zAfterSpawn.spawn > zAfterSpawn.tune &&
    zAfterTune.tune > zAfterTune.spawn &&
    zAfterSpawn2.spawn > zAfterSpawn2.tune,
  JSON.stringify({ zAfterSpawn, zAfterTune, zAfterSpawn2 }),
)

// ---- 5) 「本关」搬家的内容：初始序流 / 敌种 / boss 能改且落盘 ----
const openEconomy = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('.tune-panel .tune-nav button')].find(
    (b) => (b.textContent ?? '').trim() === '经济',
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(350)
const startInput = await page.$('[data-role="level-start-energy-row"] input')
if (startInput) {
  await startInput.click()
  await startInput.evaluate((el) => el.select())
  await page.keyboard.type('260')
  await page.keyboard.press('Enter')
  await sleep(500)
}
const readLevelStore = () =>
  page.evaluate(() => {
    try {
      const store = JSON.parse(localStorage.getItem('cunxu.tunables.v1') || '{}')
      const row = store?.levels?.['0-1'] ?? {}
      return { startEnergy: row.startEnergy ?? null, enemies: row.enemies ?? null, boss: row.boss ?? null }
    } catch {
      return { startEnergy: null, enemies: null, boss: null }
    }
  })
const storedStart = await readLevelStore()
check(
  '「经济」页改本关初始序流 → 立刻落盘（260）',
  openEconomy && !!startInput && storedStart.startEnergy === 260,
  JSON.stringify({ openEconomy, hasInput: !!startInput, storedStart }),
)

const openEnemies = await page.evaluate(() => {
  const btn = document.querySelector('.tune-nav [data-page-id="attributes"]')
  if (!btn) return false
  btn.click()
  return true
})
await sleep(350)
await page.evaluate(() => document.querySelector('[data-attribute-group="enemy"]')?.click())
await sleep(150)
const levelEnemyUi = await page.evaluate(() => ({
  chips: document.querySelectorAll('[data-role="level-enemy"]').length,
  boss: !!document.querySelector('[data-role="level-boss"]'),
}))
const enemyToggled = await page.evaluate(() => {
  const chip = document.querySelector('[data-role="level-enemy"][data-enemy-id="clot"]')
  if (!chip) return false
  chip.click()
  return true
})
await sleep(300)
const bossToggled = await page.evaluate(() => {
  const box = document.querySelector('[data-role="level-boss"]')
  if (!box) return false
  box.click()
  return true
})
await sleep(500)
const storedLevel = await readLevelStore()
check(
  '「属性 → 敌人」：本关可用敌种与 boss 可改，改完落盘',
  openEnemies &&
    levelEnemyUi.chips >= 2 &&
    levelEnemyUi.boss &&
    enemyToggled &&
    bossToggled &&
    storedLevel.enemies === 'mote' &&
    storedLevel.boss === true,
  JSON.stringify({ openEnemies, levelEnemyUi, enemyToggled, bossToggled, storedLevel }),
)

// ---- 6) 「-」收成 ≤32px 窄条，再点回原高度；刷新后仍是收起态 ----
const hBefore = await page.$eval('.tune-panel', (el) => el.getBoundingClientRect().height)
await page.click('.tune-panel [data-role="tune-min"]')
await sleep(300)
const minState = await page.evaluate(() => {
  const el = document.querySelector('.tune-panel')
  return {
    h: el?.getBoundingClientRect().height ?? null,
    cls: el?.className ?? '',
    bar: !!document.querySelector('[data-role="tune-min-bar"]'),
    pages: document.querySelectorAll('[data-role="tune-min-bar"] .tune-min-pages button').length,
  }
})
await page.click('[data-role="tune-min-bar"] [data-role="tune-min"]')
await sleep(300)
const hBack = await page.$eval('.tune-panel', (el) => el.getBoundingClientRect().height)
check(
  '「-」收成 ≤32px 窄条（标题 + 页签名），再点一下展开回原高度',
  hBefore > 32 &&
    minState.h !== null &&
    minState.h <= 32 &&
    minState.cls.includes('is-min') &&
    minState.bar &&
    minState.pages === 6 &&
    Math.abs(hBack - hBefore) < 2,
  JSON.stringify({ hBefore, minState, hBack }),
)

// 再收一次 → 刷新，窄条状态和搬家的数据都还在
await page.click('.tune-panel [data-role="tune-min"]')
await sleep(300)
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(1200)
await enterGame()
await enterDebugMode()
await sleep(500)
const afterReload = await page.evaluate(() => {
  const el = document.querySelector('.tune-panel')
  let row = {}
  try {
    row = JSON.parse(localStorage.getItem('cunxu.tunables.v1') || '{}')?.levels?.['0-1'] ?? {}
  } catch {
    row = {}
  }
  return {
    min: !!document.querySelector('.tune-panel.is-min'),
    h: el?.getBoundingClientRect().height ?? null,
    startEnergy: row.startEnergy ?? null,
    enemies: row.enemies ?? null,
    boss: row.boss ?? null,
  }
})
check(
  '刷新后属性控制器仍是窄条（≤32px），本关搬家的数值也都还在',
  afterReload.min &&
    afterReload.h !== null &&
    afterReload.h <= 32 &&
    afterReload.startEnergy === 260 &&
    afterReload.enemies === 'mote' &&
    afterReload.boss === true,
  JSON.stringify(afterReload),
)

// ---- 7) T10.1.02：刷新后建造造价还在（回读） ----
const openBuildAfterReload = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('[data-role="tune-min-bar"] .tune-min-pages button')].find(
    (b) => (b.textContent ?? '').trim() === '造价',
  )
  if (!btn) return false
  btn.click()
  return true
})
await sleep(400)
const buildAfterReloadUi = await page.evaluate(() => ({
  row: !!document.querySelector('[data-role="build-cost-row"][data-tower-id="bolt"]'),
  value:
    document.querySelector('[data-role="build-cost-row"][data-tower-id="bolt"] input')?.value ?? null,
}))
check(
  '刷新后建造造价仍是 77（输入框回读）',
  openBuildAfterReload && buildAfterReloadUi.row && buildAfterReloadUi.value === '77',
  JSON.stringify(buildAfterReloadUi),
)

// ---- 8) T10.1.02：两扇窗的 - / × 位置、尺寸、悬停提示一致 ----
const winButtons = await page.evaluate(() => {
  const grab = (panel, role) =>
    document.querySelector(`${panel} [data-role="${role}"]`)?.getAttribute('title') ?? null
  const rect = (panel, role) => {
    const el = document.querySelector(`${panel} [data-role="${role}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    const p = document.querySelector(panel)?.getBoundingClientRect()
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      // 窗口位置本来就不同，比的是「离各自窗口右沿多远」——这才是按钮在头部的相对位置
      fromRight: p ? Math.round(p.right - r.right) : null,
    }
  }
  return {
    tuneMin: grab('.tune-panel', 'tune-min'),
    spawnMin: grab('.spawn-panel', 'spawn-min'),
    tuneClose: grab('.tune-panel', 'tune-close'),
    spawnClose: grab('.spawn-panel', 'spawn-close'),
    tuneMinRect: rect('.tune-panel', 'tune-min'),
    spawnMinRect: rect('.spawn-panel', 'spawn-min'),
    tuneCloseRect: rect('.tune-panel', 'tune-close'),
    spawnCloseRect: rect('.spawn-panel', 'spawn-close'),
  }
})
check(
  '两扇窗的 - / × 尺寸与悬停提示一致',
  !!winButtons.tuneMin &&
    winButtons.tuneMin === winButtons.spawnMin &&
    winButtons.tuneClose === winButtons.spawnClose &&
    JSON.stringify(winButtons.tuneMinRect) === JSON.stringify(winButtons.spawnMinRect) &&
    JSON.stringify(winButtons.tuneCloseRect) === JSON.stringify(winButtons.spawnCloseRect),
  JSON.stringify(winButtons),
)

// ---- 9) T10.1.02：调试中心的 - 是窄条，× 关进引导条，点芯片能回来 ----
if (await page.$('.g-panel-chip')) {
  await page.click('.g-panel-chip')
  await sleep(350)
}
const spawnHBefore = await page.$eval('.spawn-panel', (el) => el.getBoundingClientRect().height)
await page.click('.spawn-panel [data-role="spawn-min"]')
await sleep(300)
const spawnMinState = await page.evaluate(() => {
  const el = document.querySelector('.spawn-panel')
  return {
    h: el?.getBoundingClientRect().height ?? null,
    cls: el?.className ?? '',
    bar: !!document.querySelector('[data-role="spawn-min-bar"]'),
  }
})
await page.click('[data-role="spawn-min-bar"] [data-role="spawn-min"]')
await sleep(300)
const spawnHBack = await page.$eval('.spawn-panel', (el) => el.getBoundingClientRect().height)
check(
  '调试中心「-」收成 ≤32px 窄条，再点一下展开',
  spawnHBefore > 32 &&
    spawnMinState.h !== null &&
    spawnMinState.h <= 32 &&
    spawnMinState.cls.includes('is-min') &&
    spawnMinState.bar &&
    Math.abs(spawnHBack - spawnHBefore) < 2,
  JSON.stringify({ spawnHBefore, spawnMinState, spawnHBack }),
)

await page.click('.spawn-panel [data-role="spawn-close"]')
await sleep(300)
const afterSpawnClose = await page.evaluate(() => ({
  panel: !!document.querySelector('.spawn-panel'),
  chip: document.querySelector('.g-panel-chip')?.textContent ?? '',
}))
check(
  '调试中心「×」关掉后引导条留芯片（调试中心）',
  !afterSpawnClose.panel && afterSpawnClose.chip.includes('调试中心'),
  JSON.stringify(afterSpawnClose),
)
await page.click('.g-panel-chip')
await sleep(350)
const afterSpawnChipClick = await page.evaluate(() => ({
  panel: !!document.querySelector('.spawn-panel'),
  min: !!document.querySelector('.spawn-panel.is-min'),
}))
check(
  '点引导条芯片能把调试中心拿回来（完整窗口）',
  afterSpawnChipClick.panel && !afterSpawnChipClick.min,
  JSON.stringify(afterSpawnChipClick),
)

// ---- 10) T10.1.02：改名后引导条芯片 = 游戏属性控制器 ----
await page.click('.tune-panel [data-role="tune-close"]')
await sleep(300)
const tuneChipText = await page.evaluate(() => ({
  chip: document.querySelector('.g-panel-chip-tune')?.textContent ?? '',
  old: document.body.innerText.includes('全局' + '属性控制器'),
}))
check(
  '改名：引导条芯片 = 游戏属性控制器，旧名 0 处',
  tuneChipText.chip.includes('游戏属性控制器') && !tuneChipText.old,
  JSON.stringify(tuneChipText),
)

// ---- 11) T11α-f：纹样笔（12×12 格块，粗横线为主） ----
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
const patternButton = () =>
  page.evaluate(() => {
    const b = [...document.querySelectorAll('.g-editor-row button')].find(
      (x) => (x.textContent ?? '').trim() === '纹样',
    )
    const c = document.querySelector('.game-canvas')
    return {
      exists: !!b,
      pressed: b?.getAttribute('aria-pressed') ?? null,
      on: (b?.className ?? '').includes('is-on'),
      cursor: c ? getComputedStyle(c).cursor : null,
      data: c?.getAttribute('data-pattern') ?? null,
    }
  })

const pOff = await patternButton()
await page.keyboard.press('p')
await sleep(300)
const pOn = await patternButton()
await page.keyboard.press('p')
await sleep(250)
const pOff2 = await patternButton()
check(
  '按 P 进入 / 退出纹样笔：按钮亮起 + 画布十字光标，再按一次恢复',
  pOff.exists &&
    pOff.pressed === 'false' &&
    pOff.data === null &&
    pOn.pressed === 'true' &&
    pOn.on &&
    pOn.cursor === 'crosshair' &&
    pOn.data === 'on' &&
    pOff2.pressed === 'false' &&
    pOff2.data === null,
  JSON.stringify({ pOff, pOn, pOff2 }),
)
await page.keyboard.press('p')
await sleep(250)

/** 找一格矿格（矿产 / 矿脉），返回它的屏幕坐标 */
const oreCells = await page.evaluate(() => {
  const { state, camera } = window.__CX__
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  const out = []
  for (let y = 0; y < state.rows; y++) {
    for (let x = 0; x < state.cols; x++) {
      const i = y * state.cols + x
      if (state.tiles[i] !== 7 && state.tiles[i] !== 8) continue
      out.push({
        cell: i,
        x,
        y,
        tile: state.tiles[i],
        sx: rect.left + camera.x + (x + 0.5) * state.cell * camera.scale,
        sy: rect.top + camera.y + (y + 0.5) * state.cell * camera.scale,
      })
    }
  }
  return out
})
let ore = null
// 优先挑矿脉：它的程序生成结果就是格块，面板预填能直接和画布对照
for (const c of [...oreCells].sort((a, b) => (a.tile === 8 ? -1 : 0) - (b.tile === 8 ? -1 : 0))) {
  const hit = await page.evaluate(
    ({ sx, sy }) => document.elementFromPoint(sx, sy)?.classList.contains('game-canvas') === true,
    c,
  )
  if (hit) {
    ore = c
    break
  }
}
check('图编里能找到并点中一格矿产 / 矿脉', !!ore, JSON.stringify({ total: oreCells.length, picked: ore }))

await page.mouse.click(ore.sx, ore.sy)
await sleep(400)
const panelOpen = await page.evaluate((cell) => {
  const panel = document.querySelector('[data-role="ore-art-panel"]')
  const d = window.__CX__?.draft
  const x = cell % d.cols
  const y = Math.floor(cell / d.cols)
  const name = d.tiles[cell] === 7 ? '矿产' : '矿脉'
  const program = window.__CX__?.oreProgramBlocks?.(cell) ?? []
  return {
    open: !!panel,
    cell: panel?.getAttribute('data-cell') ?? null,
    title: document.querySelector('.ore-art-title')?.textContent ?? null,
    expect: `(${x + (d.ox ?? 0)}, ${y + (d.oy ?? 0)}) · ${name}`,
    buttons: [...document.querySelectorAll('.ore-art-actions button')].map((b) => (b.textContent ?? '').trim()),
    thick: [...document.querySelectorAll('.ore-art-thick button')].map((b) => (b.textContent ?? '').trim()),
    blocks: document.querySelectorAll('.ore-art-block').length,
    program: program.length,
    own: d?.oreArt?.[String(cell)] ?? null,
  }
}, ore.cell)
check(
  '点一格矿格：面板打开，标题 / 四个按钮 / 粗细开关齐全，且预填程序生成结果',
  panelOpen.open &&
    panelOpen.cell === String(ore.cell) &&
    panelOpen.title === panelOpen.expect &&
    ['清空', '随机一段', '复制到同类格', '关闭'].every((t) => panelOpen.buttons.includes(t)) &&
    ['粗细 1', '粗细 2'].every((t) => panelOpen.thick.includes(t)) &&
    panelOpen.own === null &&
    panelOpen.program > 0 &&
    panelOpen.blocks === panelOpen.program,
  JSON.stringify(panelOpen),
)

// 面板坐标 → 16×16 像素格的屏幕中心
const ART_GRID = 16
const gridRect = await page.$eval('.ore-art-grid', (el) => {
  const r = el.getBoundingClientRect()
  return { left: r.left, top: r.top, w: r.width, h: r.height }
})
const atCell = (gx, gy) => ({
  x: gridRect.left + ((gx + 0.5) / ART_GRID) * gridRect.w,
  y: gridRect.top + ((gy + 0.5) / ART_GRID) * gridRect.h,
})

// 找一行预填里没有块的空白，从左往右拖 4 格
const freeRow = await page.evaluate((cell) => {
  const blocks = new Set(window.__CX__?.oreProgramBlocks?.(cell) ?? [])
  for (let y = 0; y < 16; y++) {
    const cells = [1, 2, 3, 4].map((x) => y * 16 + x)
    if (cells.every((c) => !blocks.has(c))) return { y, cells }
  }
  return { y: 15, cells: [1, 2, 3, 4].map((x) => 15 * 16 + x) }
}, ore.cell)
const dragFrom = atCell(1, freeRow.y)
const dragTo = atCell(4, freeRow.y)
await page.mouse.move(dragFrom.x, dragFrom.y)
await page.mouse.down()
await page.mouse.move(dragTo.x, dragTo.y, { steps: 6 })
await page.mouse.up()
// 图编每秒保存一次。比对实际草稿与盘上副本，避免在下一个节拍前判失败。
const waitForOreSaved = (cell) => page.waitForFunction((cell) => {
  const key = String(cell)
  const own = window.__CX__?.draft?.oreArt?.[key] ?? null
  const saved = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')?.oreArt?.[key] ?? null
  return JSON.stringify(own) === JSON.stringify(saved)
}, { timeout: 1700 }, cell).catch(() => null)
await waitForOreSaved(ore.cell)
const afterDrag = await page.evaluate(({ cell, want }) => {
  const d = window.__CX__?.draft
  let saved = null
  try {
    saved = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')?.oreArt?.[String(cell)] ?? null
  } catch {
    saved = null
  }
  const own = d?.oreArt?.[String(cell)] ?? null
  const program = window.__CX__?.oreProgramBlocks?.(cell) ?? []
  return {
    own,
    saved,
    program,
    want,
    programKept: Array.isArray(own) && program.every((b) => own.includes(b)),
    drawn: window.__CX__?.oreArtDrawn?.includes(cell) ?? false,
  }
}, { cell: ore.cell, want: freeRow.cells })
const dragHasWanted = freeRow.cells.every((b) => (afterDrag.own ?? []).includes(b))
check(
  '在空白处拖过 4 格 → 4 个下标落进 oreArt（预填块全部保留），立刻按手绘画',
  Array.isArray(afterDrag.own) &&
    afterDrag.own.every((b) => Number.isInteger(b) && b >= 0 && b < 256) &&
    afterDrag.programKept &&
    dragHasWanted &&
    afterDrag.own.length === afterDrag.program.length + 4 &&
    afterDrag.drawn === true &&
    JSON.stringify(afterDrag.saved) === JSON.stringify(afterDrag.own),
  JSON.stringify({ own: afterDrag.own?.length, program: afterDrag.program.length, want: afterDrag.want, drawn: afterDrag.drawn, saved: afterDrag.saved?.length ?? null }),
)

// 粗细 2：找一对上下都空的格子，点一下 → 正好多出 2 个下标
const freePair = await page.evaluate((cell) => {
  const own = new Set(window.__CX__?.draft?.oreArt?.[String(cell)] ?? [])
  for (let y = 0; y < 11; y++) {
    for (let x = 0; x < 16; x++) {
      const a = y * 16 + x
      const b = a + 16
      if (!own.has(a) && !own.has(b)) return { x, y, cells: [a, b] }
    }
  }
  return null
}, ore.cell)
let expectedOwn = afterDrag.own
let thickInfo = { pair: freePair, own: null, pressed: false }
if (freePair) {
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.ore-art-thick button')].find((x) =>
      (x.textContent ?? '').includes('粗细 2'),
    )
    b?.click()
  })
  await sleep(150)
  const pt = atCell(freePair.x, freePair.y)
  await page.mouse.click(pt.x, pt.y)
  await waitForOreSaved(ore.cell)
  const afterThick = await page.evaluate(({ cell, cells }) => {
    const d = window.__CX__?.draft
    let saved = null
    try {
      saved = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')?.oreArt?.[String(cell)] ?? null
    } catch {
      saved = null
    }
    const own = d?.oreArt?.[String(cell)] ?? null
    const pressed = [...document.querySelectorAll('.ore-art-thick button')].some(
      (b) => b.getAttribute('aria-pressed') === 'true' && (b.textContent ?? '').includes('粗细 2'),
    )
    return { own, saved, pressed, cells }
  }, { cell: ore.cell, cells: freePair.cells })
  expectedOwn = afterThick.own
  thickInfo = {
    pair: freePair,
    own: afterThick.own?.length ?? null,
    pressed: afterThick.pressed,
  }
  check(
    '粗细选 2 时画一格 → 正好填 2 个下标（上下相邻），保存同步',
    Array.isArray(afterThick.own) &&
      afterThick.pressed &&
      freePair.cells.every((b) => afterThick.own.includes(b)) &&
      afterThick.own.length === afterDrag.own.length + 2 &&
      JSON.stringify(afterThick.saved) === JSON.stringify(afterThick.own),
    JSON.stringify(thickInfo),
  )
} else {
  check('粗细选 2 时画一格 → 正好填 2 个下标（上下相邻），保存同步', false, '找不到上下都空的格子')
}

// 没画过的矿格仍然走程序生成（这一帧只应有一格用了手绘）
const otherOreDrawn = await page.evaluate((cell) => {
  const d = window.__CX__?.draft
  const drawn = window.__CX__?.oreArtDrawn ?? []
  const stillProgrammatic = []
  for (let i = 0; i < d.tiles.length; i++) {
    if (i === cell) continue
    if (d.tiles[i] !== 7 && d.tiles[i] !== 8) continue
    stillProgrammatic.push({ cell: i, drawn: drawn.includes(i) })
  }
  return {
    others: stillProgrammatic.length,
    wronglyHandDrawn: stillProgrammatic.filter((x) => x.drawn).length,
    handDrawn: drawn.length,
  }
}, ore.cell)
check(
  '没有 oreArt 的矿格仍走程序生成（没被误当成手绘）',
  otherOreDrawn.others > 0 && otherOreDrawn.wronglyHandDrawn === 0 && otherOreDrawn.handDrawn === 1,
  JSON.stringify(otherOreDrawn),
)

// 「完成」保存 → 刷新页面 → 重进图编：同格的线还在，且画布按它画
await clickText('完成')
await sleep(1400)
await ensureDeployed()
await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
await sleep(1200)
await enterGame()
await enterDebugMode()
await sleep(700)
const afterPatternReload = await page.evaluate(({ cell, expected }) => {
  const d = window.__CX__?.draft
  let saved = null
  try {
    saved = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')?.oreArt?.[String(cell)] ?? null
  } catch {
    saved = null
  }
  const segs = d?.oreArt?.[String(cell)] ?? null
  return {
    editing: window.__CX__?.editing ?? false,
    segs,
    saved,
    drawn: window.__CX__?.oreArtDrawn?.includes(cell) ?? false,
    same: JSON.stringify(segs) === JSON.stringify(expected),
    savedSame: JSON.stringify(saved) === JSON.stringify(expected),
  }
}, { cell: ore.cell, expected: expectedOwn })
check(
  '点「完成」保存 + 刷新 + 重进图编：同格手绘块还在，画布仍按它画',
  afterPatternReload.editing &&
    Array.isArray(afterPatternReload.segs) &&
    afterPatternReload.same &&
    afterPatternReload.savedSame &&
    afterPatternReload.drawn === true,
  JSON.stringify(afterPatternReload),
)

// 清空 → 该格回到程序生成
await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null))
await page.keyboard.press('p')
await sleep(250)
// 关掉调试中心，别让它压住面板按钮（这一步之后不再需要它）
const spawnClose = await page.$('.spawn-panel [data-role="spawn-close"]')
if (spawnClose) {
  await spawnClose.click()
  await sleep(300)
}
const oreNow = await page.evaluate((cell) => {
  const { state, camera } = window.__CX__
  const rect = document.querySelector('.game-canvas').getBoundingClientRect()
  const x = cell % state.cols
  const y = Math.floor(cell / state.cols)
  return {
    sx: rect.left + camera.x + (x + 0.5) * state.cell * camera.scale,
    sy: rect.top + camera.y + (y + 0.5) * state.cell * camera.scale,
  }
}, ore.cell)
// 直接打在画布上：即使浮窗盖住这一格，也能确定点的是画布
await page.evaluate(({ sx, sy }) => {
  const c = document.querySelector('.game-canvas')
  const opts = {
    bubbles: true,
    cancelable: true,
    clientX: sx,
    clientY: sy,
    button: 0,
    buttons: 1,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
  }
  c.dispatchEvent(new PointerEvent('pointerdown', opts))
  c.dispatchEvent(new PointerEvent('pointerup', { ...opts, buttons: 0 }))
}, oreNow)
await sleep(400)
await page.click('[data-role="ore-art-panel"] .ore-art-actions button:nth-child(1)')
await waitForOreSaved(ore.cell)
const afterClear = await page.evaluate((cell) => {
  const d = window.__CX__?.draft
  let saved = null
  try {
    saved = JSON.parse(localStorage.getItem('cunxu.map.0-1') || 'null')?.oreArt?.[String(cell)] ?? null
  } catch {
    saved = null
  }
  return {
    segs: d?.oreArt?.[String(cell)] ?? null,
    saved,
    drawn: window.__CX__?.oreArtDrawn?.includes(cell) ?? false,
  }
}, ore.cell)
check(
  '「清空」后该格键消失，画布回到程序生成',
  afterClear.segs === null && afterClear.saved === null && afterClear.drawn === false,
  JSON.stringify(afterClear),
)

console.log('\nconsole errors:', errors.length ? errors.join('\n') : '(none)')
const failed = Object.entries(results).filter(([, v]) => !v)
console.log(`\n${Object.keys(results).length - failed.length}/${Object.keys(results).length} 项通过`)
if (failed.length || errors.length) process.exitCode = 1
} finally {
  await browser.close()
  if (server) await new Promise((done) => server.close(done))
}
