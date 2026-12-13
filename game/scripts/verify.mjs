// 全量验收：一条命令跑完 静态检查 / 单测 / 构建 / 三个浏览器验收。
//
// 为什么要有这个：以前验收是"跑 tsc → 跑 vitest → 起 vite preview → 再跑三个
// puppeteer 脚本 → 别忘了关服务器"，任何一步忘了就等于没验。
// 定时任务（工作日 09:00）也只需要 `npm run verify` 一句话。
//
// 全程 file://：三个浏览器脚本都打开 dist 里的成品，不再依赖 preview 服务器 ——
// 端口被占、进程没杀干净这类问题从根上没有了。

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { standaloneTarget } from './standalone-target.mjs'
// 兜底闸门：跑之前和跑完之后各清一次「标题带《存序无终》的残留窗口」与无头残留进程。
// 20:2x 出过一次事故：旧脚本走 puppeteer.launch（本机恒失败），失败路径上还是把页面开成了
// 真窗口，桌面上堆了 18 个白屏的「存序无终 —— 塔防 T9.6.2」，关都关不掉。
import { killGameWindows, killHeadless } from './cleanup-browsers.mjs'

killGameWindows()
killHeadless()

const cwd = process.cwd()
const { file: html } = standaloneTarget(cwd)
const fileUrl = pathToFileURL(html).href
const env = { ...process.env, CI: '1', FORCE_COLOR: '0', CX_STANDALONE: html }
// 完整验收只测本次打出的单文件；调试服务器不能替代它。
delete env.CX_DEV_URL

// 本机的 node 不一定在 PATH 里：一律用当前 node 的绝对路径，
// 子步骤也直接调 node_modules 里的入口（不走 npx / npm）。
const node = process.execPath
const at = (p) => resolve(cwd, p)

const steps = [
  { name: '打包规则', cmd: node, args: ['--test', at('scripts/check-packaging.test.mjs')], timeout: 30000 },
  { name: '配件表同步', cmd: node, args: [at('scripts/check-parts-sync.mjs')], timeout: 60000 },
  { name: '扫描音频清单', cmd: node, args: [at('scripts/scan-audio.mjs')], timeout: 30000 },
  { name: '类型检查', cmd: node, args: [at('node_modules/typescript/bin/tsc'), '--noEmit'], timeout: 180000 },
  { name: '单元测试', cmd: node, args: [at('node_modules/vitest/vitest.mjs'), 'run', '--no-file-parallelism'], timeout: 300000 },
  { name: '构建单文件', cmd: node, args: [at('scripts/build.mjs')], timeout: 300000 },
  { name: '面板验收（11 项）', cmd: node, args: [at('scripts/check-t7.mjs'), fileUrl], timeout: 300000 },
  { name: '音频验收', cmd: node, args: [at('scripts/check-bgm.mjs')], timeout: 300000 },
  // 成品验收跑目录版：编辑列表和调试中心要开发者会话，单文件默认是玩家。
  // 清空 CX_STANDALONE，让它自己起本地服务读 developer.local。
  { name: '成品验收', cmd: node, args: [at('scripts/check-standalone.mjs')], timeout: 600000, env: { CX_STANDALONE: '' } },
]

const rows = []
let failed = false

for (const [i, s] of steps.entries()) {
  process.stdout.write(`[${i + 1}/${steps.length}] ${s.name} …`.padEnd(34))
  const t0 = Date.now()
  const r = spawnSync(s.cmd, s.args, {
    cwd,
    encoding: 'utf8',
    timeout: s.timeout,
    // 单个步骤可以覆盖环境变量（成品验收要清掉 CX_STANDALONE 走目录版）
    env: { ...env, ...(s.env ?? {}) },
  })
  const ms = Date.now() - t0
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
  const ok = r.status === 0
  if (!ok) failed = true

  // 从输出里抠一句有用的（测试条数 / 通过项数）；失败时抠原因
  let note = ''
  if (ok) {
    // vitest 的汇总可能带 ANSI 颜色或换行缩进，先清色再宽松匹配
    const clean = out.replace(/\x1b\[[0-9;]*m/g, '')
    const tests =
      /Tests\s+(\d+)\s+passed/.exec(clean) || /(\d+)\s+passed\s*\(\d+\)/.exec(clean)
    const pass = /(\d+)\/(\d+) 项通过/.exec(clean)
    if (tests) note = `${tests[1]} 项测试`
    else if (pass) note = `${pass[1]}/${pass[2]} 项`
    else if (/全部通过/.test(clean)) note = '全部通过'
  } else {
    note =
      out
        .split('\n')
        .filter((l) => /FAIL|✗|×|error TS|\d+ 项失败/.test(l))
        .slice(0, 2)
        .join(' / ')
        .slice(0, 120) || `退出码 ${r.status}`
  }
  rows.push({ name: s.name, ok, ms, note })
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${(ms / 1000).toFixed(1)}s${note ? ` · ${note}` : ''}`)

  // 前置检查或打包失败，别拿 dist 里已有的旧文件继续验收。
  if (!ok && i <= steps.findIndex(step => step.name === '构建单文件')) break
}

console.log('\n—— 汇总 ——')
for (const r of rows) console.log(`${r.ok ? '✓' : '✗'} ${r.name.padEnd(18)} ${(r.ms / 1000).toFixed(1)}s ${r.note}`)
if (!existsSync(html)) console.log(`\n⚠ 未找到本次构建的单文件：${html}`)
const bad = rows.filter((r) => !r.ok)
console.log(bad.length === 0 ? `\n全部通过（${rows.length} 步）` : `\n${bad.length} 步失败`)

// 收工：把这次跑出来的浏览器残留一起清掉，桌面不许留窗口
killGameWindows()
killHeadless()

process.exit(bad.length === 0 ? 0 : 1)
