# Starts Parse Mirror on this pc (called by "Start Parse Mirror.bat" in the package from
# scripts/package-windows.mjs). First time: installs Node.js if it's missing, asks for the
# Warcraft Logs key and v2 client, installs and builds. After that it just starts the server and opens the page.
# The key and client are also saved in %APPDATA%\ParseMirror, so they survive an update.
$ErrorActionPreference = 'Stop'
$app = Split-Path -Parent $PSScriptRoot
Set-Location $app
$saved = Join-Path $env:APPDATA 'ParseMirror\.env'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Fail($text) {
  Say ''
  Say $text 'Red'
  Say ''
  Read-Host 'Press Enter to close'
  exit 1
}
function NodeVersion {
  try { return [version]((& node -v) -replace '^v', '') } catch { return $null }
}
# Whether Warcraft Logs gives a token for this v2 client (the server fetches it the same way, server/wcl/v2.ts).
function TestClient($id, $secret) {
  try {
    $basic = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("${id}:${secret}"))
    Invoke-RestMethod 'https://classic.warcraftlogs.com/oauth/token' -Method Post -Headers @{ Authorization = "Basic $basic" } -Body @{ grant_type = 'client_credentials' } -TimeoutSec 30 | Out-Null
    return $true
  } catch { return $false }
}
function RefreshPath {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}

Say 'Parse Mirror' 'Cyan'
Say ''

# 1. Node.js 22.9 or newer.
$need = [version]'22.9.0'
$node = NodeVersion
if (-not $node -or $node -lt $need) {
  Say "Parse Mirror needs Node.js (free). $(if ($node) { "You have version $node, which is too old." } else { 'It isn''t installed.' })" 'Yellow'
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    $ok = Read-Host 'Install it now? Windows may ask for permission. (Y/n)'
    if ($ok -match '^[nN]') { Fail 'Install Node.js (LTS) from https://nodejs.org and start again.' }
    winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
    RefreshPath
    $node = NodeVersion
  }
  if (-not $node -or $node -lt $need) {
    Start-Process 'https://nodejs.org'
    Fail 'Install Node.js (the "LTS" button) from the page that just opened, and start Parse Mirror again.'
  }
  Say "Node.js $node is installed." 'Green'
}

# 2. The Warcraft Logs key: from an earlier install, or ask.
if (-not (Test-Path '.env') -and (Test-Path $saved)) { Copy-Item $saved '.env' }
if (-not (Test-Path '.env')) {
  Say ''
  Say 'Parse Mirror fetches logs with your own Warcraft Logs key.' 'Yellow'
  Say 'The page opens now: scroll down to "Web API", type a name (e.g. Parse Mirror) under'
  Say '"V1 Client Name", press Save, and copy "V1 Client Key".'
  Start-Process 'https://forever.warcraftlogs.com/profile'
  do {
    $key = (Read-Host 'Paste the key here (right-click pastes) and press Enter').Trim()
    $valid = $key -match '^[A-Za-z0-9]{32}$'
    if (-not $valid) { Say 'That doesn''t look like a key (32 letters and digits). Try again.' 'Red' }
  } until ($valid)
  $sims = if (Test-Path 'bin\wowsimcli.exe') { "SIM_MODE=cli`nWOWSIMS_CLI=bin/wowsimcli.exe" } else { 'SIM_MODE=browser' }
  $envText = "WCL_API_KEY=$key`n$sims`nAPI_PORT=5174`n"
  Set-Content '.env' $envText -NoNewline -Encoding ascii
  New-Item -ItemType Directory -Force (Split-Path $saved) | Out-Null
  Set-Content $saved $envText -NoNewline -Encoding ascii
  Say 'The key is saved on this pc.' 'Green'
}

