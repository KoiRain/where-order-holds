import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const file = resolve(process.argv[2])
const shotDir = resolve(process.argv[3])
mkdirSync(shotDir, { recursive: true })
const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 900 } })
const errors = []
const ids = {
  laser: 'pmw7l65tfk5l', arc: 'pmw7kum00g64', flow: 'pmw7k4t6twrw',
  pierce: 'pmw7jopnij6t', split: 'pmw7jl8ajkas', powder: 'pmw7ilkbqbgp',
  oil: 'pv2-08', net: 'pv2-10',
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
let page
try {
  page = await browser.newPage()
  page.setDefaultTimeout(6500)
  page.on('pageerror', error => errors.push(error.message))
  const clickText = async (selector, text, exact = true) => {
    const match = (selector, text, exact) => [...document.querySelectorAll(selector)].find(el => {
      const label = el.querySelector('.lo4-name')?.textContent ?? el.textContent.trim()
      return el.getClientRects().length && (exact ? label === text : label.includes(text))
    }) ?? null
    await page.waitForFunction(match, {}, selector, text, exact)
    const el = await page.evaluateHandle(match, selector, text, exact)
    try { await el.asElement().click() } finally { await el.dispose() }
  }
  const cmd = async value => {
    await page.keyboard.press('/')
    await page.locator('.g-cmd-input').fill(value)
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await page.waitForSelector('.g-cmd-input', { hidden: true })
  }
  const read = () => page.evaluate(() => {
    const s = window.__CX__.state
    const tower = s.towers[0]
    return { roots: tower.assemble.roots, tree: tower.assemble.tree, slots: tower.assemble.slots,
      level: tower.level, energy: s.energy, ore: s.stock.ore, rare: s.stock.rare,
      stock: s.upgrades.stock6, spent: s.stats.spent, fired: s.stats.fired }
  })
  const panel = async () => {
    const pt = await page.evaluate(() => {
      const { state: s, camera: c } = window.__CX__
      const t = s.towers[0], r = document.querySelector('.game-canvas').getBoundingClientRect()
      return [r.left + c.x + (t.cx + 0.5) * s.cell * c.scale, r.top + c.y + (t.cy + 0.5) * s.cell * c.scale]
    })
    for (const pop of await page.$$('.g-popup-close')) await pop.click()
    await page.mouse.click(...pt)
    await page.keyboard.press('e')
    await page.waitForSelector('.lo4-slot[data-slot-path="c"]', { visible: true })
  }
  const closePanel = async () => {
    if (await page.$('.lo4-slot.is-sel')) {
      await page.keyboard.press('Escape')
      await page.waitForSelector('.lo4-slot.is-sel', { hidden: true })
    }
    await page.keyboard.press('Escape')
    await page.waitForSelector('.lo4-slot', { hidden: true })
  }
  const slot = async path => {
    const selector = `button.lo4-slot[data-slot-path="${path}"]`
    if (!(await page.$(`${selector}.is-sel`))) {
      await page.locator(selector).click()
      await page.waitForSelector(`${selector}.is-sel`)
    }
  }
  const choose = name => clickText('.lo4-list .lo4-item', name)
  const place = async (path, name) => { await slot(path); await choose(name) }
  const remove = async path => { await slot(path); await clickText('.lo4-list button', '拆下这件') }
  const balance = value => page.evaluate(value => {
    const s = window.__CX__.state
    s.energy = s.stock.ore = s.stock.rare = value
  }, value)
  const prepare = async offsets => {
    await page.evaluate(() => {
      const s = window.__CX__.state
      s.enemies = []; s.projectiles = []; s.pendingBlasts = []; s.oil = []; s.flames = []
    })
    const spawn = await page.evaluate(() => {
      const { state: s, camera: c } = window.__CX__
      const canvas = document.querySelector('.game-canvas'), r = canvas.getBoundingClientRect()
      return s.spawns.map(i => [r.left + c.x + (i % s.cols + 0.5) * s.cell * c.scale,
        r.top + c.y + (Math.floor(i / s.cols) + 0.5) * s.cell * c.scale]).find(([x,y]) => document.elementFromPoint(x,y) === canvas)
    })
    assert(spawn, '找不到可点击的刷怪点')
    await page.mouse.move(...spawn)
    await cmd(`spawn clot ${offsets.length}`)
    const count = await page.evaluate(() => window.__CX__.state.enemies.length)
    assert.equal(count, offsets.length, '调试命令生成实战目标')
    await page.evaluate(offsets => {
      const s = window.__CX__.state, t = s.towers[0]
      s.freezeT = 100
      t.cooldown = 0; t.burstLeft = 0; t.windup = 0
      t.aim = Math.atan2(offsets[0][1], offsets[0][0])
      s.enemies.forEach((e, i) => {
        e.x = (t.cx + 0.5 + offsets[i][0]) * s.cell
        e.y = (t.cy + 0.5 + offsets[i][1]) * s.cell
        e.hp = e.maxHp = i === 0 ? 15000 : 10000
        e.radius = 5; e.defense = 0
      })
      t.mech.targeting = 'hp'
    }, offsets)
  }
  const observe = () => page.evaluate(() => {
    const s = window.__CX__.state
    const watch = { start: s.stats.fired, shots: {}, damage: {}, oil: [], net: {}, cast: false }
    window.partsRun = watch
    const collect = () => {
      if (window.partsRun !== watch) return
      if (s.stats.fired > watch.start && !watch.cast) {
        watch.cast = true
        s.towers[0].cooldown = 30
        s.towers[0].burstLeft = 0
      }
      for (const p of s.projectiles) {
        if (p.trial) continue
        const info = watch.shots[p.id] ??= { id: p.id, net: !!p.form?.net, arc: p.form?.glow === 'arc', jar: !!p.form?.jar,
          beam: p.form?.glow === 'pulse', explosive: !!p.form?.explosive, slow: p.slow?.pct ?? 0,
          forks: p.splitPlan?.length ?? 0, depth: p.splitDepth ?? 0, damage: p.damage, chain: p.chain?.count ?? 0, target: p.arcTargetId,
          firstAge: p.flightAge, lastAge: p.flightAge }
        info.lastAge = p.flightAge
      }
      for (const e of s.enemies) {
        const damage = e.maxHp - e.hp
        if (damage > 0) watch.damage[e.id] = damage
        if (e.netT > 0) watch.net[e.id] = { slow: e.slowPct, radius: e.netRadius, max: e.netMax }
      }
      if (s.oil?.length) watch.oil = s.oil.map(p => ({ lit: p.lit, x: p.x, y: p.y }))
      requestAnimationFrame(collect)
    }
    requestAnimationFrame(collect)
  })
  const trace = () => page.evaluate(() => window.partsRun)
  const snap = name => page.screenshot({ path: resolve(shotDir, name + '.png') })
  const pause = async () => { await cmd('stop on'); await wait(80) }
  const begin = async () => { await observe(); await cmd('stop off') }

  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  await clickText('button', '关卡选择', false)
  await page.waitForSelector('.sh-level .sh-level-code')
  const level = await page.evaluateHandle(() => [...document.querySelectorAll('.sh-level')].find(el => el.querySelector('.sh-level-code')?.textContent === '0-1'))
  await level.asElement().click()
  await page.locator('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)').click()
  await page.waitForSelector('.game-stage > .g-hud-deploy', { visible: true })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.__CX__?.state && !window.__CX__.state.deployPending)
  await pause()
  const starter = await read()
  assert.deepEqual(starter.roots, { platform: 'pmw7iglaf0iv', power: 'pmw7ifa76li8', carrier: 'pmw7iduhgj9q' })
  await cmd('god on')
  await cmd('god off')
  assert((await read()).level >= 4)
  await balance(0)
  await panel()
  const candidate = id => `.lo4-item[data-part-id="${id}"]`
  await slot('w')
  const unfunded = await read()
  const catapult = 'pmw7k46wzdb8'
  await (await page.waitForSelector(candidate(catapult))).hover()
  await page.waitForSelector('.lo4-slot[data-slot-path="c"][data-conflict="true"]')
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.lo4-slot[data-slot-path="c"]')).borderColor === 'rgb(255, 100, 127)')
  assert.equal(await page.$eval('g[data-conflict="true"] .lo4-link', el => getComputedStyle(el).stroke), 'rgb(255, 100, 127)')
  assert.deepEqual(await read(), unfunded)
  await snap('parts-conflict')
  await choose('投石机')
  await page.waitForFunction(() => /资源不足/.test(document.querySelector('.lo4-msg')?.textContent ?? ''))
  assert.deepEqual(await read(), unfunded, '缺资源时整棵旧树与库存保持原样')
  await closePanel()
  await balance(100000)
  await panel()
  await slot('w')
  const key = await page.$$eval('.lo4-item', (rows,id) => rows.findIndex(e => e.dataset.partId === id) + 1, catapult)
  assert(key >= 1 && key <= 9)
  const beforeKey = await read()
  await page.keyboard.press(String(key))
  await page.waitForSelector('.lo4-slot[data-slot-path="c"][data-conflict="true"]')
  assert.deepEqual(await read(), beforeKey, '数字只预览')
  await page.keyboard.press('Enter')
  await page.waitForFunction(id => window.__CX__.state.towers[0].assemble.roots.power === id, {}, catapult)
  const changed = await read()
  assert.equal(changed.roots.carrier, null)
  assert.equal(changed.stock[unfunded.roots.carrier].length, 1)
  await place('c', '燃油罐')
  assert.equal((await read()).roots.power, catapult)
  await place('w', '高压激光束')
  const one = await read()
  assert.equal(one.roots.power, ids.laser)
  assert.equal(one.roots.carrier, null)
  await place('c', '高压激光束')
  const two = await read()
  assert.equal(two.roots.power, ids.laser)
  assert.equal(two.roots.carrier, ids.laser)
  assert(one.energy > two.energy, '第二件激光单独扣费')
  await closePanel()
  await prepare([[2.4, 0]])
  await begin()
  await page.waitForFunction(() => Object.values(window.partsRun.shots).some(p => p.beam) && Object.keys(window.partsRun.damage).length > 0)
  await pause()
  await panel()
  await place('c', '集束电流')
  await place('c/0', '穿透')
  await place('c/1', '分裂')
  await place('c/1/0', '分裂')
  assert.deepEqual((await read()).tree, { 'c/0': ids.pierce, 'c/1': ids.split, 'c/1/0': ids.split })
  await closePanel()
  console.log('PASS 训练三件、红色冲突预览、缺资源原子失败、数字与 Enter 换装、双激光装配及命中')

  await prepare([[2.35,0], [2.4,0.86], [2.62,1.64], [3.15,0.5], [3.46,-0.25], [3.52,1.4], [4,0.6], [4.35,-0.45], [4.5,1.65]])
  await begin()
  await page.waitForFunction(() => Object.values(window.partsRun.damage).length >= 4)
  await wait(700)
  await pause()
  const arc = await trace()
  console.log('ARC', JSON.stringify(arc))
  const actual = Object.values(arc.shots)
  const main = actual.find(p => p.arc && p.depth === 0)
  assert(main && main.chain >= 3 && main.forks === 1, '穿透转成额外电弧跳数，分裂挂载在主弹')
  assert(actual.some(p => p.arc && p.depth === 1 && p.target), '首层分支沿独立目标继续飞')
  assert(actual.some(p => p.arc && p.depth === 2 && p.target), '后续有合法分裂的射线继续分支')
  const total = Object.values(arc.damage).reduce((sum, value) => sum + value, 0)
  const chainBudget = main.damage * (1 + 0.7 + 0.49)
  assert(total <= chainBudget + 1e-6, `${total} 超出电流传播的伤害份额 ${chainBudget}`)
  console.log('PASS 集束电流多跳、实体分支和下游再分配，实际扣血不超过本发预算')

  await panel()
  await remove('c')
  await place('w', '投石机')
  await place('c', '燃油罐')
  await closePanel()
  await prepare([[2.55,0],[2.65,0.55],[3.05,-0.45]])
  await begin()
  await page.waitForFunction(() => window.partsRun.oil.length > 0)
  await pause()
  const oil = await trace()
  assert(oil.cast && Object.values(oil.shots).some(p => p.jar))
  assert(oil.oil.every(p => !p.lit))
  assert.deepEqual(oil.damage, {})
  await snap('oil-unlit')
  await panel()
  await place('c#0', '火药')
  assert.equal((await read()).slots.c[0], ids.powder)
  await closePanel()
  await prepare([[2.55,0],[2.65,0.55],[3.05,-0.45]])
  await begin()
  await page.waitForFunction(() => window.partsRun.oil.some(p => p.lit) && Object.keys(window.partsRun.damage).length > 0)
  await snap('oil-lit')
  await pause()
  console.log('PASS 燃油撞击只漏油，附槽装火药后点燃并扣血')

  await panel()
  await place('w', '制式长弦')
  await place('c', '制式箭矢')
  await place('c/0', '装药弹头')
  await place('c/0#0', '火药')
  await place('c/0#1', '属性晶核-高能')
  assert.deepEqual((await read()).slots['c/0'], [ids.powder, 'pmw7ju8g55qu'])
  await closePanel()
  await prepare([[2.4, 0], [2.4, 0.55]])
  await begin()
  await page.waitForFunction(() => {
    const { shots, damage } = window.partsRun
    return Object.values(shots).some(p => p.explosive && p.slow === 0.4)
      && Object.keys(damage).length >= 2
      && window.__CX__.state.enemies.some(e => e.slowT > 0 && e.slowPct === 0.4)
  })
  await pause()
  console.log('PASS 正式配件冰火同装，装药弹头命中后同时造成范围伤害和减速')

  await panel()
  await remove('c')
  await place('w', '气压风箱')
  await place('c', '捕网')
  assert.equal((await read()).roots.carrier, ids.net)
  await closePanel()
  await prepare([[3.0,0],[3.06,0.52],[3.05,1.13]])
  const victims = await page.evaluate(() => window.__CX__.state.enemies.map(e => e.id))
  await begin()
  await page.waitForFunction(() => Object.values(window.partsRun.shots).some(p => p.net && p.lastAge >= 0.08))
  await snap('net-flight')
  await page.waitForFunction(() => Object.keys(window.partsRun.net).length >= 2)
  await snap('net-caught')
  await pause()
  const net = await trace()
  assert(Object.values(net.shots).some(p => p.net && p.lastAge > p.firstAge))
  assert.deepEqual(Object.keys(net.net).map(Number).sort((a,b) => a-b), victims.slice(0,2))
  for (const slow of Object.values(net.net)) assert.deepEqual(slow, { slow: 0.85, radius: 0.8, max: 1.5 })
  assert.deepEqual(errors, [])
  console.log('PASS 捕网从风箱发射并展开，命中点和半径内目标减速，圈外目标不受影响')
} catch (error) {
  if (page) {
    console.error(await page.evaluate(() => ({ text: document.body.innerText.slice(-1700),
      slot: document.querySelector('.lo4-slot.is-sel')?.getAttribute('data-slot-path'), root: window.__CX__?.state.towers[0]?.assemble,
      errors: window.partsRun })).catch(() => null))
    await page.screenshot({ path: resolve(shotDir, 'parts-failure.png') }).catch(() => {})
  }
  throw error
} finally {
  await browser.close()
}
