<#
  Microsoft Store MSIX for AURA Biomedical (UNSIGNED: Partner Center signs it). Wraps windows\build-windows.ps1 (web build with
  VITE_TARGET=windows, vendored CDN files via prepare-web.mjs, WebView2 host publish, makepri, makeappx).
  Run from the repo root on the MSI:  powershell -File tools\release-windows.ps1 [-Dotnet <dotnet.exe>] [-RunTests]
  Needs: Node, Windows SDK 10.0.26100, .NET SDK (C:\Users\jmars\aura-msstore\dotnet\dotnet.exe on the MSI), network (prepare-web.mjs downloads two pinned CDN files).
#>
param([string]$Dotnet = "", [switch]$RunTests, [string]$Out = "")
$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
Set-Location $repo
$v = @{}; Get-Content tools\version.env | ForEach-Object { if ($_ -match '^([A-Z_]+)=([0-9.]+)') { $v[$Matches[1]] = $Matches[2] } }
$msix = $v.MSIX_VERSION
if ($msix -notmatch '^\d+\.\d+\.\d+\.0$') { throw "MSIX_VERSION must look like 1.2.3.0: $msix" }
if ((Get-Content windows\build-windows.ps1 -Raw) -notmatch [regex]::Escape("`$Version = `"$msix`"")) { throw "windows\build-windows.ps1 default version != $msix (run tools/set-version.sh)" }
$commit = (git rev-parse --short=7 HEAD).Trim()
$id = "$($v.VERSION_NAME)-vc$($v.VERSION_CODE)-$commit"
if (-not $Out) { $Out = Join-Path $repo "release-out\$id" }
if ((git status --porcelain) -and -not $env:ALLOW_DIRTY) { throw "Working tree not clean; commit first (ALLOW_DIRTY=1 to override)" }
if (-not $Dotnet) { $Dotnet = if (Test-Path "C:\Users\jmars\aura-msstore\dotnet\dotnet.exe") { "C:\Users\jmars\aura-msstore\dotnet\dotnet.exe" } else { "dotnet" } }
New-Item -ItemType Directory -Force "$Out\windows" | Out-Null
if (-not (Test-Path node_modules)) { npm ci --no-audit --no-fund; if ($LASTEXITCODE) { throw "npm ci failed" } }
if ($RunTests) {
  cmd /c "npm test > ""$Out\windows\tests.log"" 2>&1"
  if ($LASTEXITCODE) { throw "tests failed, see $Out\windows\tests.log" }
  Select-String -Path "$Out\windows\tests.log" -Pattern 'Tests +\d|Test Files' | ForEach-Object { $_.Line }
}
& "$repo\windows\build-windows.ps1" -Dotnet $Dotnet -Version $msix
if ($LASTEXITCODE) { throw "build-windows failed" }
$pkg = Get-ChildItem "$repo\windows\packages\*_${msix}_x64.msix" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Copy-Item $pkg.FullName "$Out\windows\" -Force
$dest = Join-Path "$Out\windows" $pkg.Name
$sha = [Security.Cryptography.SHA256]::Create(); $fs = [IO.File]::OpenRead($dest); try { $h = ([BitConverter]::ToString($sha.ComputeHash($fs)) -replace "-","").ToLower() } finally { $fs.Dispose() }
"$h  $($pkg.Name)" | Set-Content "$Out\windows\SHA256SUMS.txt"
Write-Host "windows: MSIX ready (unsigned, not uploaded): $dest  sha256 $h"
