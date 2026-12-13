param(
  [switch]$SimulateNoNode,   # 自测：当作这台机器没有 Node
  [switch]$DryRun            # 自测：只打印，不真的开浏览器
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $base

# 拿不到运行环境时，直接用包里的单文件版：不需要 Node、不需要联网，存档在浏览器里。
function Find-OfflineBundle {
  $bundles = @(Get-ChildItem -LiteralPath $base -Filter '*.html' -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like '存序无终*' } | Sort-Object Name -Descending)
  if ($bundles.Count -gt 0) { return $bundles[0] }
  return $null
}

function Open-OfflineBundle([string]$Reason) {
  $bundle = Find-OfflineBundle
  Write-Host ''
  Write-Host '本地服务版需要 Node.js 20+，这台机器现在找不到。' -ForegroundColor Yellow
  if ($Reason) { Write-Host "原因：$Reason" -ForegroundColor DarkGray }
  Write-Host ''
  Write-Host '三条出路，任选一条：' -ForegroundColor Cyan
  Write-Host '  1) 装 Node.js 20 以上（https://nodejs.org/zh-cn/download），装完重开本文件；'
  Write-Host '  2) 把 node.exe 放到本文件夹里（或让它出现在系统 PATH），20 以上；'
  Write-Host '  3) 直接用单文件版：不需要环境、不需要联网，进度存在浏览器里。'
  if ($bundle) {
    Write-Host ''
    Write-Host "已用单文件版启动：$($bundle.Name)" -ForegroundColor Green
    if (-not $DryRun) { Start-Process -FilePath $bundle.FullName }
  } else {
    Write-Host ''
    Write-Host '这个文件夹里没有单文件版。把 存序无终-<版本>.html 和它放在一起，就能离线玩。' -ForegroundColor Yellow
  }
  Write-Host ''
}

function Get-CompatibleNodeVersion([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $null }
  try {
    $result = (& $Path --version 2>$null | Select-Object -First 1)
    if ($result -match '^v(\d+)\.') {
      $major = [int]$Matches[1]
      if ($major -ge 20) { return $result }
    }
  } catch { }
  return $null
}

function Get-WindowsNodeArchitecture {
  try {
    $architecture = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
    if ($architecture -eq 'arm64') { return 'arm64' }
    if ($architecture -eq 'x64') { return 'x64' }
  } catch { }
  $architecture = $env:PROCESSOR_ARCHITEW6432
  if (-not $architecture) { $architecture = $env:PROCESSOR_ARCHITECTURE }
  if ($architecture -match 'ARM64') { return 'arm64' }
  if ($architecture -match 'AMD64|IA64') { return 'x64' }
  throw 'Automatic runtime setup supports 64-bit Windows only.'
}

function Find-CachedNode([string]$Root, [string]$Architecture) {
  if (-not (Test-Path -LiteralPath $Root -PathType Container)) { return $null }
  $folders = Get-ChildItem -LiteralPath $Root -Directory -Filter "node-v*-win-$Architecture" |
    Where-Object { $_.Name -match "^node-v\d+\.\d+\.\d+-win-$Architecture$" } |
    Sort-Object { [version](($_.Name -replace '^node-v', '') -replace "-win-$Architecture$", '') } -Descending
  foreach ($folder in $folders) {
    $candidate = Join-Path $folder.FullName 'node.exe'
    if (Get-CompatibleNodeVersion $candidate) { return $candidate }
  }
  return $null
}

function Open-InstallLock([string]$Path) {
  # Only one launcher downloads this architecture. Leave the empty lock file in place
  # and release its handle on exit (also released if the PowerShell process is killed).
  $timer = [Diagnostics.Stopwatch]::StartNew()
  while ($true) {
    try { return [IO.File]::Open($Path, 'OpenOrCreate', 'ReadWrite', 'None') }
    catch [IO.IOException] {
      $code = $_.Exception.HResult -band 0xffff
      if ($code -notin 32, 33 -or $timer.Elapsed.TotalSeconds -ge 420) { throw }
      Start-Sleep -Milliseconds 250
    }
  }
}

