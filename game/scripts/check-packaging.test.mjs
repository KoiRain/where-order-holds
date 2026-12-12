import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const pack = fileURLToPath(new URL('./make-standalone.mjs', import.meta.url))
const legacy = '存序无终.html'
const gamma = '存序无终-T11γ.html'
const first = 'T11/存序无终-T11δ-c.html'
const next = 'T11/存序无终-T11.0.1.html'

function fixture(t, { legacyFile = true } = {}) {
  const cwd = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'cunxu-pack-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const dist = join(cwd, 'dist')
  mkdirSync(dist)
  const put = (file, value) => writeFileSync(join(dist, file), value)
  const get = file => readFileSync(join(dist, file), 'utf8')
  if (legacyFile) put(legacy, 'legacy file')
  put(gamma, 'T11γ artifact')
  put('entry.js', 'console.log("standalone")')
  put('style.css', 'body{margin:0}')
  return {
    get,
    run(version, title, body = '') {
      writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version }))
      put('index.html', `<title>存序无终 —— 塔防 ${title}</title><link rel="stylesheet" href="./style.css"><script type="module" src="./entry.js"></script><main>${body}</main>`)
      return spawnSync(process.execPath, [pack], { cwd, encoding: 'utf8' })
    },
  }
}

test('每次打包只新增本版入口，不改已有文件', t => {
  const { run, get } = fixture(t)
  const one = run('1.0.18-t11delta-c', 'T11δ-c')
  assert.equal(one.status, 0, one.stderr)
  const archived = get(first)
  assert.match(archived, /<title>[^<]*T11δ-c<\/title>/)
  assert.match(archived, /<style>\s*body\{margin:0\}/)
  assert.match(archived, /<script type="module">\s*console\.log/)
  assert.doesNotMatch(archived, /(?:href|src)="\.\//)
  const two = run('1.0.19-t11.0.1', 'T11.0.1')
  assert.equal(two.status, 0, two.stderr)
  assert.match(get(next), /T11\.0\.1<\/title>/)
  assert.equal(get(legacy), 'legacy file')
  assert.equal(get(gamma), 'T11γ artifact')
  assert.equal(get(first), archived)
})

test('没有无版号 HTML 时，打包也不会生成它', t => {
  const { run, get } = fixture(t, { legacyFile: false })
  const result = run('1.0.19-t11.0.1', 'T11.0.1')
  assert.equal(result.status, 0, result.stderr)
  assert.match(get(next), /T11\.0\.1<\/title>/)
  assert.throws(() => get(legacy), { code: 'ENOENT' })
})

test('同版同内容可重跑，同版不同内容必须换版号', t => {
  const { run, get } = fixture(t)
  assert.equal(run('1.0.19-t11.0.1', 'T11.0.1', 'original').status, 0)
  const original = get(next)
  const same = run('1.0.19-t11.0.1', 'T11.0.1', 'original')
  assert.equal(same.status, 0, same.stderr)
  const changed = run('1.0.19-t11.0.1', 'T11.0.1', 'changed')
  assert.notEqual(changed.status, 0)
  assert.match(changed.stderr, /版号/)
  assert.equal(get(next), original)
  assert.equal(get(legacy), 'legacy file')
})

test('页面版号与包版本不一致时不输出冒名产物', t => {
  const { run, get } = fixture(t)
  const bad = run('1.0.19-t11.0.1', 'T11γ')
  assert.notEqual(bad.status, 0)
  assert.match(bad.stderr, /版号/)
  assert.throws(() => get(next), { code: 'ENOENT' })
  assert.equal(get(legacy), 'legacy file')
})
