// 构建目录版和单文件回退版（不依赖 PATH 里的 npx / npm）。
//
// 为什么有这个：这台机器的 node 不在 PATH 里（只能用绝对路径调），
// `npm run build` 里的 `npx tsc` / `npx vite` 会直接失败。
// verify.mjs 也走这个脚本。构建归档以版本号区分。

import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const cwd = process.cwd()
const steps = [
  { name: '承接上一版开发存档', script: 'scripts/carry-forward-data.mjs', args: [] },
  { name: '扫描音频清单', script: 'scripts/scan-audio.mjs', args: [] },
  { name: '类型检查', script: 'node_modules/typescript/bin/tsc', args: ['--noEmit'] },
  { name: '构建 vite', script: 'node_modules/vite/bin/vite.js', args: ['build'] },
  { name: '打包单文件', script: 'scripts/make-standalone.mjs', args: ['.tmp/dist-build'] },
  { name: '打包目录版', script: 'scripts/make-directory.mjs', args: [] },
]

for (const s of steps) {
  process.stdout.write(`\n▶ ${s.name}\n`)
  const r = spawnSync(process.execPath, [resolve(cwd, s.script), ...s.args], {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
  })
  if (r.status !== 0) {
    console.error(`✗ ${s.name} 失败（退出码 ${r.status ?? 'unknown'}）`)
    process.exit(r.status ?? 1)
  }
}
console.log('\n构建完成')
