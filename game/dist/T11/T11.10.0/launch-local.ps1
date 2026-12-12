$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $base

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

    Write-Host "No Node.js 20+ runtime found. Downloading the official Windows $Architecture LTS runtime..." -ForegroundColor Cyan
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $index = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 60
    $release = $index |
      Where-Object { $_.lts -and $_.version -match '^v\d+\.\d+\.\d+$' -and ($_.files -contains "win-$Architecture-zip") } |
      Sort-Object { [version]($_.version.TrimStart('v')) } -Descending |
      Select-Object -First 1
    if (-not $release) { throw "Node.js has no LTS Windows $Architecture archive in its official release index." }

    $folderName = "node-$($release.version)-win-$Architecture"
    $archiveName = "$folderName.zip"
    $releaseUrl = "https://nodejs.org/dist/$($release.version)"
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

if (-not $nodePath) {
  $architecture = Get-WindowsNodeArchitecture
  # Keep older portable copies working, but do not download another full runtime beside every release.
  $nodePath = Find-CachedNode (Join-Path $base '.runtime') $architecture
  if (-not $nodePath) {
    $appData = [Environment]::GetFolderPath('LocalApplicationData')
    if (-not $appData) { throw 'Unable to locate the local Windows user cache.' }
    $sharedRoot = Join-Path $appData 'WhereOrderHolds\runtime'
    $nodePath = Find-CachedNode $sharedRoot $architecture
    if (-not $nodePath) { $nodePath = Install-CachedNode $sharedRoot $architecture }
  }
}

$version = Get-CompatibleNodeVersion $nodePath
if (-not $version) { throw 'No compatible Node.js 20+ runtime is available.' }
Write-Host "Starting game with Node.js $version..."
& $nodePath (Join-Path $base 'serve-local.mjs')
exit $LASTEXITCODE
