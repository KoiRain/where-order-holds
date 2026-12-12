import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { launchBrowser } from './browser.mjs';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';

const root = process.argv[2];
const out = resolve('../协作/回执', (process.argv[3] || 'T11.9.23') + '-演算');
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn(process.execPath, [resolve(root, 'serve-local.mjs'), root], {
  env: { ...process.env, CUNXU_NO_BROWSER: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
const url = await new Promise((ok, fail) => {
  let buf = '';
  const timer = setTimeout(() => fail(new Error('服务未就绪 ' + buf)), 15000);
  server.stdout.on('data', (d) => {
    buf += String(d);
    const m = buf.match(/http:\/\/127\.0\.0\.1:\d+\/\?[^\s]+/);
    if (m) { clearTimeout(timer); ok(m[0]); }
  });
});

const b = await launchBrowser();
try {
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 900 });
  const errors = [];
  p.on('pageerror', (e) => errors.push(String(e)));
  await p.goto(url, { waitUntil: 'load' });
  await p.waitForSelector('.launch-key', { visible: true });
  console.log('ROLE', JSON.stringify(await p.evaluate(() => ({ session: Object.keys(sessionStorage) }))));

  await p.click('.order-key.is-primary');
  await p.waitForSelector('[data-passage]', { hidden: true, timeout: 9000 });
  await p.waitForFunction(() => document.querySelector('.survey-pin')?.style.transform.includes('translate3d'));
  await p.click('.survey-pin[data-state=front]');
  await p.waitForSelector('.sh-detail', { visible: true });
  await p.click('.sh-detail .sh-btn-primary');
  // 故意不按部署：演算必须自己把时间轴放开
  await p.waitForSelector('.g-hud-deploy', { visible: true });
  await sleep(250);
  await p.waitForFunction(() => !!window.__CX__, { timeout: 8000 });
  console.log('DEPLOY_PENDING', await p.evaluate(() => window.__CX__.state.deployPending));
  await p.keyboard.press('/');
  await p.waitForSelector('.g-cmd-input', { visible: true });
  await p.click('.g-cmd-input');
  await p.keyboard.type('1');
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => window.__CX__?.editing === true, { timeout: 8000 });
  await sleep(400);
  const before = await p.evaluate(() => ({
    bar: !!document.querySelector('.g-editor'),
    spawn: !!document.querySelector('[data-role=realtime-bar]'),
    live: !!document.querySelector('[data-role=live-run-bar]'),
  }));
  assert.deepEqual(before, { bar: true, spawn: true, live: false }, JSON.stringify(before));

  await p.keyboard.press('Enter');
  await sleep(500);
  const live = await p.evaluate(() => {
    const bar = document.querySelector('[data-role=live-run-bar]');
    return {
      realtime: window.__CX__.state.realtime,
      editing: window.__CX__.editing,
      editor: !!document.querySelector('.g-editor'),
      spawn: !!document.querySelector('.spawn-window, [data-role=realtime-bar]'),
      live: !!bar,
      paused: bar?.dataset.paused === 'true',
      speed: document.querySelector('[data-role=live-speed]')?.value,
      text: bar?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 60),
    };
  });
  assert.equal(live.realtime, true);
  assert.equal(live.editor, false, '图编窗口应已收起');
  assert.equal(live.spawn, false, '刷怪窗口应已收起');
  assert.equal(live.live, true, '应留下演算上侧栏');
  assert.equal(live.paused, false);
  assert(Number(live.speed) >= 1 && Number(live.speed) <= 10, '倍率范围：' + live.speed);
  const pending = await p.evaluate(() => window.__CX__.state.deployPending);
  assert.equal(pending, false, '演算应直接放开时间轴（不等部署）');
  await p.screenshot({ path: resolve(out, '演算-1440.png') });

  // 世界真的在走：场上数会变
  const count = () => p.evaluate(() => document.querySelector('[data-role=live-run-bar] .live-run-count')?.textContent || '');
  const first = await count();
  await sleep(1800);
  const second = await count();
  const alive = await p.evaluate(() => window.__CX__.state.enemies.length);
  assert(alive > 0, '演算里应真的出生熵体：' + alive);

  // 空格暂停
  await p.keyboard.press('Space');
  await sleep(320);
  const paused = await p.evaluate(() => ({
    paused: document.querySelector('[data-role=live-run-bar]')?.dataset.paused === 'true',
    text: document.querySelector('.live-run-state')?.textContent,
  }));
  assert.equal(paused.paused, true, '空格应暂停演算');
  const frozenA = await count();
  await sleep(900);
  const frozenB = await count();
  assert.equal(frozenA, frozenB, '暂停后场上数不应再变：' + frozenA + ' -> ' + frozenB);
  await p.screenshot({ path: resolve(out, '演算暂停-1440.png') });

  // 倍率可改
  await p.evaluate(() => {
    const input = document.querySelector('[data-role=live-speed]');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(input, '7');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(200);
  const speed = await p.evaluate(() => document.querySelector('[data-role=live-speed]')?.value);

  // 空格继续，Enter 结束
  await p.keyboard.press('Space');
  await sleep(300);
  await p.keyboard.press('Enter');
  await sleep(500);
  const ended = await p.evaluate(() => ({
    realtime: window.__CX__.state.realtime,
    editor: !!document.querySelector('.g-editor'),
    spawn: !!document.querySelector('[data-role=realtime-bar]'),
    live: !!document.querySelector('[data-role=live-run-bar]'),
  }));
  assert.equal(ended.realtime, false);
  assert.equal(ended.editor, true, '结束演算应回到图编');
  assert.equal(ended.spawn, true);
  assert.equal(ended.live, false);
  await p.screenshot({ path: resolve(out, '演算结束-1440.png') });
  console.log('PASS 演算', JSON.stringify({ first, second, paused: paused.text, speed, ended }));
  assert.deepEqual(errors, []);
} finally {
  await b.close();
  server.kill();
}
