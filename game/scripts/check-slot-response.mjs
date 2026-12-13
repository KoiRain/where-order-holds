import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'

const args = process.argv.slice(2)
const expectImmediate = args.includes('--expect-immediate')
const expectPress = args.includes('--expect-press')
const files = args.filter(arg => !arg.startsWith('--'))
const timingFailures = []
assert(files.length, 'Pass paths to standalone HTML files')
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const closeWithin = async (close, label) => {
  let timeout
  try {
    await Promise.race([close(), new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error(`${label} teardown timed out`)), 6000)
    })])
  } finally { clearTimeout(timeout) }
}
const browser = await launchBrowser({ args: ['--window-size=1600,1000'], defaultViewport: { width: 1440, height: 900 } })
try {
  for (const file of files) {
    const context = await browser.createBrowserContext()
    try {
      const page = await context.newPage()
      page.setDefaultTimeout(5200)
      const errors = []
      page.on('pageerror', error => errors.push(error.message))
      await page.evaluateOnNewDocument(() => {
        window.__timing = { next: null, result: null }
        const oscillatorParams = new WeakSet()
        const oscillatorPitches = new WeakMap()
        const createOscillator = BaseAudioContext.prototype.createOscillator
        BaseAudioContext.prototype.createOscillator = function(...args) {
          const node = Reflect.apply(createOscillator, this, args)
          oscillatorParams.add(node.frequency)
          return node
        }
        const setValue = AudioParam.prototype.setValueAtTime
        AudioParam.prototype.setValueAtTime = function(value, ...args) {
          if (oscillatorParams.has(this)) oscillatorPitches.set(this, value)
          return Reflect.apply(setValue, this, [value, ...args])
        }
        for (const type of [window.OscillatorNode, window.AudioBufferSourceNode]) {
          if (!type) continue
          const start = type.prototype.start
          type.prototype.start = function(...args) {
            const probe = window.__timing.result
            if (probe && !probe.done) {
              const ms = Math.round(performance.now() - probe.time)
              probe.sound.push(ms)
              if (probe.node) probe.voices.push({ ms, hz: oscillatorPitches.get(this.frequency) ?? null,
                scheduledMs: Math.round(((args[0] ?? this.context.currentTime) - this.context.currentTime) * 1000) })
            }
            return Reflect.apply(start, this, args)
          }
        }
        function opacity(el) {
          let result = 1
          for (; el; el = el.parentElement) {
            const s = getComputedStyle(el)
            if (s.display === 'none' || s.visibility === 'hidden') return 0
            result *= Number(s.opacity)
          }
          return result
        }
        function onInput(event) {
          const { next } = window.__timing
          if (!event.isTrusted) return
          if (window.__timing.result?.label === '触控点槽' && /^(pointerup|pointercancel|pointerout|click)$/.test(event.type)) {
            const hit = document.elementFromPoint(event.clientX, event.clientY)
            window.__timing.result.touchEvents.push([event.type, event.pointerType, event.pointerId, event.detail,
              event.target?.className?.baseVal ?? event.target?.className, hit?.className?.baseVal ?? hit?.className,
              event.target?.closest?.('.lo4-slot') === window.__timing.result.target])
          }
          if (!next || next.type !== event.type) {
            const probe = window.__timing.result
            if (probe && !probe.done && probe.pointer && (event.type === 'click' || event.type === 'pointerup') &&
                (event.pointerId === probe.pointerId || event.target?.closest?.('.lo4-slot') === probe.target)) {
              probe[event.type] ??= Math.round(performance.now() - probe.time)
            }
            return
          }
          window.__timing.next = null
          const clicked = event.target?.closest?.('.lo4-slot')
          const signature = () => document.querySelector('.lo4-list')?.textContent ?? ''
          const before = next.rows ? signature() : ''
          const probe = window.__timing.result = { label: next.label, time: event.timeStamp, dispatch: Math.round(performance.now() - event.timeStamp),
            pointer: next.type === 'pointerdown', pointerId: event.pointerId, node: !!clicked, target: clicked,
            pointerup: null, click: null, listChange: null, ripple: null, rippleCount: 0,
            dom: null, clear: null, first: null, last: null, rows: null, selected: null, sawFade: false, fadeOn: null, fadeOff: null,
            sound: [], voices: [], touchEvents: [], done: false }
          const sample = (frame) => {
            const elapsed = Math.round(performance.now() - probe.time)
            const element = document.querySelector(next.selector)
            const fade = document.querySelector('.fade-layer')
            if (fade) { probe.sawFade = true; if (frame) probe.fadeOn ??= elapsed }
            else if (frame && probe.fadeOn !== null) probe.fadeOff ??= elapsed
            if (frame && next.rows && signature() !== before) probe.listChange ??= elapsed
            if (frame && next.rows && document.querySelector('.ui-feedback-ripple')) probe.ripple ??= elapsed
            if (clicked && clicked.classList.contains('is-sel')) probe.selected ??= elapsed
            // When the previous node already populated the list, don't count
            // that list as the next node's response before selection commits.
            if (next.rows && clicked && probe.selected === null) return
            if (next.remove ? !element : element) {
              probe.dom ??= elapsed
              if ((!fade || opacity(fade) < 0.1) && (next.remove || opacity(element) >= .9)) probe.clear ??= elapsed
              if (next.rows && element) {
                const rows = [...element.querySelectorAll('.lo4-item')]
                if (rows.length) {
                  probe.rows = rows.length
                  if (frame && probe.first === null && opacity(rows[0]) >= .9) probe.first = elapsed
                  if (frame && probe.last === null && rows.every(el => opacity(el) >= .9)) probe.last = elapsed
                }
              }
            }
          }
          const observer = new MutationObserver(records => {
            if (clicked) for (const record of records) for (const added of record.addedNodes) {
              if (added.nodeType === 1 && added.matches('.ui-feedback-ripple')) probe.rippleCount++
            }
            sample(false)
          })
          observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
          const tick = () => {
            sample(true)
            if (performance.now() - probe.time < 750) requestAnimationFrame(tick)
            else { observer.disconnect(); probe.done = true }
          }
          requestAnimationFrame(tick)
        }
        for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'pointerout', 'click', 'keydown']) window.addEventListener(type, onInput, true)
      })
      await page.goto(pathToFileURL(file).href, { waitUntil: 'domcontentloaded' })
      const visible = (sel) => page.waitForSelector(sel, { visible: true })
      const clickText = async (sel, text) => {
        const buttons = await page.$$(sel)
        for (const b of buttons) {
          if (!await b.evaluate((e, t) => !e.disabled && e.textContent.includes(t), text)) continue
          const box = await b.boundingBox()
          assert(box, `${sel}: ${text} not laid out`)
          const { x, y, width, height } = box
          const px = x + width / 2, py = y + height / 2
          assert(await b.evaluate((e, [a, b]) => e.contains(document.elementFromPoint(a, b)), [px, py]), `${sel}: ${text} covered`)
          return page.mouse.click(px, py)
        }
        throw Error(`No enabled ${sel} containing ${text}`)
      }
      const check = async (label, selector, action, opts = {}) => {
        await page.evaluate(options => { window.__timing.next = options }, { label, selector, type: 'click', ...opts })
        await action()
        await page.waitForFunction(() => window.__timing.result?.done && !window.__timing.next)
        const data = await page.evaluate(() => { const { time, target, done, ...result } = window.__timing.result; return result })
        assert.notEqual(data.dom, null, `${label}: expected state not reached`)
        console.log(JSON.stringify(data))
        return data
      }
      const expect = (ok, message) => {
        if (expectImmediate && !ok) timingFailures.push(`${file}: ${message}`)
      }
      const expectSlotPress = (result, held = false) => {
        if (!expectPress) return
        for (const hz of [1180, 760]) {
          const notes = result.voices.filter(voice => voice.hz === hz)
          assert.equal(notes.length, 1, `${result.label}: expected one ${hz} Hz voice`)
          assert(notes[0].ms <= 80 && notes[0].scheduledMs <= 15,
            `${result.label}: ${hz} Hz voice late ${JSON.stringify(notes)}`)
        }
        const budget = held ? Math.min(120, result.pointerup - 1) : 120
        for (const field of ['selected', 'listChange', 'first', 'last', 'ripple']) {
          assert(result[field] !== null && result[field] <= budget,
            `${result.label}: ${field} at ${result[field]} ms`)
        }
        assert.equal(result.rippleCount, 1, `${result.label}: should start only one ripple`)
        assert.equal(result.sawFade, false, `${result.label}: switching slots must not black out`)
      }
      console.log(file)
      await visible('.sh-menu-btn')
      await wait(350)
      await clickText('.sh-menu-btn', '关卡选择')
      await visible('.sh-level-card')
      await clickText('button.sh-level', '守序')
      await visible('.sh-detail')
      await clickText('.sh-detail .sh-modal-foot button', '开始')
      await visible('.game-canvas')
      const deploy = await page.$('.g-hud-deploy')
      if (deploy) await deploy.click()
      await wait(450)
      const coords = await page.evaluate(() => {
        const tower = window.__CX__.state.towers[0]
        const r = document.querySelector('.game-canvas').getBoundingClientRect()
        return [r.x + ((tower.cx + .5) / 24) * r.width, r.y + ((tower.cy + .5) / 16) * r.height]
      })
      await page.mouse.click(...coords)
      await check('打开装配', '.lo4-panel', () => page.keyboard.press('e'), { type: 'keydown' })
      // Slot switching is independent of the panel's entrance animation.
      await visible('.lo4-slot')
      await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.lo4-panel')).opacity) >= .99)
      let nodeSamples = 0
      for (const element of (await page.$$('.lo4-slot:not(.is-end):not(.lo4-attach)')).slice(0, 3)) {
        const point = await element.evaluate(el => {
          const b = el.getBoundingClientRect(), x = b.x + b.width / 2, y = b.y + b.height / 2
          return el.contains(document.elementFromPoint(x, y)) ? [x, y] : null
        })
        if (!point) continue
        const result = await check('装配节点', '.lo4-list .lo4-items', () => page.mouse.click(...point), { rows: true, type: 'pointerdown' })
        assert.notEqual(result.selected, null, 'Node did not become selected')
        if (result.rows) {
          nodeSamples++
          expectSlotPress(result)
          expect(result.last !== null && result.last - result.dom <= 80,
            `装配节点 (${result.rows} rows): list committed at ${result.dom} ms, all rows reached 0.90 opacity at ${result.last ?? 'never'} ms`)
        }
      }
      assert(nodeSamples > 0, 'No nonempty candidate list measured')
      const holdTarget = await page.$eval('.lo4-slot:not(.is-end):not(.is-sel):not(.lo4-attach)', el => {
        const b = el.getBoundingClientRect()
        return [b.x + b.width / 2, b.y + b.height / 2]
      })
      const held = await check('装配节点（按住 410ms 后松手，对照）', '.lo4-list .lo4-items',
        () => page.mouse.click(...holdTarget, { delay: 410 }), { rows: true, type: 'pointerdown' })
      assert(held.pointerup >= 380 && held.selected !== null, 'Held comparison did not exercise a real hold and selection')
      expectSlotPress(held, true)
      if (expectPress) {
        const selector = '.lo4-slot:not(.is-end):not(.is-sel):not(.lo4-attach)'
        const slot = await page.$(selector)
        assert(slot, 'Missing an unselected slot for keyboard check')
        await slot.focus()
        const keyboard = await check('键盘 Space 换槽', '.lo4-list .lo4-items', () => page.keyboard.press('Space'), { rows: true })
        assert(keyboard.selected !== null && keyboard.rippleCount === 1 && !keyboard.sawFade)
        assert.equal(keyboard.voices.filter(voice => voice.hz === 760).length, 1)
        const touchTarget = await page.$eval(selector, el => {
          const b = el.getBoundingClientRect()
          const x = b.x + b.width / 2, y = b.y + b.height / 2
          return el.contains(document.elementFromPoint(x, y)) ? [x, y] : null
        })
        assert(touchTarget, 'Missing a visible unselected slot for touch check')
        const touch = await check('触控点槽', '.lo4-list .lo4-items', () => page.touchscreen.tap(...touchTarget), { rows: true, type: 'pointerdown' })
        assert(touch.click !== null && touch.selected !== null && touch.rippleCount === 1 && !touch.sawFade)
        assert.equal(touch.voices.filter(voice => voice.hz === 760).length, 1)
      }
      assert.deepEqual(errors, [])
      console.log('Timed assertions finished; unloading page')
      await page.goto('about:blank', { waitUntil: 'domcontentloaded', timeout: 5000 })
    } finally { await closeWithin(() => context.close(), 'browser context') }
  }
} finally { await closeWithin(() => browser.close(), 'browser') }
if (timingFailures.length) {
  for (const failure of timingFailures) console.error(`FAIL ${failure}`)
  process.exitCode = 1
}
else console.log('Browser timing checks passed')
