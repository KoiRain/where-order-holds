import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { launchBrowser } from './browser.mjs'
const rows = ['########################','#......................#','#S....................A#','#......................#','########################']
const tiles = [...rows.join('')].map(c=>({'#':6,'.':2,S:4,A:5})[c])
const fixture = {version:'T2',cols:24,rows:5,tiles,dirt:tiles.map(()=>0),spawns:[49],anchorCell:70,noInitialTower:true,junctions:[]}
assert.equal(process.argv.slice(2).length, 2, '用法：node scripts/check-wander114.mjs <T11.4.0 HTML> <T11.4.01 HTML>')
const browser=await launchBrowser({defaultViewport:{width:1440,height:900}})
mkdirSync('.shots',{recursive:true})
try {
for (const [i, file] of process.argv.slice(2).entries()) {
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror', e=>errors.push(e.message))
  page.setDefaultTimeout(15000)
  await page.evaluateOnNewDocument(f=>localStorage.setItem('cunxu.map.0-1',JSON.stringify(f)),fixture)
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
    await page.waitForFunction(() => window.__CX__.state.cols === 24 && window.__CX__.state.time > 0)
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
  await page.goto(pathToFileURL(resolve(file)).href)
  const title=await page.title()
  assert.ok(title.endsWith(i===0?'T11.4.0':'T11.4.01'), title)
  await enter()
  const pt=await page.evaluate(()=>{
    const {state:s,camera:c}=window.__CX__
    const r=document.querySelector('.game-canvas').getBoundingClientRect()
    return {x:r.left+c.x+1.5*s.cell*c.scale,y:r.top+c.y+2.5*s.cell*c.scale}
  })
  await page.evaluate(()=>{
    const paths={}
    window.trailProbe=paths
    let start=-1
    function tick() {
      const s=window.__CX__.state
      const enemies=s.enemies.filter(e=>e.typeId==='mote')
      if (enemies.length===8 && start<0) {
        start=s.time
        for (const e of enemies) {
          e.x=1.5*s.cell; e.y=2.5*s.cell; e.vx=1; e.vy=0; e.age=0
          paths[e.id]=[]
        }
      }
      for (const e of enemies) if (paths[e.id]) {
        const trail=paths[e.id]
        if (trail.at(-1)?.[2]!==s.time) trail.push([e.x/s.cell,e.y/s.cell,s.time])
      }
      if(start<0 || s.time-start<6.75) requestAnimationFrame(tick)
      else window.trailDone=true
    }
    requestAnimationFrame(tick)
  })
  await page.mouse.move(pt.x,pt.y)
  await cmd('spawn mote 8')
  await page.waitForFunction(()=>window.trailDone)
  const paths=Object.values(await page.evaluate(()=>window.trailProbe))
  assert.equal(paths.length,8)
  const at=(p,x)=>{
    const j=p.findIndex(pt=>pt[0]>=x)
    assert.ok(j>0)
    const [a,b]=[p[j-1],p[j]]
    return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0])
  }
  const ys=paths.map(p=>at(p,7)), spread=Math.max(...ys)-Math.min(...ys)
  const bowed=paths.filter(p=>Math.abs(at(p,7)-(at(p,4)+at(p,10))/2)>0.07).length
  for(const p of paths) {
    assert.ok(p.at(-1)[0]>10)
    assert.ok(p.every(([x,y],j)=>y>1&&y<4 && (j===0||x>=p[j-1][0]-1e-5)))
  }
  console.log(`${title} · 同起点同路线 · 横向展开 ${spread.toFixed(3)} 格 · ${bowed}/8 条浅弧`)
  if(i===0) { assert.ok(spread < 0.02); assert.equal(bowed,0) }
  else { assert.ok(spread > 0.3); assert.ok(bowed >= 5) }
  assert.deepEqual(errors,[])
  writeFileSync(`.shots/trails-${i}.json`,JSON.stringify(paths))
  await page.evaluate(({paths,i})=>{
    const {state:s,camera:c}=window.__CX__, r=document.querySelector('.game-canvas').getBoundingClientRect()
    const canvas=Object.assign(document.createElement('canvas'),{width:innerWidth,height:innerHeight})
    canvas.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:10000'; document.body.append(canvas)
    const g=canvas.getContext('2d'), k=s.cell*c.scale, ox=r.x+c.x, oy=r.y+c.y
    const colors=['#ff778e','#7fe6ff','#ffc491','#bbadff','#ffe2ac','#8cf2e3','#ffd6e5','#adccff']
    for(const [j, p] of paths.entries()) {
      g.strokeStyle=colors[j]; g.globalAlpha=.8; g.lineWidth=1.5; g.beginPath()
      p.forEach(([x,y],k0)=>g[k0?'lineTo':'moveTo'](ox+x*k,oy+y*k)); g.stroke()
    }
    g.globalAlpha=1;g.fillStyle='#f5f8ff';g.font='18px sans-serif'
    g.fillText(`${i?'T11.4.01':'T11.4.0'}  ·  8 只熵体的实际轨迹`,24,innerHeight-26)
  },{paths,i})
  await page.screenshot({path:`.shots/trails-${i}.png`})
  await page.close()
}
} finally { await browser.close() }
