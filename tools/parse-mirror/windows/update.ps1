# Updates Parse Mirror to the newest version (called by "Update Parse Mirror.bat"): downloads
# parse-mirror-windows.zip from the newest parse-mirror release in nordens-paris/tools and replaces
# the app folder. The key (.env) and the installed packages (node_modules) are moved over.
# The .bat file runs a copy of this file from %TEMP%, because the app folder gets replaced.
param([Parameter(Mandatory)][string]$app)
$ErrorActionPreference = 'Stop'
$app = (Resolve-Path $app).Path
$root = Split-Path -Parent $app
Set-Location $root
$repo = 'nordens-paris/tools'
$asset = 'parse-mirror-windows.zip'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Done($text, $color) {
  Say ''
  Say $text $color
  Say ''
  Read-Host 'Press Enter to close'
}

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Say 'Looking for a new version of Parse Mirror...' 'Cyan'
  $releases = Invoke-RestMethod "https://api.github.com/repos/$repo/releases?per_page=30" -UseBasicParsing
  $release = $releases | Where-Object { $_.tag_name -like 'parse-mirror-*' -and ($_.assets | Where-Object name -eq $asset) } | Select-Object -First 1
  if (-not $release) { Done 'Found no version to download.' 'Red'; exit 1 }
  $current = if (Test-Path (Join-Path $app 'VERSION')) { (Get-Content (Join-Path $app 'VERSION') -Raw).Trim() } else { '' }
  if ($current -eq $release.tag_name) { Done "You already have the newest version ($current)." 'Green'; exit 0 }

  Say "Downloading $($release.tag_name)..."
  # Next to the app folder: folders can only be moved within the same drive.
  $tmp = Join-Path $root "parse-mirror-update-$([guid]::NewGuid())"
  New-Item -ItemType Directory $tmp | Out-Null
  $zip = Join-Path $tmp $asset
  $url = ($release.assets | Where-Object name -eq $asset).browser_download_url
  Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
  Expand-Archive $zip (Join-Path $tmp 'x')
  $new = Get-ChildItem (Join-Path $tmp 'x') -Recurse -Directory -Filter app | Select-Object -First 1
  if (-not $new) { throw 'The package had no app folder.' }

  # If Parse Mirror is running, the folder is locked: then we stop here, before anything has changed.
  $old = "$app.old"
  if (Test-Path $old) { Remove-Item $old -Recurse -Force }
  try { Rename-Item $app $old } catch { throw 'Close the Parse Mirror window and try again.' }
  # The key, the packages and the fetched logs move along; the start file installs the packages again if they changed.
  $keeps = '.env', 'node_modules', '.cache'
  try {
    foreach ($keep in $keeps) {
      if (Test-Path (Join-Path $old $keep)) { Move-Item (Join-Path $old $keep) (Join-Path $new.FullName $keep) }
    }
    Move-Item $new.FullName $app
  } catch {
    # Back to the old version.
    foreach ($keep in $keeps) {
      if (Test-Path (Join-Path $new.FullName $keep)) { Move-Item (Join-Path $new.FullName $keep) (Join-Path $old $keep) }
    }
    Rename-Item $old $app
    throw
  }
  Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue
  # The two start files at the top may have changed too.
  Get-ChildItem $new.Parent.FullName -File -Filter *.bat | Copy-Item -Destination $root -Force
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  Done "Updated to $($release.tag_name). Start Parse Mirror again." 'Green'
} catch {
  if ($tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  Done "The update failed: $($_.Exception.Message)" 'Red'
  exit 1
}
