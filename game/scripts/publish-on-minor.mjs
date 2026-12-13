import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

const gitEnv = { ...process.env }
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'GIT_COMMON_DIR']) delete gitEnv[key]
// 这台机器 PATH 上的 git 是 MSYS2 版（/ucrt64/bin/git），Node 直接 spawn 会 EPERM；
// 换成 Git for Windows 的 git.exe 才能跑。先探一遍，别让发布静默失败。
function resolveGit() {
  const candidates = [process.env.CUNXU_GIT, 'git']
  if (process.platform === 'win32') {
    candidates.push('C:/Program Files/Git/cmd/git.exe', 'C:/Program Files (x86)/Git/cmd/git.exe')
  }
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      execFileSync(candidate, ['--version'], { stdio: 'ignore', env: gitEnv })
      return candidate
    } catch { /* 换下一个 */ }
  }
  throw new Error('找不到能被 Node 调用的 git（可用 CUNXU_GIT 指定 git.exe 路径）')
}
const git = resolveGit()
const repoRoot = execFileSync(git, ['rev-parse', '--show-toplevel'], { encoding: 'utf8', env: gitEnv }).trim()
// 这台机器取不到 CRL，schannel 的吊销检查会把 HTTPS 直接打回（CRYPT_E_NO_REVOCATION_CHECK）。
// 只对发布用的这几条命令关掉吊销检查；链校验仍由系统根证书保证。
const run = (args, options = {}) => execFileSync(git, ['-c', 'http.schannelCheckRevoke=false', ...args], {
  cwd: repoRoot,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: gitEnv,
  ...options,
}).trim()
const packagePath = 'game/package.json'
const sourceCommit = run(['rev-parse', 'HEAD'])
const parseVersion = (raw) => {
  const version = String(raw ?? '')
  const test = /(?:^|-)t(\d+)\.(\d+)(?:\.(\d+))?$/i.exec(version)
  if (test) {
    const artifact = `T${test[1]}.${test[2]}${test[3] === undefined ? '' : `.${test[3]}`}`
    return { kind: 'test', major: Number(test[1]), minor: Number(test[2]), patch: test[3], artifact, tag: artifact }
  }
  const semver = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version)
  if (semver) return { kind: 'release', major: Number(semver[1]), minor: Number(semver[2]), artifact: semver[0], tag: `v${semver[1]}.${semver[2]}.${semver[3]}` }
  throw new Error(`Unrecognized game/package.json version: ${version || '(empty)'}`)
}
const readVersion = (ref) => JSON.parse(run(['show', `${ref}:${packagePath}`])).version
const allowedRoots = new Set(['.git', '.gitignore', '.githooks', 'README.md', 'game'])
const allowedGameRoots = new Set(['README.md', 'data', 'dist', 'index.html', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'public', 'scripts', 'src', 'tests', 'tsconfig.json', 'vite.config.ts', 'vitest.config.ts'])
const sanitizePublicTree = (worktree) => {
  for (const entry of readdirSync(worktree)) {
    if (!allowedRoots.has(entry)) rmSync(join(worktree, entry), { recursive: true, force: true })
  }
  const gameRoot = join(worktree, 'game')
  for (const entry of readdirSync(gameRoot)) {
    if (!allowedGameRoots.has(entry)) rmSync(join(gameRoot, entry), { recursive: true, force: true })
  }
  const purgePrivateFiles = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) purgePrivateFiles(path)
      else if (['profile.json', 'tester-work.json', 'session.json', 'credentials.json'].includes(entry.name) || entry.name.startsWith('.env') || entry.name.endsWith('.local')) {
        rmSync(path, { force: true })
      }
    }
  }
  purgePrivateFiles(gameRoot)
}