# 3. The v2 client: WoW Forever's rankings and parses (Top 10, parses on the raid pages) are only in Warcraft Logs'
#    v2 API, which needs a client of your own. Asked once, also on an install from before; Enter alone skips it.
if ((Get-Content '.env' -Raw) -notmatch '(?m)^WCL_CLIENT_ID=') {
  Say ''
  Say 'The Top 10 and parses come from Warcraft Logs'' v2 API, which needs a client of your own (free).' 'Yellow'
  Say 'The page opens now: press "Create Client", type a name (e.g. Parse Mirror), put http://localhost under'
  Say '"Redirect URLs", leave "Public Client" unticked and press Create. Then copy the Client ID and the Client Secret.'
  Say 'Press Enter alone to skip: Parse Mirror then compares you with other logs and your own sim, not the Top 10.'
  Start-Process 'https://forever.warcraftlogs.com/api/clients/'
  $add = $null
  while ($null -eq $add) {
    $id = (Read-Host 'Paste the Client ID and press Enter').Trim()
    if (-not $id) { $add = "WCL_CLIENT_ID=`n"; Say 'Skipped. Delete the WCL_CLIENT_ID line in app\.env to be asked again.' 'Yellow'; break }
    if ($id -notmatch '^[0-9A-Fa-f-]{36}$') { Say 'That doesn''t look like a Client ID (36 letters, digits and dashes). Try again.' 'Red'; continue }
    $secret = (Read-Host 'Paste the Client Secret and press Enter').Trim()
    if (TestClient $id $secret) { $add = "WCL_CLIENT_ID=$id`nWCL_CLIENT_SECRET=$secret`n"; Say 'The client works and is saved on this pc.' 'Green' }
    else { Say 'Warcraft Logs didn''t accept that Client ID and Secret (or there''s no internet). Try again.' 'Red' }
  }
  $text = Get-Content '.env' -Raw
  if ($text -notmatch "`n$") { $text += "`n" }
  Set-Content '.env' ($text + $add) -NoNewline -Encoding ascii
  New-Item -ItemType Directory -Force (Split-Path $saved) | Out-Null
  Copy-Item '.env' $saved -Force
}

$port = if ((Get-Content '.env' -Raw) -match '(?m)^API_PORT=(\d+)') { [int]$Matches[1] } else { 5174 }

# 4. Packages: the first time, and when an update has changed them.
#    By content, not date: an update's files carry the date they were made, which can be before this install.
$installed = 'node_modules\.parse-mirror-packages'
$wanted = (Get-FileHash 'package-lock.json' -Algorithm SHA256).Hash
if (-not (Test-Path $installed) -or (Get-Content $installed -Raw).Trim() -ne $wanted) {
  Say ''
  Say 'Installing (the first time takes a few minutes)...' 'Yellow'
  & npm ci --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) { Fail 'The install failed. Check the internet connection and try again.' }
  Set-Content $installed $wanted -Encoding ascii
}

# 5. The web page: built the first time and after an update (another version, or a file changed since).
$built = 'dist\index.html'
$builtFor = 'dist\.version'
$version = (Get-Content 'package.json' -Raw | ConvertFrom-Json).version
$sameVersion = (Test-Path $builtFor) -and (Get-Content $builtFor -Raw).Trim() -eq $version
$newest = Get-ChildItem 'web', 'shared', 'server', 'data' -Recurse -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not (Test-Path $built) -or -not $sameVersion -or $newest.LastWriteTime -gt (Get-Item $built).LastWriteTime) {
  Say ''
  Say 'Building the page...' 'Yellow'
  & npx vite build --logLevel error
  if ($LASTEXITCODE -ne 0) { Fail 'The page could not be built.' }
  Set-Content $builtFor $version -Encoding ascii
}

# 6. Start, and open the page when the server answers.
$url = "http://localhost:$port"
Say ''
Say "Parse Mirror is running at $url" 'Green'
Say 'Keep this window open while you use it. Close the window to stop.' 'Green'
Say ''
if (-not $env:PM_NO_BROWSER) { Start-Job -ArgumentList $url {
  param($url)
  for ($i = 0; $i -lt 60; $i++) {
    try { Invoke-WebRequest "$url/api/config" -UseBasicParsing -TimeoutSec 2 | Out-Null; Start-Process $url; return } catch { Start-Sleep -Seconds 1 }
  }
} | Out-Null }
& npm start --silent
if ($LASTEXITCODE -ne 0) { Fail "Parse Mirror stopped. Is it already running in another window? Then just open $url." }
