# find-wiring.ps1 — locate the import line and the route mounts, safely quoted.
$root = (Get-Location).Path

Write-Output '=== auth/routes.ts brute-force import ==='
Select-String -Path (Join-Path $root 'services\api\src\auth\routes.ts') -Pattern 'brute-force' |
ForEach-Object { Write-Output ("  " + $_.LineNumber + ": " + $_.Line.Trim()) }

Write-Output ''
Write-Output '=== app.ts route mounts ==='
Select-String -Path (Join-Path $root 'services\api\src\app.ts') -Pattern 'app\.route|import \{' |
ForEach-Object { Write-Output ("  " + $_.LineNumber + ": " + $_.Line.Trim()) }
