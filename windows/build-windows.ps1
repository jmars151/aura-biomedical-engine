<#
  Builds the Microsoft Store MSIX for AURA Biomedical.

  .\windows\build-windows.ps1 -IdentityName <Partner Center Package/Identity/Name> `
      -Publisher "CN=<Partner Center Publisher>" -PublisherDisplayName "<Publisher display name>"

  Store upload: leave the package unsigned (Partner Center signs it).
  Local test install: add -TestCertThumbprint <thumbprint of a code-signing cert in
  CurrentUser\My whose subject equals -Publisher>; the cert itself is never committed.
#>
param(
  [string]$IdentityName = "RedPlanetApps.AURABiomedical3DProteins",
  [string]$Publisher = "CN=A6370C4E-5BF5-4BA7-8A3B-843F8852CBDC",
  [string]$PublisherDisplayName = "Red Planet Apps",
  [string]$Version = "1.2.3.0",
  [string]$TestCertThumbprint = "",
  [string]$Dotnet = "dotnet",
  [string]$SdkBin = "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64"
)
$ErrorActionPreference = "Stop"
$repo = Split-Path $PSScriptRoot -Parent
$staging = Join-Path $PSScriptRoot "staging"
$layout = Join-Path $staging "layout"
$web = Join-Path $staging "web"
$outDir = Join-Path $PSScriptRoot "packages"
Push-Location $repo
try {
  if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
  New-Item -ItemType Directory -Force $layout, $outDir | Out-Null

  Write-Host "== Web build (VITE_TARGET=windows)"
  if (-not (Test-Path node_modules)) { npm ci; if ($LASTEXITCODE) { throw "npm ci failed" } }
  $env:VITE_TARGET = "windows"
  npx vite build --outDir $web --emptyOutDir
  if ($LASTEXITCODE) { throw "vite build failed" }
  Remove-Item Env:VITE_TARGET
  node windows/prepare-web.mjs $web
  if ($LASTEXITCODE) { throw "prepare-web failed" }

  Write-Host "== Host build"
  & $Dotnet publish windows/AuraHost/AuraHost.csproj -c Release -o (Join-Path $staging "host") --nologo
  if ($LASTEXITCODE) { throw "dotnet publish failed" }
  Copy-Item (Join-Path $staging "host\*") $layout -Recurse
  Get-ChildItem $layout -Include *.pdb,*.xml,Microsoft.Web.WebView2.Wpf.dll -Recurse | Remove-Item -Force
  if (Test-Path (Join-Path $layout "WebView2Loader.dll")) { Remove-Item (Join-Path $layout "runtimes") -Recurse -Force -ErrorAction SilentlyContinue }
  Copy-Item $web (Join-Path $layout "web") -Recurse
  Copy-Item (Join-Path $PSScriptRoot "Package\Assets") (Join-Path $layout "Assets") -Recurse

  $manifest = Get-Content (Join-Path $PSScriptRoot "Package\AppxManifest.template.xml") -Raw
  $manifest = $manifest.Replace("__IDENTITY_NAME__", $IdentityName).Replace("__PUBLISHER__", [Security.SecurityElement]::Escape($Publisher)).Replace("__PUBLISHER_DISPLAY_NAME__", [Security.SecurityElement]::Escape($PublisherDisplayName)).Replace("__VERSION__", $Version)
  Set-Content -Path (Join-Path $layout "AppxManifest.xml") -Value $manifest -Encoding UTF8

  Write-Host "== resources.pri"
  $priConfig = Join-Path $staging "priconfig.xml"
  & "$SdkBin\makepri.exe" createconfig /cf $priConfig /dq en-US /pv 10.0.0 /o | Out-Null
  [xml]$pc = Get-Content $priConfig; $pk = $pc.SelectSingleNode("//packaging"); if ($pk) { [void]$pk.ParentNode.RemoveChild($pk) }; $pc.Save($priConfig)
  & "$SdkBin\makepri.exe" new /pr $layout /cf $priConfig /mn (Join-Path $layout "AppxManifest.xml") /of (Join-Path $layout "resources.pri") /o
  if ($LASTEXITCODE) { throw "makepri failed" }

  Write-Host "== makeappx"
  $msix = Join-Path $outDir ("AURABiomedical_{0}_x64.msix" -f $Version)
  & "$SdkBin\makeappx.exe" pack /d $layout /p $msix /o
  if ($LASTEXITCODE) { throw "makeappx failed" }

  if ($TestCertThumbprint) {
    Write-Host "== signtool (local test signature only)"
    & "$SdkBin\signtool.exe" sign /fd SHA256 /sha1 $TestCertThumbprint /s My $msix
    if ($LASTEXITCODE) { throw "signtool failed" }
  }
  Write-Host "Built $msix"
} finally { Pop-Location }
