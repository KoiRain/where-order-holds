// 清理「残留的游戏窗口」——任何标题里带《存序无终》的浏览器窗口，以及无头浏览器残留进程。
//
// 为什么会跑出窗口：puppeteer.launch 在本机恒失败（Edge 启动器 fork 后父进程 exit 0），
// 失败路径上仍然把页面开起来了，而 --headless 在 fork 出去的那次启动里丢了 —— 于是桌面上
// 多出一个标题是「存序无终 —— T9.x.x」的真窗口，控制进程已经死了，关都关不掉。
// 现在所有脚本必须走 browser.mjs（自己 spawn + --headless=new），这类窗口不该再出现；
// 这个脚本是兜底闸门，verify.mjs 前后各跑一次。
//
// 用法：node scripts/cleanup-browsers.mjs [--quiet]

import { execFileSync } from 'node:child_process'

const PS = String.raw`
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class Win {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLengthW(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
}
"@
$hits = @()
$cb = [Win+EnumProc]{
  param($h, $l)
  $len = [Win]::GetWindowTextLengthW($h)
  if ($len -gt 0) {
    $sb = New-Object System.Text.StringBuilder ($len + 2)
    [void][Win]::GetWindowTextW($h, $sb, $sb.Capacity)
    $t = $sb.ToString()
    # 只认「裸页面标题」的孤儿窗口：真正的 Edge 用户窗口尾巴一定带
    # ' - 个人 - Microsoft Edge' 或多标签的 '和另外 N 个页面'，一律放过。
    if ($t -like '存序无终 —— 塔防 T9*' -and $t -notlike '*和另外*' -and $t -notlike '*Microsoft Edge*' -and $t -notlike '*- 个人*') {
      $procId = 0
      [void][Win]::GetWindowThreadProcessId($h, [ref]$procId)
      $script:hits += [pscustomobject]@{ pid = $procId; title = $t; visible = [Win]::IsWindowVisible($h) }
    }
  }
  return $true
}
[void][Win]::EnumWindows($cb, [IntPtr]::Zero)
$hits | ConvertTo-Json -Compress
`

export function killGameWindows() {
  let out = ''
  try {
    out = execFileSync('powershell.exe', ['-NoProfile', '-Command', PS], {
      encoding: 'utf8', timeout: 30000,
    }).trim()
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 200), killed: [] }
  }
  if (!out) return { ok: true, killed: [] }

  let rows = []
  try {
    const d = JSON.parse(out)
    rows = Array.isArray(d) ? d : [d]
  } catch {
    return { ok: false, error: '窗口列表解析失败', killed: [] }
  }

  const pids = [...new Set(rows.map((r) => r.pid).filter((p) => p > 4))]
  for (const pid of pids) {
    try {
      execFileSync('powershell.exe',
        ['-NoProfile', '-Command', `Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue`],
        { timeout: 15000 })
    } catch { /* 已经退了 */ }
  }
  return { ok: true, killed: pids, windows: rows.map((r) => r.title) }
}

// 顺便扫掉无头残留（只匹配 --headless，不碰用户自己的浏览器）
export function killHeadless() {
  const ps = String.raw`
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
$p = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like '*--headless*' }
$p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
@($p).Count
`
  try {
    const n = execFileSync('powershell.exe', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 30000 }).trim()
    return { ok: true, count: Number(n) || 0 }
  } catch (e) {
    return { ok: false, error: String(e.message).slice(0, 200) }
  }
}

const isMain = process.argv[1] && process.argv[1].endsWith('cleanup-browsers.mjs')
if (isMain) {
  const quiet = process.argv.includes('--quiet')
  const w = killGameWindows()
  const h = killHeadless()
  if (!quiet) {
    if (w.killed?.length) {
      console.log(`关掉游戏窗口 ${w.killed.length} 个：`)
      w.windows.forEach((t) => console.log('  ·', t))
    } else {
      console.log('没有残留的游戏窗口。')
    }
    console.log(`清掉无头残留进程：${h.count ?? 0} 个`)
  }
}
