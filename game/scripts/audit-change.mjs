// 审一次改动的范围：列出改动文件 + 标出受保护文件；主 Agent 用。
import { execSync } from 'node:child_process'

const base = process.argv[2] ?? 'HEAD~1'
let out = ''
try {
  out = execSync(`git diff --name-only ${base}`, { encoding: 'utf8' }).trim()
} catch {
  console.log(`无法 diff ${base}；用法: node scripts/audit-change.mjs <base>`)
  process.exit(2)
}
const files = out ? out.split('\n').filter(Boolean) : []
const protectedRe = [
  [/^game\/src\/ui\/.*\.css$/, 'CSS（视觉/布局）'],
  [/^game\/src\/audio\//, '音频'],
  [/^game\/src\/data\//, '用户数据'],
  [/^game\/src\/ui\/game\/.*\.tsx$/, 'UI 组件（布局/视觉）'],
  [/^game\/dist\//, '成品（只应构建生成）'],
]
const hits = []
for (const f of files) for (const [re, label] of protectedRe) if (re.test(f)) hits.push(`${f}  ← ${label}`)
console.log(`改动文件（相对 ${base}）: ${files.length}`)
for (const f of files) console.log('  ' + f)
if (hits.length > 0) {
  console.log('\n⚠ 受保护文件被改动（必须主 Agent 逐个人工审，确认不是擅自重写/退化）:')
  for (const h of hits) console.log('  ' + h)
  process.exitCode = 1
} else {
  console.log('\n没有触碰受保护文件。仍要跑 tsc/vitest/verify + 人工看界面。')
}