function Install-CachedNode([string]$Root, [string]$Architecture) {
  [IO.Directory]::CreateDirectory($Root) | Out-Null
  $lock = Open-InstallLock (Join-Path $Root "install-$Architecture.lock")
  try {
    $cached = Find-CachedNode $Root $Architecture
    if ($cached) { return $cached }

    # 下载源：默认官方；旁边放一行 node-mirror.txt（或设 CUNXU_NODE_MIRROR）就用镜像。
    # 校验仍走同一来源的 SHASUMS256.txt，并在输出里写明用的是哪个源。
    $distBase = $env:CUNXU_NODE_MIRROR
    if (-not $distBase) {
      $mirrorFile = Join-Path $base 'node-mirror.txt'
      if (Test-Path -LiteralPath $mirrorFile -PathType Leaf) {
        $distBase = (Get-Content -LiteralPath $mirrorFile -TotalCount 1).Trim()
      }
    }
    if (-not $distBase) { $distBase = 'https://nodejs.org/dist' }
    $distBase = $distBase.TrimEnd('/')
    Write-Host "没有找到 Node.js 20+ 运行环境，正在下载 Windows $Architecture 版…" -ForegroundColor Cyan
    Write-Host "下载源：$distBase" -ForegroundColor DarkGray
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $index = Invoke-RestMethod -Uri "$distBase/index.json" -TimeoutSec 60
    $release = $index |
      Where-Object { $_.lts -and $_.version -match '^v\d+\.\d+\.\d+$' -and ($_.files -contains "win-$Architecture-zip") } |
      Sort-Object { [version]($_.version.TrimStart('v')) } -Descending |
      Select-Object -First 1
    if (-not $release) { throw "下载源里没有 Windows $Architecture 的 LTS 包（$distBase）" }

    $folderName = "node-$($release.version)-win-$Architecture"
    $archiveName = "$folderName.zip"
    $releaseUrl = "$distBase/$($release.version)"
    $tempRoot = [IO.Path]::GetFullPath((Join-Path $Root ('download-' + [guid]::NewGuid().ToString('N'))))
    $rootPrefix = [IO.Path]::GetFullPath($Root).TrimEnd('\') + '\'
    if (-not $tempRoot.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid runtime staging path.' }
    [IO.Directory]::CreateDirectory($tempRoot) | Out-Null
    $archivePath = Join-Path $tempRoot $archiveName
    $checksumsPath = Join-Path $tempRoot 'SHASUMS256.txt'
    try {
      Invoke-WebRequest -Uri "$releaseUrl/$archiveName" -OutFile $archivePath -UseBasicParsing -TimeoutSec 180
      Invoke-WebRequest -Uri "$releaseUrl/SHASUMS256.txt" -OutFile $checksumsPath -UseBasicParsing -TimeoutSec 60
      $checksumLine = Get-Content -LiteralPath $checksumsPath | Where-Object { $_ -match "^([0-9a-fA-F]{64})\s+$([regex]::Escape($archiveName))$" } | Select-Object -First 1
      if (-not $checksumLine) { throw "The official checksum list does not contain $archiveName." }
      $expectedHash = [regex]::Match($checksumLine, '^([0-9a-fA-F]{64})').Groups[1].Value
      $actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash
      if ($actualHash -ne $expectedHash) { throw 'The Node.js archive SHA-256 checksum does not match.' }

      # The server needs only node.exe, not npm or the rest of the distribution.
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $temporaryNode = Join-Path $tempRoot 'node.exe'
      $zip = [IO.Compression.ZipFile]::OpenRead($archivePath)
      try {
        $entry = $zip.GetEntry("$folderName/node.exe")
        if (-not $entry) { throw 'The downloaded archive did not contain node.exe.' }
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $temporaryNode)
      } finally { $zip.Dispose() }
      if (-not (Get-CompatibleNodeVersion $temporaryNode)) { throw 'The downloaded Node.js runtime failed its version check.' }
      $target = Join-Path $Root $folderName
      [IO.Directory]::CreateDirectory($target) | Out-Null
      $installedNode = Join-Path $target 'node.exe'
      Move-Item -LiteralPath $temporaryNode -Destination $installedNode -Force
      Write-Host "Installed $($release.version) in the shared runtime cache: $target" -ForegroundColor Green
      return $installedNode
    } finally {
      # Staging only contains files written above; no recursive removal is needed.
      foreach ($file in $archivePath, $checksumsPath, (Join-Path $tempRoot 'node.exe')) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
      }
      Remove-Item -LiteralPath $tempRoot -Force
    }
  } finally { $lock.Dispose() }
}

$nodePath = Join-Path $base 'node.exe'
if (-not (Get-CompatibleNodeVersion $nodePath)) {
  $nodePath = $null
  $systemNode = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue
  if ($systemNode -and (Get-CompatibleNodeVersion $systemNode.Source)) {
    $nodePath = $systemNode.Source
  }
}

# 自测：直接当作"这台机器没有 Node、也下不下来"，走离线兜底
if ($SimulateNoNode) { Open-OfflineBundle '（自测）按没有 Node 处理'; exit 0 }

if (-not $nodePath) {
  $architecture = Get-WindowsNodeArchitecture
  # Keep older portable copies working, but do not download another full runtime beside every release.
  $nodePath = Find-CachedNode (Join-Path $base '.runtime') $architecture
  if (-not $nodePath) {
    $appData = [Environment]::GetFolderPath('LocalApplicationData')
    if (-not $appData) { throw 'Unable to locate the local Windows user cache.' }
    $sharedRoot = Join-Path $appData 'WhereOrderHolds\runtime'
    $nodePath = Find-CachedNode $sharedRoot $architecture
    if (-not $nodePath) {
      try {
        $nodePath = Install-CachedNode $sharedRoot $architecture
      } catch {
        # 下不下来（没网 / 被墙 / 代理）就退回单文件版，不让黑框只留一行英文报错
        Open-OfflineBundle "下载运行环境失败：$($_.Exception.Message)"
        exit 0
      }
    }
  }
}

$version = Get-CompatibleNodeVersion $nodePath
if (-not $version) { Open-OfflineBundle '找不到可用的 Node.js 20+' ; exit 0 }
Write-Host "启动中（Node.js $version）…" -ForegroundColor Cyan
& $nodePath (Join-Path $base 'serve-local.mjs')
exit $LASTEXITCODE
