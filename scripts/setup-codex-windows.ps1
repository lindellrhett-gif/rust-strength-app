# One-time setup for running Codex PR reviews on a Windows PC.
# Run in PowerShell (not as admin):  powershell -ExecutionPolicy Bypass -File setup-codex-windows.ps1
# Safe to run again; each step skips what is already done.

param(
  [string]$RepoDir = "$env:USERPROFILE\Projects\rust-strength-app",
  [string]$RepoUrl = "https://github.com/lindellrhett-gif/rust-strength-app.git"
)
# Not 'Stop': Windows PowerShell 5.1 turns native stderr into errors under it. Exit codes are checked instead.
$ErrorActionPreference = 'Continue'

function Step($msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }
# Add directories that installers registered, keeping this shell's own PATH (portable Git, nvm) first.
function Refresh-Path {
  $have = @($env:Path -split ';' | Where-Object { $_ })
  $registered = @(([Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
    [Environment]::GetEnvironmentVariable('Path', 'User')) -split ';' | Where-Object { $_ })
  $env:Path = (@($have) + @($registered | Where-Object { $have -notcontains $_ })) -join ';'
}
function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }

Step 'Git and Node.js'
foreach ($pkg in @(@{ cmd = 'git'; id = 'Git.Git' }, @{ cmd = 'node'; id = 'OpenJS.NodeJS.LTS' })) {
  if (Have $pkg.cmd) { Write-Host "$($pkg.cmd) already installed" }
  else {
    winget install --id $pkg.id -e --silent --accept-source-agreements --accept-package-agreements
    if ($LASTEXITCODE -ne 0) { throw "winget could not install $($pkg.id)" }
    Refresh-Path
  }
}

Step 'Codex CLI'
npm install -g @openai/codex@latest
if ($LASTEXITCODE -ne 0) { throw 'npm could not install @openai/codex' }
Refresh-Path
# Run Codex through npm's launcher by full path, so a global prefix that isn't on PATH still works.
$npmPrefix = npm prefix -g
if ($LASTEXITCODE -ne 0 -or -not $npmPrefix) { throw 'npm prefix -g failed' }
$npmPrefix = "$npmPrefix".Trim()
$codexJs = Join-Path $npmPrefix 'node_modules\@openai\codex\bin\codex.js'
if (-not (Test-Path $codexJs)) { throw "Codex launcher not found at $codexJs" }
function Invoke-Codex { & node $codexJs @args }

Step "Clone rust-strength-app into $RepoDir"
if (Test-Path (Join-Path $RepoDir '.git')) {
  git -C $RepoDir fetch origin
  if ($LASTEXITCODE -ne 0) { throw 'git fetch failed' }
  Write-Host 'Already cloned; fetched origin'
} else {
  New-Item -ItemType Directory -Force -Path (Split-Path $RepoDir) | Out-Null
  # Git Credential Manager opens a browser to sign in to GitHub the first time.
  git clone $RepoUrl $RepoDir
  if ($LASTEXITCODE -ne 0) { throw 'git clone failed' }
}
git -C $RepoDir config user.name 'Rhett Lindell'
git -C $RepoDir config user.email 'lindellrhett@gmail.com'

Step 'Project dependencies'
# The marker is written only after npm ci succeeds, so an interrupted install is retried.
$depsMarker = Join-Path $RepoDir 'node_modules\.codex-setup-complete'
if (Test-Path $depsMarker) { Write-Host 'node_modules already installed' }
else {
  Push-Location $RepoDir
  npm ci
  $ciExit = $LASTEXITCODE
  Pop-Location
  if ($ciExit -ne 0) { throw 'npm ci failed' }
  Set-Content -Path $depsMarker -Value (Get-Date -Format o)
}

Step 'Keep the PC awake on power'
$powerFailed = @()
foreach ($p in @(
  @('/change', 'standby-timeout-ac', '0'),
  @('/change', 'hibernate-timeout-ac', '0'),
  # Closing the lid while plugged in does nothing (instead of sleeping).
  @('/setacvalueindex', 'SCHEME_CURRENT', 'SUB_BUTTONS', 'LIDACTION', '0'),
  @('/setactive', 'SCHEME_CURRENT')
)) {
  powercfg @p
  if ($LASTEXITCODE -ne 0) { $powerFailed += "powercfg $($p -join ' ')" }
}
if ($powerFailed.Count) {
  Write-Warning "These power settings failed (a Windows policy may block them), so the PC may still sleep: $($powerFailed -join '; ')"
} else {
  Write-Host 'Sleep and hibernate are off while plugged in; lid close does nothing on AC power.'
}

Step 'Codex sign-in'
Invoke-Codex login status *> $null
if ($LASTEXITCODE -eq 0) { Write-Host 'Codex is already signed in' }
else {
  Write-Host 'A browser window opens: sign in with your ChatGPT account.'
  Write-Host "(Not at this PC? Press Ctrl+C and run: node `"$codexJs`" login --device-auth)"
  Invoke-Codex login
}
Invoke-Codex login status
if ($LASTEXITCODE -ne 0) { throw 'Codex is not signed in' }

Write-Host "`nDone. Next: in the Claude app, add $RepoDir as a Remote Control folder." -ForegroundColor Green
