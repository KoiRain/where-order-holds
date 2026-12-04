// 打包和验收共用同一个带版号的文件路径。
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function standaloneTarget(cwd, html = readFileSync(resolve(cwd, 'index.html'), 'utf8')) {
  const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'))
  const tag = /^[^-]+-(t\d[\da-z.-]*)$/i.exec(String(pkg.version ?? ''))?.[1].toLowerCase()
  if (!tag) throw new Error(`package.json 缺少有效的游戏版号：${pkg.version}`)
  const expected = tag.replace(/^t(\d+)(-?)(gamma|delta)(?=-|$)/, (_, major, separator, stage) =>
    `t${major}${separator}${stage === 'gamma' ? 'γ' : 'δ'}`)
  const version = /<title>\s*存序无终 —— 塔防\s+(T[\dA-Za-zγδ.-]+)\s*<\/title>/.exec(html)?.[1]
  if (version?.toLowerCase() !== expected) {
    throw new Error(`页面版号「${version ?? '缺失'}」与 package.json 版号「${tag}」不一致`)
  }
  const folder = resolve(cwd, 'dist', /^T\d+/.exec(version)[0])
  return { version, folder, file: resolve(folder, `存序无终-${version}.html`) }
}
