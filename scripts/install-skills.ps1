# Install skill folders from cloned repositories into the local skills dir.
# This is the fallback used when `npx skills add <github-url>` hangs: the CLI
# clones the repo itself and copies each .claude/skills/* folder, so doing the
# same manually is equivalent (the SKILL.md files are plain Markdown).
$ErrorActionPreference = 'Continue'
$dest = Join-Path $env:USERPROFILE '.claude\skills'
New-Item -ItemType Directory -Force -Path $dest | Out-Null

$repos = @(
  @{ name = 'anthropics';  url = 'https://github.com/anthropics/skills.git' },
  @{ name = 'agent-skills'; url = 'https://github.com/addyosmani/agent-skills.git' },
  @{ name = 'llm-council'; url = 'https://github.com/aiwithremy/claude-skills-llm-council.git' },
  @{ name = 'headroom';    url = 'https://github.com/headroomlabs-ai/headroom.git' }
)

$env:GIT_TERMINAL_PROMPT = '0'
$base = Join-Path $env:TEMP 'skills-src'
New-Item -ItemType Directory -Force -Path $base | Out-Null

foreach ($r in $repos) {
  $path = Join-Path $base $r.name
  if (-not (Test-Path $path)) {
    Write-Output "cloning $($r.name)…"
    git clone --depth 1 $r.url $path 2>&1 | Select-Object -First 2 | Out-Null
  }
  if (-not (Test-Path $path)) { Write-Output "  MISSING after clone: $($r.name)"; continue }

  # Skills may live at .claude/skills/* or directly at skills/* or the repo root.
  $candidateRoots = @(
    (Join-Path $path '.claude\skills'),
    (Join-Path $path 'skills')
  )
  $found = 0
  foreach ($root in $candidateRoots) {
    if (-not (Test-Path $root)) { continue }
    Get-ChildItem $root -Directory | ForEach-Object {
      if (Test-Path (Join-Path $_.FullName 'SKILL.md')) {
        $target = Join-Path $dest $_.Name
        if (-not (Test-Path $target)) { Copy-Item -Recurse -Force $_.FullName $target }
        Write-Output "  installed: $($_.Name)"
        $found++
      }
    }
  }
  # A single-skill repo keeps SKILL.md at its root.
  if ($found -eq 0 -and (Test-Path (Join-Path $path 'SKILL.md'))) {
    $target = Join-Path $dest $r.name
    if (-not (Test-Path $target)) { Copy-Item -Recurse -Force $path $target }
    Write-Output "  installed (root): $($r.name)"
  }
  if ($found -eq 0 -and -not (Test-Path (Join-Path $path 'SKILL.md'))) {
    Write-Output "  no SKILL.md found in $($r.name)"
  }
}

Write-Output ''
Write-Output 'Installed skills:'
Get-ChildItem $dest -Directory | Select-Object -ExpandProperty Name
