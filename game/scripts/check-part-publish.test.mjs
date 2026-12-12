import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { it } from 'node:test'

const repo = fileURLToPath(new URL('../../', import.meta.url))
const source = '工具/配件表.json'
const target = 'game/src/data/parts6.json'
const script = '工具/同步到游戏.mjs'

it('正式表可继续同步，新配件须有科技树定位和合法接口', () => {
  const folder = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'cunxu-part-publish-'))
  try {
    for (const file of [script, source, target, 'game/package.json', ...[
      'src/core/partRules6.mjs', 'src/core/partRules6.shared.js',
      'src/core/partEffects6.mjs', 'src/core/partEffects6.shared.js',
      'scripts/audit-part-fit.mjs',
    ].map(name => `game/${name}`)]) {
      const copy = join(folder, file)
      mkdirSync(dirname(copy), { recursive: true })
      copyFileSync(join(repo, file), copy)
    }
    const run = (mode) => spawnSync(process.execPath, [join(folder, script), mode], {
      cwd: folder, encoding: 'utf8', timeout: 5000,
    })
    const check = run('--check')
    assert.equal(check.stderr, '')
    assert.equal(check.status, 0)
    const table = JSON.parse(readFileSync(join(folder, source), 'utf8'))
    const original = readFileSync(join(folder, target), 'utf8')
    const sample = {
      ...table.parts.find(part => part.id === 'pmw7ilkbqbgp'),
      id: 'publish-cold-core', name: '临时冷却芯', techRole: undefined,
      fit6: { kind: 'attachment', attach: 'core', attachClass: '件' },
      mech6: { slow: { pct: 0.3, time: 1 } },
    }
    function publish(overrides, mode = '--check') {
      writeFileSync(join(folder, source), JSON.stringify({ ...table, parts: [...table.parts, { ...sample, ...overrides }] }))
      return run(mode)
    }
    const missing = publish({}, '--write')
    assert.equal(missing.status, 1)
    assert.ok(missing.stderr.includes('临时冷却芯：请选择科技树定位'), missing.stderr)
    const invalid = publish({ techRole: ['innovation', 'extension'] })
    assert.equal(invalid.status, 1)
    assert.ok(invalid.stderr.includes('科技树定位只能选一种'), invalid.stderr)
    const unreachable = publish({ techRole: 'extension', slotTags: [], tags: [], slotParts: ['tip'],
      fit6: { ...sample.fit6, attach: 'sentry', attachClass: '场' } }, '--write')
    assert.equal(unreachable.status, 1)
    assert.ok(unreachable.stderr.includes('临时冷却芯：找不到合法的附槽'), unreachable.stderr)
    assert.equal(readFileSync(join(folder, target), 'utf8'), original)
    const written = publish({ techRole: 'extension' }, '--write')
    assert.equal(written.stderr, '')
    assert.equal(written.status, 0)
    assert.equal(JSON.parse(written.stdout).verified, true)
    const after = JSON.parse(readFileSync(join(folder, target), 'utf8'))
    const published = after.parts.find(part => part.id === sample.id)
    assert.equal(published.techRole, 'extension')
    assert.deepEqual(published.fit6, sample.fit6)
    assert.deepEqual(published.mech6, sample.mech6)

    const lastGood = readFileSync(join(folder, target), 'utf8')
    const lostHost = publish({ techRole: 'extension', slotTags: [], tags: [], slotParts: ['tip'],
      fit6: { ...sample.fit6, attach: 'sentry', attachClass: '场' } }, '--write')
    assert.notEqual(lostHost.status, 0, '已经发布的配件也不能改成没有宿主的接口')
    assert.ok(lostHost.stderr.includes('临时冷却芯：找不到合法的附槽'), lostHost.stderr)
    assert.equal(readFileSync(join(folder, target), 'utf8'), lastGood)

    const partsWithoutSentrySocket = table.parts.map(part => part.id === 'pmw7ihbbxve2'
      ? { ...part, attachBy: { ...part.attachBy, base: 0 } }
      : part)
    writeFileSync(join(folder, source), JSON.stringify({ ...table, parts: [...partsWithoutSentrySocket, published] }))
    const orphan = run('--write')
    assert.equal(orphan.status, 1)
    assert.match(orphan.stderr, /哨戒：找不到合法的附槽/)
    assert.equal(readFileSync(join(folder, target), 'utf8'), lastGood)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
