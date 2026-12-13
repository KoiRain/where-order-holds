import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { standaloneTarget } from './standalone-target.mjs'

const cwd = process.cwd()
const staging = resolve(cwd, '.tmp/dist-build')
const { folder, version } = standaloneTarget(cwd, readFileSync(join(staging, 'index.html'), 'utf8'))
const release = join(folder, version)

function archive(source, target) {
  const bytes = Buffer.isBuffer(source) ? source : readFileSync(source)
  mkdirSync(dirname(target), { recursive: true })
  try { writeFileSync(target, bytes, { flag: 'wx' }) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
  if (!readFileSync(target).equals(bytes)) throw new Error(`版号 ${version} 的目录产物已有不同内容：${target}`)
}
function archiveTree(source, target) {
  if (!existsSync(source)) return
  for (const item of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, item.name)
    const to = join(target, item.name)
    if (item.isDirectory()) archiveTree(from, to)
    else if (item.isFile()) archive(from, to)
  }
}

archive(join(staging, 'index.html'), join(release, 'index.html'))
archiveTree(join(staging, 'assets'), join(release, 'assets'))
archiveTree(join(staging, 'audio'), join(release, 'audio'))
archive(join(cwd, 'scripts/serve-local.mjs'), join(release, 'serve-local.mjs'))
archive(join(cwd, 'src/save/file-rules.mjs'), join(release, 'file-rules.mjs'))
archive(join(cwd, 'scripts/developer-store.mjs'), join(release, 'developer-store.mjs'))
archive(join(cwd, 'scripts/launch-local.cmd'), join(release, '启动游戏.cmd'))
archive(join(cwd, 'scripts/launch-local.ps1'), join(release, 'launch-local.ps1'))
// 单文件回退版也放进目录：别人机器上没有 Node / 连不上 nodejs.org 时，
// 启动器会直接打开它（不需要环境、不需要联网）。再加一张一页说明。
const standalone = join(folder, `存序无终-${version}.html`)
if (existsSync(standalone)) archive(standalone, join(release, `存序无终-${version}-单文件.html`))
const readme = [
  `存序无终 ${version} · 目录版说明`,
  '',
  '① 双击「启动游戏.cmd」：用 Node.js 20+ 起本地服务，存档写在本文件夹的 data/ 里。',
  '   没有 Node 也能用：把 node.exe 放在本文件夹，或装 Node.js 20+ 后重开。',
  '② 机器上没有运行环境、也连不上 nodejs.org 时，启动器会直接打开',
  `   「存序无终-${version}-单文件.html」——双击也能开，不需要环境、不需要联网，`,
  '   但进度存在浏览器里（换电脑 / 清缓存会丢）。',
  '③ 下载慢或失败，可以在本文件夹放一行 node-mirror.txt（例如',
  '   https://npmmirror.com/mirrors/node ），启动器会改用这个源，仍做 SHA-256 校验。',
  '',
].join('\r\n')
archive(Buffer.from('\ufeff' + readme, 'utf8'), join(release, '怎么玩.txt'))
const data = join(release, 'data/game-data.json')
mkdirSync(dirname(data), { recursive: true })
try { copyFileSync(join(cwd, 'data/game-data.json'), data, 1 /* COPYFILE_EXCL */) }
catch (error) { if (error.code !== 'EEXIST') throw error }
const payload = JSON.parse(readFileSync(data, 'utf8').replace(/^\uFEFF/, ''))
if (payload.version !== 1 || !payload.data || Array.isArray(payload.data) || typeof payload.data !== 'object') throw new Error(`正式数据格式无效：${data}`)
// A private workstation may carry an ignored session credential forward.
// Publish uses a clean worktree and strips *.local from its public snapshot.
const privateSession = join(cwd, 'data/developer.local')
if (existsSync(privateSession) && process.env.CUNXU_PUBLIC_RELEASE !== '1') {
  try { copyFileSync(privateSession, join(release, 'developer.local'), 1 /* COPYFILE_EXCL */) }
  catch (error) { if (error.code !== 'EEXIST') throw error }
}
console.log(`已核对目录版：${release}`)
