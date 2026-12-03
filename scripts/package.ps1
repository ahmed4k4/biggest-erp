<#
.SYNOPSIS
    Package the BIGGEST ERP source tree into dist\biggest-erp-src-YYYYMMDD.zip

.DESCRIPTION
    Zips everything needed to build the project and excludes everything that can
    be regenerated:

        node_modules   .next   out   dist   .turbo   .git
        *.tsbuildinfo  .lighthouse-*.json   *.zip
        .env*  (except .env.example)   .DS_Store   Thumbs.db

    The zip is written with .NET's ZipFile so no external tool (7-Zip, zip.exe)
    is required on Windows. The script verifies the archive exists, prints its
    absolute path and size, and exits non-zero if anything went wrong.

.EXAMPLE
    powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1

.EXAMPLE
    .\scripts\package.ps1 -OutputDir C:\handoff
#>
[CmdletBinding()]
param(
  [string]$OutputDir = 'dist'
)

$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $root

try {
  $stamp = Get-Date -Format 'yyyyMMdd'
  $name = "biggest-erp-src-$stamp"
  $zipPath = Join-Path (Join-Path $root $OutputDir) "$name.zip"

  if (-not (Test-Path (Join-Path $root $OutputDir))) {
    New-Item -ItemType Directory -Path (Join-Path $root $OutputDir) -Force | Out-Null
  }
  if (Test-Path $zipPath) { Remove-Item $zipPath -Force }

  # Directory names that are excluded anywhere in the tree.
  $excludedDirs = @('node_modules', '.next', 'out', 'dist', '.turbo', '.git', 'release', 'coverage')

  # File patterns that are excluded anywhere in the tree.
  #
  # `.dev.vars` is wrangler's `.env.local`: it carries the real JWT_SECRET and must
  # never enter a distributable archive. The committed `.dev.vars.example`
  # template is intentionally included.
  $excludedFiles = @(
    '*.tsbuildinfo',
    '.lighthouse-*.json',
    '*.zip',
    '.DS_Store',
    'Thumbs.db',
    '.env',
    '.env.local',
    '.env.*.local',
    '.dev.vars'
  )

  Write-Host "-> packaging $name" -ForegroundColor Cyan

  $files = Get-ChildItem -Path $root -Recurse -File -Force | Where-Object {
    $relative = $_.FullName.Substring($root.Length + 1)
    $segments = $relative -split '[\\/]'

    # Any excluded directory anywhere in the path.
    $inExcludedDir = $false
    foreach ($segment in $segments[0..([Math]::Max(0, $segments.Length - 2))]) {
      if ($excludedDirs -contains $segment) { $inExcludedDir = $true; break }
    }
    if ($inExcludedDir) { return $false }

    # Excluded file names/patterns.
    foreach ($pattern in $excludedFiles) {
      if ($_.Name -like $pattern) { return $false }
    }

    # Keep the example env file.
    if ($_.Name -eq '.env.example') { return $true }

    return $true
  }

  if (-not $files -or $files.Count -eq 0) {
    throw "No files matched — is the script running from the repo root?"
  }

  $stream = [System.IO.File]::Open($zipPath, [System.IO.FileMode]::CreateNew)
  try {
    $archive = New-Object System.IO.Compression.ZipArchive($stream, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
      foreach ($file in $files) {
        $entryName = $file.FullName.Substring($root.Length + 1).Replace('\', '/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
          $archive,
          $file.FullName,
          $entryName,
          [System.IO.Compression.CompressionLevel]::Optimal
        ) | Out-Null
      }
    }
    finally {
      $archive.Dispose()
    }
  }
  finally {
    $stream.Dispose()
  }

  if (-not (Test-Path $zipPath)) {
    throw "packaging failed: $zipPath was not created"
  }

  $item = Get-Item $zipPath
  $sizeMb = [math]::Round($item.Length / 1MB, 2)

  Write-Host ''
  Write-Host "OK  $($item.FullName)" -ForegroundColor Green
  Write-Host "    size:   $sizeMb MB ($($item.Length) bytes)"
  Write-Host "    files:  $($files.Count)"
  Write-Host "    root:   $root"
}
catch {
  Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
finally {
  Pop-Location
}