let worktree
try {
  const before = parseVersion(readVersion('HEAD^'))
  const after = parseVersion(readVersion(sourceCommit))
  if (before.kind !== after.kind || before.major !== after.major || after.minor <= before.minor) process.exit(0)

  if (after.kind === 'test' && after.patch === undefined) {
    throw new Error('New test releases require a full Ta.x.b version number.')
  }
  const sourcePaths = run(['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', sourceCommit]).split(/\r?\n/)
  const standalone = sourcePaths.find((path) => path.startsWith('game/dist/') && path.endsWith(`-${after.artifact}.html`))
  if (!standalone) throw new Error(`Missing versioned standalone artifact for ${after.artifact}. Build and commit the release artifacts first.`)
  const releaseRoot = dirname(standalone).replaceAll('\\', '/')
  const releaseTop = basename(releaseRoot)
  const releaseFolder = join(releaseRoot, after.artifact).replaceAll('\\', '/')
  if (!sourcePaths.some((path) => path.startsWith(`${releaseFolder}/`))) {
    throw new Error(`Missing directory build ${releaseFolder}. Build and commit the release artifacts first.`)
  }

  const tag = after.tag
  let existingTag = ''
  try { existingTag = run(['rev-parse', '-q', '--verify', `refs/tags/${tag}`]) } catch {}
  if (existingTag) throw new Error(`Tag ${tag} already exists locally; refusing to replace it.`)

  run(['fetch', 'origin', 'main'], { env: { ...gitEnv, GIT_TERMINAL_PROMPT: '0' } })
  const remoteHead = run(['rev-parse', 'FETCH_HEAD'])
  const tempRoot = mkdtempSync(join(tmpdir(), 'cunxu-public-release-'))
  worktree = join(tempRoot, 'public')
  run(['worktree', 'add', '--detach', worktree, remoteHead])

  const allowed = [
    '.gitignore', '.githooks', 'README.md',
    'game/README.md', 'game/index.html', 'game/package.json', 'game/pnpm-lock.yaml', 'game/pnpm-workspace.yaml',
    'game/tsconfig.json', 'game/vite.config.ts', 'game/vitest.config.ts',
    'game/data/game-data.json', 'game/public', 'game/scripts', 'game/src', 'game/tests', 'game/dist',
  ]
  const selectedPaths = allowed.filter((path) => sourcePaths.some((file) => file === path || file.startsWith(`${path}/`)))
  execFileSync(git, ['restore', `--source=${sourceCommit}`, '--worktree', '--', ...selectedPaths], { cwd: worktree, stdio: 'inherit', env: gitEnv })

  const distRoot = join(worktree, 'game/dist')
  for (const entry of readdirSync(distRoot)) {
    if (entry !== releaseTop) rmSync(join(distRoot, entry), { recursive: true, force: true })
  }
  for (const entry of readdirSync(join(distRoot, releaseTop))) {
    if (entry !== after.artifact && entry !== basename(standalone)) {
      rmSync(join(distRoot, releaseTop, entry), { recursive: true, force: true })
    }
  }

  sanitizePublicTree(worktree)
  const readmePath = join(worktree, 'README.md')
  const publicReadme = readFileSync(readmePath, 'utf8')
    .replace(/T\d+(?:\.\d+)+/g, after.artifact)
    .replace(/game\/dist\/T\d+\//g, `game/dist/${releaseTop}/`)
  writeFileSync(readmePath, publicReadme, 'utf8')

  run(['add', '-f', '-A', '--', '.'], { cwd: worktree })
  run(['commit', '-m', `Release Where Order Holds ${after.artifact}`], {
    cwd: worktree,
    env: { ...gitEnv, CUNXU_PUBLIC_RELEASE: '1' },
  })
  const releaseCommit = run(['rev-parse', 'HEAD'], { cwd: worktree })
  run(['tag', '-a', tag, '-m', `Release ${after.artifact}`, releaseCommit])

  try {
    run(['push', '--atomic', 'origin', `${releaseCommit}:refs/heads/main`, `refs/tags/${tag}`], {
      env: { ...gitEnv, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    })
  } catch (error) {
    const details = error.stderr?.toString().trim() || error.message
    throw new Error(`Push of ${after.artifact} failed. The sanitized public snapshot is kept as ${releaseCommit}; sign in with Git Credential Manager and retry:\ngit push --atomic origin ${releaseCommit}:refs/heads/main refs/tags/${tag}\n${details}`)
  }
  console.log(`Published the sanitized ${after.artifact} snapshot and tag ${tag} to origin/main.`)
} catch (error) {
  console.error(`[Auto publish] ${error.message}`)
  process.exitCode = 1
} finally {
  if (worktree && existsSync(worktree)) {
    try { run(['worktree', 'remove', '--force', worktree]) } catch {}
    rmSync(dirname(worktree), { recursive: true, force: true })
  }
}
