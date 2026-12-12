import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { launchBrowser } from './browser.mjs';
import { resolve } from 'node:path';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = process.argv[2];
const out = resolve('../协作/回执', (process.argv[3] || 'T11.9.26') + '-图编');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = spawn(process.execPath, [resolve(root, 'serve-local.mjs'), root], { env: { ...process.env, CUNXU_NO_BROWSER: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
const url = await new Promise((ok, fail) => {
  let buf = ''; const timer = setTimeout(() => fail(new Error('服务未就绪 ' + buf)), 15000);
  server.stdout.on('data', (d) => { buf += String(d); const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\/\?[^\s]+/); if (m) { clearTimeout(timer); ok(m[0]); } });
});

const b = await launchBrowser();
try {
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const errors = []; p.on('pageerror', (e) => errors.push(String(e)));
  const client = await p.createCDPSession();
  const downloadDir = resolve(out, 'downloads');
  mkdirSync(downloadDir, { recursive: true });
  await client.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForSelector('.launch-key', { visible: true });
  await p.click('.order-key.is-primary');
  await p.waitForSelector('[data-passage]', { hidden: true, timeout: 9000 });
  await p.waitForFunction(() => document.querySelector('.survey-pin')?.style.transform.includes('translate3d'));
  await p.click('.survey-pin[data-state=front]');
  await p.waitForSelector('.sh-detail', { visible: true });
  await p.click('.sh-detail .sh-btn-primary');
  await p.waitForSelector('.g-hud-deploy', { visible: true }); await sleep(250);
  await p.keyboard.press('/'); await p.waitForSelector('.g-cmd-input', { visible: true });
  await p.click('.g-cmd-input'); await p.keyboard.type('1'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => window.__CX__?.editing === true, { timeout: 8000 }); await sleep(400);

  // 1) 图编里不允许再出现 保存 / 重置 / 恢复默认 / 导入导出（顶部整图两条除外）
  const buttons = await p.$$eval('button', (els) => els.filter((e) => e.getClientRects().length).map((e) => (e.textContent || '').replace(/\s+/g, '')));
  const banned = buttons.filter((t) => /保存|重置|恢复默认/.test(t));
  assert.deepEqual(banned, [], '仍有保存/重置类按钮：' + banned.join('、'));
  const io = buttons.filter((t) => /导出|导入/.test(t));
  assert.deepEqual(io.sort(), ['导入整图', '导出整图'], '导入导出只应剩顶部两条：' + io.join('、'));
  const ioInBar = await p.$$eval('.g-editor-row button', (els) => els.map((e) => e.textContent.replace(/\s+/g, '')));
  assert(ioInBar.includes('导出整图') && ioInBar.includes('导入整图'), '整图按钮应在顶部引导条：' + ioInBar.join('|'));
  await p.screenshot({ path: resolve(out, '图编顶部.png') });

  // 2) 改一格必须立刻写盘（不等完成）
  const dataFile = resolve(root, 'data/game-data.json');
  const readStore = () => JSON.parse(readFileSync(dataFile, 'utf8').replace(/^\uFEFF/, ''));
  const mapKeyOf = (store) => Object.keys(store.data || {}).find((k) => k.startsWith('cunxu.map.'));
  const readMap = () => {
    const store = readStore();
    const k = mapKeyOf(store);
    if (!k) return null;
    const v = store.data[k];
    return typeof v === 'string' ? JSON.parse(v) : v;
  };
  await sleep(600);
  const before = readMap();
  assert(before && Array.isArray(before.tiles), '地图草稿应已写入 data/game-data.json');
  await p.keyboard.press('4');
  const box = await (await p.$('.game-canvas')).boundingBox();
  let after = before;
  for (const [fx, fy] of [[.5, .5], [.45, .55], [.55, .45], [.4, .6]]) {
    await p.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await sleep(900);
    after = await readMap();
    if (JSON.stringify(after?.tiles) !== JSON.stringify(before?.tiles)) break;
  }
  assert(JSON.stringify(after?.tiles) !== JSON.stringify(before?.tiles), '涂一格后 260ms 内应写盘');

  // 3) 导出整图：必须带上地图 + 刷怪 + 排程
  await p.evaluate(() => [...document.querySelectorAll('.g-editor-row button')].find((b) => b.textContent.includes('导出整图')).click());
  await sleep(900);
  const files = readdirSync(downloadDir).filter((f) => f.endsWith('.json'));
  assert(files.length, '应生成整图 JSON');
  const bundle = JSON.parse(readFileSync(resolve(downloadDir, files[0]), 'utf8'));
  assert.equal(bundle.format, 'cunxu-map-bundle');
  assert(bundle.draft && Array.isArray(bundle.draft.tiles) && bundle.draft.tiles.length > 0, '整图应含地图');
  assert(bundle.plan && typeof bundle.plan === 'object', '整图应含刷怪方案');
  assert(bundle.schedule && typeof bundle.schedule === 'object', '整图应含天潮波批排程');
  assert(bundle.level?.id, '整图应含关卡标识');

  // 4) 导入整图：改一格地块后导入，必须落盘并回到画面
  const tampered = JSON.parse(JSON.stringify(bundle));
  const i = tampered.draft.tiles.findIndex((v) => v !== 3);
  tampered.draft.tiles[i] = tampered.draft.tiles[i] === 3 ? 1 : 3;
  const file = resolve(out, 'tampered.json');
  writeFileSync(file, JSON.stringify(tampered), 'utf8');
  const input = await p.$('.g-editor-row input[type=file]');
  await input.uploadFile(file);
  await sleep(900);
  await sleep(900);
  const imported = await readMap();
  assert.deepEqual(imported.tiles.slice(0, 20), tampered.draft.tiles.slice(0, 20), '导入后草稿应与文件一致');
  console.log('PASS 图编 IO', JSON.stringify({ buttons: buttons.length, bundleKeys: Object.keys(bundle), tiles: bundle.draft.tiles.length }));
  assert.deepEqual(errors, []);
} finally {
  await b.close();
  server.kill();
}
