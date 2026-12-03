# verify-zip.ps1 — prove the distributable contains the source and no secrets.
param([string]$Zip)

Add-Type -AssemblyName System.IO.Compression.FileSystem

if (-not (Test-Path $Zip)) { Write-Output "MISSING: $Zip"; exit 1 }

$full = (Resolve-Path $Zip).Path
$z = [System.IO.Compression.ZipFile]::OpenRead($full)

$leaks = @($z.Entries | Where-Object {
    $_.FullName -match 'node_modules' -or
    $_.FullName -match '\.git/' -or
    $_.FullName -match '\.dev\.vars$' -or
    $_.FullName -match '\.env\.local$' -or
    $_.FullName -match '/\.env$'
  })

$hasSync = @($z.Entries | Where-Object { $_.FullName -match 'services/api/src/routes/sync\.ts' }).Count
$hasRls = @($z.Entries | Where-Object { $_.FullName -match 'supabase/tests/api_rls\.sql' }).Count
$hasHand = @($z.Entries | Where-Object { $_.FullName -match 'handoff/' }).Count
$hasEx = @($z.Entries | Where-Object { $_.FullName -match '\.dev\.vars\.example' }).Count

Write-Output ("zip        : " + $full)
Write-Output ("size       : " + [math]::Round((Get-Item $full).Length / 1MB, 2) + " MB")
Write-Output ("entries    : " + $z.Entries.Count)
Write-Output ("leaks      : " + $leaks.Count)
if ($leaks.Count -gt 0) { $leaks | ForEach-Object { Write-Output ("  LEAK " + $_.FullName) } }
Write-Output ("sync.ts    : " + $hasSync)
Write-Output ("api_rls.sql: " + $hasRls)
Write-Output ("handoff/   : " + $hasHand)
Write-Output ("dev example: " + $hasEx)

$z.Dispose()

if ($leaks.Count -gt 0 -or $hasSync -eq 0 -or $hasRls -eq 0) { exit 1 }
Write-Output "ZIP OK"
