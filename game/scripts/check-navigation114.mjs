import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { resolve } from 'node:path'
const file = process.argv[2] ?? 'dist/存序无终-T11.4.0.html'
const url = pathToFileURL(resolve(file)).href
mkdirSync('.shots',{recursive:true})
const browser = await launchBrowser({defaultViewport:{width:1440,height:900},args:['--disable-gpu']})
const rows = ['###############','#####........##','#####.######.##','#S...........A#','###############']
const tiles = [...rows.join('')].map(c => ({'#':6,'.':2,S:4,A:5})[c])
const fixture = {version:'T2',cols:15,rows:5,tiles,dirt:tiles.map(()=>0),spawns:[46],anchorCell:58,noInitialTower:true,junctions:[]}
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.setDefaultTimeout(10000)
  await page.evaluateOnNewDocument(fixture => {
    if (!localStorage.getItem('cunxu.map.0-1')) localStorage.setItem('cunxu.map.0-1',JSON.stringify(fixture))
  }, fixture)
  const clickText = async (sel, label) => {
    const handle = await page.waitForFunction((sel, label) => [...document.querySelectorAll(sel)].find(e => e.textContent.includes(label) && e.getBoundingClientRect().width > 0),{},sel,label)
    await handle.asElement().click()
  }
  const enter = async () => {
    await clickText('.sh-start button','关卡选择')
    const h = await page.waitForFunction(() => [...document.querySelectorAll('button.sh-level')].find(e => e.querySelector('.sh-level-code')?.textContent.trim() === '0-1'))
    await h.asElement().click()
    await page.click('.sh-detail .sh-modal-foot .sh-btn-primary')
    await page.waitForFunction(() => !!window.__CX__?.state && !document.querySelector('.fade-layer'))
    const dep = await page.$('.g-hud-deploy')
    if (dep) await dep.click()
    await page.waitForFunction(() => window.__CX__.state.cols === 15 && window.__CX__.state.time > 0)
  }
  const cmd = async value => {
    await page.keyboard.press('/')
    await page.waitForSelector('.g-cmd-input',{visible:true})
    await page.click('.g-cmd-input')
    await page.keyboard.type(value)
    assert.equal(await page.$eval('.g-cmd-input',e=>e.value),value)
    await page.keyboard.press('Enter')
    if (await page.$('.g-cmd-input')) await page.keyboard.press('Escape')
  }
  await page.goto(url)
  assert.match(await page.title(), /T11\.4\.0/)
  await enter()
  await cmd('1')
  await page.waitForSelector('[data-role="spawn-top-tab"][data-tab="fork"]',{visible:true})
  await page.click('[data-role="spawn-top-tab"][data-tab="fork"]')
  await clickText('button','识别岔口')
  await page.waitForFunction(() => window.__CX__?.draft?.junctions?.length === 1)
  const initial = await page.evaluate(() => window.__CX__.draft.junctions[0].groups.map(g=>g.weight))
  assert.deepEqual(initial,[1,1])
  const upper = await page.evaluate(() => window.__CX__.draft.junctions[0].groups.findIndex(g=>g.cells.includes(35)))
  assert.ok(upper>=0)
  const chips = await page.$$('.spawn-group button.spawn-chip')
  await chips[upper].click()
  for(let i=0;i<2;i++) await page.click('.spawn-group button[title="这组的权重 +1"]')
  await page.waitForFunction(upper => JSON.parse(localStorage.getItem('cunxu.map.0-1') ?? '{}')?.junctions?.[0]?.groups[upper].weight===3,{},upper)
  console.log('PASS 调试模式识别岔口、默认 1:1、界面改为 3:1 并自动存档')
  await page.screenshot({path:'.shots/T11.4.0-岔口.png'})
  await page.click('.g-editor-done')
  await page.waitForFunction(upper => !window.__CX__.editing && window.__CX__.state.junctions?.[0]?.groups[upper].weight===3,{},upper)
  await page.reload()
  await enter()
  assert.equal(await page.evaluate(i => window.__CX__.state.junctions[0].groups[i].weight,upper),3)
  console.log('PASS 完成与刷新重进均读取 3:1 权重')
  const pt=await page.evaluate(()=>{
    const {state:s,camera:c}=window.__CX__
    const r=document.querySelector('.game-canvas').getBoundingClientRect()
    return {x:r.left+c.x+1.5*s.cell*c.scale,y:r.top+c.y+3.5*s.cell*c.scale}
  })
  await page.mouse.move(pt.x,pt.y)
  await cmd('spawn mote 40')
  await page.waitForFunction(()=>window.__CX__.state.enemies.filter(e=>e.typeId==='mote').length>=40)
  const n=await page.evaluate(()=>window.__CX__.state.enemies.filter(e=>e.typeId==='mote' && e.path.includes(35)).length)
  assert.ok(n>=28 && n<=32, String(n))
  await page.waitForFunction(() => window.__CX__.state.enemies.some(e=>e.typeId==='mote' && e.y/window.__CX__.state.cell<2.85) && window.__CX__.state.enemies.some(e=>e.typeId==='mote' && e.x/window.__CX__.state.cell>6.5 && e.y/window.__CX__.state.cell>3.1))
  console.log(`PASS 实际分流：40 只里 ${n} 只走上路，两支都在移动`)
  // Fresh single corridor; place a real tower with the in-game controls.
  await page.evaluate(f => {
    f.tiles.fill(6)
    for (let i = 46; i < f.anchorCell; i++) f.tiles[i] = 2
    f.tiles[46] = 4
    f.tiles[f.anchorCell] = 5
    localStorage.setItem('cunxu.map.0-1', JSON.stringify(f))
  }, fixture)
  await page.reload()
  await enter()
  const points = await page.evaluate(() => {
    const {state:s,camera:c}=window.__CX__
    const r=document.querySelector('.game-canvas').getBoundingClientRect()
    return [4,1].map(x=>({x:r.left+c.x+(x+0.5)*s.cell*c.scale,y:r.top+c.y+3.5*s.cell*c.scale}))
  })
  await page.keyboard.press('1')
  await page.mouse.click(points[0].x,points[0].y)
  await page.waitForFunction(() => window.__CX__.state.towers.some(t=>t.cx===4 && t.cy===3))
  await page.mouse.click(points[0].x,points[0].y,{button:'right'})
  const tower = await page.evaluate(() => {
    const t=window.__CX__.state.towers.find(t=>t.cx===4 && t.cy===3)
    t.cooldown=1e9; t.structure=4
    return t.id
  })
  await page.mouse.move(points[1].x,points[1].y)
  await cmd('spawn darter')
  await page.waitForFunction(() => window.__CX__.state.enemies.some(e=>e.typeId==='darter' && e.path.includes(49)))
  await page.waitForFunction(id => window.__CX__.state.fallenTowers.some(t=>t.id===id),{},tower)
  await page.waitForFunction(() => window.__CX__.state.enemies.some(e=>e.typeId==='darter' && e.x/window.__CX__.state.cell>5.5))
  await page.waitForFunction(() => window.__CX__.state.stats.anchorHits>0)
  console.log('PASS 疾行拆掉堵住唯一通道的塔，继续走到序锚')
  assert.deepEqual(errors,[])
} finally { await browser.close() }
