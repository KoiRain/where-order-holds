// 统一的浏览器启动器：给所有验收脚本用。
//
// 为什么不用 puppeteer.launch：
//   本机 Edge（157.x）的 Application\msedge.exe 是「启动器」——它把真正的浏览器
//   进程 fork 出去后自己 40ms 就 exit 0。puppeteer 以“我 spawn 的进程必须活着”
//   判断启动成功，于是永远报 `Failed to launch the browser process: Code: 0`
//   （stderr 为空），而实际上浏览器和 DevTools 端口都正常。
//   实测：`--headless=new --remote-debugging-port=<n>` 手动 spawn，端口 3 秒内就能
//   应答 /json/version；puppeteer.launch 无论 pipe 还是 websocket、无论用 8.3 短
//   路径还是长路径，一律失败。
//
// 做法：自己 spawn 浏览器（要一个空闲端口 + 独立 user-data-dir），轮询
// /json/version 直到就绪，再 puppeteer.connect 连上去。close() 时按
// user-data-dir 兜底清掉残留进程（启动器 fork 出来的孙进程不归我们管）。
//
// 用法与 puppeteer.launch 对齐，直接换函数名即可：
//   const browser = await launchBrowser({ args: ['--no-sandbox'], defaultViewport: {...} })
//   const page = await browser.newPage()
//   await browser.close()

import puppeteer from 'puppeteer-core'
import { spawn, execFile } from 'node:child_process'
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'

// 优先用带版本号的真实二进制；不存在再退回启动器。
// 注意：Edge 自动更新会换版本号目录（157.0.4341.42 → .46 …），写死会过期，
// 所以这里运行时扫一遍 Application 目录，取版本号最大的那个。
const EDGE_APP_DIR = 'C:/Program Files (x86)/Microsoft/Edge/Application'

function detectEdge() {
  try {
    const dirs = readdirSync(EDGE_APP_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d+\.\d+\.\d+\.\d+$/.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => {
        const pa = a.split('.').map(Number)
        const pb = b.split('.').map(Number)
        for (let i = 0; i < 4; i++) if (pa[i] !== pb[i]) return pb[i] - pa[i]
        return 0
      })
    for (const v of dirs) {
      const exe = `${EDGE_APP_DIR}/${v}/msedge.exe`
      if (existsSync(exe)) return exe
    }
  } catch { /* 目录读不到就走兜底 */ }
  return 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
}

const EDGE_DEFAULT = detectEdge()

function edgePath(preferred) {
  return preferred || EDGE_DEFAULT
}

function freePort() {
  return new Promise((res) => {
    const srv = http.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port
      srv.close(() => res(p))
    })
  })
}

function devtoolsReady(port) {
  return new Promise((res) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/json/version', timeout: 1200 }, (r) => {
      r.resume()
      r.on('end', () => res(true))
    })
    req.on('error', () => res(false))
    req.on('timeout', () => { req.destroy(); res(false) })
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function killProfile(profileDir) {
  // 只杀命令行里带这个专用 user-data-dir 的进程，绝不碰用户自己的 Edge。
  // 用目录名（mkdtemp 生成的随机后缀）匹配，避免路径转义踩坑。
  const tag = profileDir.split(/[\\/]/).pop()
  return new Promise((res) => {
    const ps = [
      '-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ` +
      `Where-Object { $_.CommandLine -like '*${tag}*' } | ` +
      `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
    ]
    execFile('powershell.exe', ps, { timeout: 20000 }, () => res())
  })
}

export async function launchBrowser(opts = {}) {
  const {
    executablePath,
    args = [],
    defaultViewport = { width: 1600, height: 1000 },
    userDataDir,
    connectTimeout = 20000,
    disableGpu = true,
  } = opts

  const exe = edgePath(executablePath)
  const port = await freePort()
  const profile = userDataDir || mkdtempSync(join(tmpdir(), 'cunxu-verify-'))

  const child = spawn(exe, [
    '--headless=new',
    ...(disableGpu ? ['--disable-gpu'] : []),
    '--no-first-run',
    '--no-default-browser-check',
    // 万一 Edge 的启动器把 headless 丢了，窗口也别出现在屏幕里
    '--window-position=-32000,-32000',
    '--window-size=800,600',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    ...args,
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true })

  const deadline = Date.now() + connectTimeout
  let up = false
  while (Date.now() < deadline) {
    if (await devtoolsReady(port)) { up = true; break }
    await sleep(120)
  }
  if (!up) {
    await killProfile(profile)
    throw new Error(`浏览器 DevTools 端口 ${port} 在 ${connectTimeout}ms 内没起来（Edge: ${exe}）`)
  }

  const browser = await puppeteer.connect({
    browserURL: `http://127.0.0.1:${port}`,
    defaultViewport,
  })

  // 让 close() 同时把 fork 出去的浏览器清掉，避免残留上百个 msedge 进程
  const origClose = browser.close.bind(browser)
  browser.close = async () => {
    try { await origClose() } catch { /* 已断开 */ }
    try { child.kill() } catch { /* 启动器早就退了 */ }
    await killProfile(profile)
    if (!userDataDir) { try { rmSync(profile, { recursive: true, force: true }) } catch {} }
  }

  return browser
}

export default launchBrowser
