import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { standaloneTarget } from './standalone-target.mjs'

const cwd = process.cwd()
const staging = resolve(cwd, '.tmp/dist-build')
const { folder, version } = standaloneTarget(cwd, readFileSync(join(staging, 'index.html'), 'utf8'))
const release = join(folder, version)

function archive(source, target) {
  const bytes = readFileSync(source)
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
