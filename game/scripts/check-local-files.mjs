import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { createLocalServer, documents } from './serve-local.mjs'
import { standaloneTarget } from './standalone-target.mjs'

const { version, folder, file } = standaloneTarget(process.cwd())
const temp = mkdtempSync(resolve('.tmp/local-files-smoke-'))
const original = join(temp, 'original')
const copied = join(temp, 'copied')
cpSync(join(folder, version), original, { recursive: true })
const browser = await launchBrowser()
const servers = []
const errors = []
const read = (root, scope) => JSON.parse(readFileSync(join(root, 'data', documents[scope]), 'utf8')).data
const byText = async (page, text) => {
  const button = await page.waitForFunction(value => [...document.querySelectorAll('button:not(:disabled)')].find(node => node.textContent.trim() === value || node.querySelector('.sh-menu-label')?.textContent === value), { timeout: 7000 }, text)
  await button.asElement().click()
}
async function open(root) {
  const server = createLocalServer(root)
  servers.push(server)
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready))
  return `http://127.0.0.1:${server.address().port}/?local-files`
}
async function settings(page, role) {
  await byText(page, '设置')
  await page.waitForSelector('#sh-local-role', { visible: true })
  assert.equal(await page.$eval('#sh-local-role', node => node.value), role)
}
async function switchTo(page, role) {
  await Promise.all([page.waitForNavigation(), page.select('#sh-local-role', role)])
  await page.waitForSelector('.sh-start', { visible: true })
}
async function startLevel(page, code) {
  await byText(page, '关卡选择')
  const tile = await page.waitForFunction(value => [...document.querySelectorAll('button.sh-level:not(:disabled)')].find(node => node.querySelector('.sh-level-code')?.textContent.trim() === value), { timeout: 7000 }, code)
  await tile.asElement().click()
  await page.waitForSelector('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)', { visible: true })
  await page.click('.sh-detail .sh-modal-foot .sh-btn-primary:not(:disabled)')
  await page.waitForSelector('.game-canvas', { visible: true })
  await page.waitForFunction(() => window.__CX__?.state)
}
async function command(page, text, expected) {
  if (!await page.$('.g-cmd-input')) await page.keyboard.press('/')
  await page.waitForSelector('.g-cmd-input', { visible: true })
  await page.type('.g-cmd-input', text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(value => document.querySelector('.g-cmd-log')?.textContent.includes(value), { timeout: 7000 }, expected)
}
async function patch(page, role, changes) {
  return page.evaluate(async data => {
    const response = await fetch('./api/cunxu-data', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
    return response.status
  }, { role, changes })
}
try {
  console.log('Edge 已启动')
  const page = await browser.newPage()
  page.on('pageerror', error => errors.push(error.message))
  const url = await open(original)
  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await settings(page, 'developer')
  await page.keyboard.press('Escape')
  console.log('打开 0-1')
  await startLevel(page, '0-1')
  console.log('已经进入 0-1')
  await command(page, 'attr set tower bolt damage 58', '58')
  console.log('属性命令已返回')
  await command(page, 'attr get tower bolt damage', '58')
  await page.waitForFunction(async () => JSON.stringify((await (await fetch('./api/cunxu-data')).json()).game).includes('58'), { polling: 100, timeout: 7000 })
  const official = read(original, 'game')
  assert.match(JSON.stringify(official), /58/)
  console.log('PASS 正式塔属性通过命令写入磁盘')

  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await settings(page, 'developer')
  await switchTo(page, 'cheat')
  console.log('打开 0-1')
  await startLevel(page, '0-1')
  console.log('已经进入 0-1')
  await command(page, 'attr set tower bolt damage 85', '85')
  assert.deepEqual(read(original, 'game'), official)
  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await settings(page, 'cheat')
  await switchTo(page, 'player')
  console.log('打开 0-1')
  await startLevel(page, '0-1')
  console.log('已经进入 0-1')
  await command(page, 'attr set tower bolt damage 91', '无权执行')
  await command(page, 'attr get tower bolt damage', '58')
  assert.deepEqual(read(original, 'game'), official)
  console.log('PASS 作弊只改当前会话，玩家只读')

  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await settings(page, 'player')
  await switchTo(page, 'tester')
  console.log('打开 0-1')
  await startLevel(page, '0-1')
  console.log('已经进入 0-1')
  await command(page, 'game editor', '无权执行')
  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await byText(page, '关卡选择')
  await page.waitForSelector('.sh-level-add', { visible: true })
  await page.click('.sh-level-add')
  await page.waitForSelector('[data-role="start-edit"]', { visible: true })
  await page.click('[data-role="start-edit"]')
  await page.waitForSelector('.game-canvas', { visible: true })
  await page.waitForFunction(async () => JSON.stringify((await (await fetch('./api/cunxu-data')).json()).tester).includes('cunxu.map.test-'))
  const level = read(original, 'tester')['cunxu.levels.v1'].added[0].id
  assert.match(level, /^test-/)
  assert.ok(read(original, 'tester')[`cunxu.map.${level}`])
  assert.deepEqual(read(original, 'game'), official)
  console.log('PASS 测试者无法编辑正式关卡，自建地图写入作品文件')

  console.log('打开目录版')
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await settings(page, 'tester')
  await byText(page, '配件 JSON')
  await byText(page, '填入配件样例')
  await Promise.all([page.waitForNavigation(), byText(page, '保存并重新载入')])
  assert.equal(read(original, 'tester')['cunxu.parts.v1'][0].id, 'test-my-part')
  assert.deepEqual(read(original, 'game'), official)

  const profile = read(original, 'profile')
  assert.ok(profile['cunxu.save'])
  assert.equal(await patch(page, 'tester', { profile: { 'cunxu.templates.v1': { version: 1, entries: [] } } }), 200)
  cpSync(original, copied, { recursive: true })
  const context = await browser.createBrowserContext()
  const fresh = await context.newPage()
  fresh.on('pageerror', error => errors.push(error.message))
  await fresh.goto(await open(copied))
  await settings(fresh, 'tester')
  await byText(fresh, '配件 JSON')
  assert.match(await fresh.$eval('textarea[aria-label="配件定义 JSON"]', node => node.value), /test-my-part/)
  const contents = await fresh.evaluate(async () => await (await fetch('./api/cunxu-data')).json())
  for (const scope of Object.keys(documents)) assert.deepEqual(contents[scope], read(original, scope))
  await fresh.keyboard.press('Escape')
  await byText(fresh, '关卡选择')
  await fresh.waitForFunction(id => [...document.querySelectorAll('.sh-level-code')].some(node => node.textContent.trim() === id), {}, level)
  assert.deepEqual(errors, [])
  console.log('PASS 复制目录，在新浏览器上下文重新打开后可读取三类文件')

  await settings(fresh, 'tester')
  await switchTo(fresh, 'developer')
  await settings(fresh, 'developer')
  const migration = join(temp, 'legacy.json')
  writeFileSync(migration, JSON.stringify({ version: 1, game: official, profile: { 'cunxu.spawn.min.v1': 1 } }))
  fresh.once('dialog', dialog => void dialog.accept())
  const input = await fresh.$('.sh-settings input[type="file"]')
  await Promise.all([fresh.waitForNavigation({ timeout: 8000 }), input.uploadFile(migration)])
  assert.deepEqual(read(copied, 'game'), official)
  assert.equal(read(copied, 'profile')['cunxu.spawn.min.v1'], 1)
  assert.ok(read(copied, 'profile')['cunxu.save'])
  assert.ok(read(copied, 'tester')[`cunxu.map.${level}`])
  console.log('PASS 导入旧版迁移包后保留未包含的存档和测试作品')

  const fallback = await context.newPage()
  fallback.on('pageerror', error => errors.push(error.message))
  await fallback.goto(pathToFileURL(file).href)
  await settings(fallback, 'developer')
  assert.match(await fallback.$eval('.sh-settings [role="status"]', node => node.textContent), /浏览器存储/)
  assert.deepEqual(errors, [])
  console.log('PASS 单文件通过本地地址启动')
} catch (error) {
  console.error('页面错误', errors)
  for (const page of await browser.pages()) console.error(await page.evaluate(() => document.body.innerText.slice(-800)).catch(() => ''))
  throw error
} finally {
  await browser.close()
  for (const server of servers) server.close()
}
