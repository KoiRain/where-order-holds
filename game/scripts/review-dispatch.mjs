// Compare archived builds at the same viewport with a disposable Edge profile.
// Run from game/: node scripts/review-dispatch.mjs
import { launchBrowser } from './browser.mjs'
import { mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const out = resolve('../协作/回执/T11.9.13-界面对照')
mkdirSync(out, { recursive: true })
const url = v => pathToFileURL(resolve(`dist/T11/存序无终-${v}.html`)).href
const browser = await launchBrowser({ defaultViewport: { width: 1440, height: 900 } })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  const shot = name => page.screenshot({ path: join(out, name + '.png') })
  const show = sel => page.waitForSelector(sel, { visible: true })
  const open = async (v, sel) => { await page.goto(url(v)); await show(sel); await page.evaluate(()=>document.fonts.ready); }
  await open('T11.9.12', '.sh-menu-btn')
  await shot('01-before-home')
  await page.click('.sh-menu-btn[aria-label="关卡选择"]'); await show('.survey-pin'); await shot('02-before-atlas')
  await open('T11.9.13', '.press-issue'); await shot('03-after-home')
  const target = await page.$eval('.press-mission h2', e => e.textContent)
  await page.click('.press-issue'); await show('.sh-detail')
  assert((await page.$eval('#sh-detail-title', e=>e.textContent)).includes(target))
  await shot('04-direct-brief')
  await page.click('.sh-detail .sh-modal-foot .sh-btn-ghost:not([disabled])'); await show('.atlas-register button')
  await page.click('.atlas-register button:first-of-type')
  assert.equal(await page.$eval('.atlas-register button:first-of-type',e=>e.getAttribute('aria-pressed')), 'true')
  await show('.survey-selection button'); await shot('05-after-atlas')
  const entries = await page.$$('.atlas-register button'); if(entries.length>1){ await entries[1].click(); assert.equal(await entries[1].evaluate(e=>e.getAttribute('aria-pressed')),'true') }
  await page.click('.survey-controls button:first-child'); await show('.press-home')
  await page.click('.press-mast nav button:first-child'); await show('.register-index')
  for (const label of ['声音','节奏','本地文件','存档','显示辅助']) {
    const buttons = await page.$$('.register-index button'); const matches = await Promise.all(buttons.map(b=>b.evaluate((e, name)=>e.textContent.endsWith(name), label)))
    const index = matches.findIndex(Boolean); assert(index>=0, '分类缺失：'+label); await buttons[index].click()
    assert.equal(await buttons[index].evaluate(e=>e.getAttribute('aria-current')),'page')
    assert((await page.$eval('.sh-settings .sh-modal-body',e=>e.innerText)).trim().length>0)
    if(label==='声音') await shot('06-settings-audio')
  }
  await page.setViewport({width:390,height:844}); await open('T11.9.13','.press-issue'); await shot('07-narrow-home')
  const usable = await page.$eval('.press-issue',e=>{const r=e.getBoundingClientRect();return r.width>=44 && r.height>=44 && r.x>=0 && r.right<=innerWidth+1})
  assert(usable,'窄屏简报按钮越界'); await page.click('.press-issue'); await show('.sh-detail'); await shot('08-narrow-brief')
  await page.click('.sh-detail .sh-btn-primary'); await show('.game-canvas'); assert.equal(errors.length,0,errors.join('\n'))
  console.log('PASS: archived home / direct brief / index / five settings sections / narrow brief → battle. Screens:',out)
} finally { await browser.close() }
