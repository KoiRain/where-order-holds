// 把 Vite 产物压成一份可双击打开的单文件 HTML（file:// 下也能跑）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { standaloneTarget } from './standalone-target.mjs'

const cwd = process.cwd()
const dist = resolve(cwd, process.argv[2] ?? 'dist')
let html = readFileSync(resolve(dist, 'index.html'), 'utf8')
const { file: out, version } = standaloneTarget(cwd, html)

html = html.replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (m, href) => {
  if (!href) return m
  const css = readFileSync(resolve(dist, href.replace(/^\.?\//, '')), 'utf8')
  return `<style>\n${css}\n</style>`
})

html = html.replace(
  /<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g,
  (m, src) => {
    if (!src) return m
    const js = readFileSync(resolve(dist, src.replace(/^\.?\//, '')), 'utf8')
    return `<script type="module">\n${js}\n</script>`
  },
)

const gameDataPath = resolve(cwd, 'data/game-data.json')
const gameData = existsSync(gameDataPath) ? JSON.parse(readFileSync(gameDataPath, 'utf8').replace(/^\uFEFF/, '')) : { version: 1, data: {} }
const embedded = JSON.stringify(gameData).replace(/</g, '\\u003c')
html = html.replace('</head>', () => '<script id="cunxu-bundled-game" type="application/json">' + embedded + '</script>\n</head>')

mkdirSync(dirname(out), { recursive: true })
const expected = Buffer.from(html, 'utf8')
try {
  // 同版只允许重复生成相同字节，保留之前交给玩家的回退点。
  writeFileSync(out, expected, { flag: 'wx' })
} catch (error) {
  if (error.code !== 'EEXIST') throw error
}
if (!readFileSync(out).equals(expected)) {
  throw new Error(`版号 ${version} 已归档且内容不同，请换版号；原文件未覆盖：${out}`)
}
console.log(`已核对单文件版：${out}`)
