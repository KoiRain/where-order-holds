// 用法：node scripts/bump-version.mjs T9.4.2
// 同步 package.json 的 -t 后缀、VERSION 常量、index.html 标题。
import fs from 'node:fs'

const next = process.argv[2]
if (!next || !/^T\d+\.\d+\.\d+$/.test(next)) {
  console.error('usage: node scripts/bump-version.mjs T9.4.2')
  process.exit(1)
}

const pkgPath = 'package.json'
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
const m = /-t(\d+\.\d+(?:\.\d+)?)$/.exec(pkg.version)
if (!m) {
  console.error(`package.json version 不是 ...-tX.Y.Z：${pkg.version}`)
  process.exit(1)
}
const old = `T${m[1]}`
pkg.version = pkg.version.replace(`-t${m[1]}`, `-t${next.slice(1).toLowerCase()}`)
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

for (const file of ['src/data/index.ts', 'index.html', 'README.md']) {
  const p = file
  const c = fs.readFileSync(p, 'utf8')
  fs.writeFileSync(p, c.replaceAll(old, next))
}

console.log(`version ${old} → ${next}（package ${pkg.version}）`)
