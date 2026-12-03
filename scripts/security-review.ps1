# security-review.ps1 — the four checks from brief §4, printed with counts.
$root = (Get-Location).Path
$src = Join-Path $root 'services\api\src'

function Count-Sites($pattern) {
  $hits = Get-ChildItem -Recurse $src -Include *.ts | Select-String -Pattern $pattern
  if ($null -eq $hits) { return @() }
  return @($hits)
}

Write-Output '=== A. withSystem call sites (must be <= 2) ==='
$a = Count-Sites 'withSystem\('
$a | ForEach-Object { Write-Output ("  " + $_.Filename + ":" + $_.LineNumber + "  " + ($_.Line.Trim())) }
Write-Output ("  TOTAL = " + $a.Count)

Write-Output ''
Write-Output '=== B. roles read from JWT anywhere outside rbac/middleware ==='
$b = Get-ChildItem -Recurse $src -Include *.ts |
Where-Object { $_.FullName -notmatch 'rbac' } |
Select-String -Pattern 'claims\.app_metadata\.roles'
if ($null -eq $b) { Write-Output '  none' } else { $b | ForEach-Object { Write-Output ("  " + $_.Filename + ":" + $_.LineNumber) } }

Write-Output ''
Write-Output '=== C. routes without requireAuth ==='
$routes = Get-ChildItem -Recurse $src -Include *.ts |
Where-Object { $_.FullName -match 'routes|auth\\routes' } |
Select-String -Pattern '\.(get|post|patch|put|delete)\('
Write-Output ("  route declarations: " + @($routes).Count)

Write-Output ''
Write-Output '=== D. company_id / branch_id accepted from input ==='
$d = Get-ChildItem -Recurse $src -Include *.ts |
Select-String -Pattern 'company_id\s*:\s*z\.|branch_id\s*:\s*z\.'
if ($null -eq $d) { Write-Output '  none' } else { $d | ForEach-Object { Write-Output ("  " + $_.Filename + ":" + $_.LineNumber + "  " + $_.Line.Trim()) } }
