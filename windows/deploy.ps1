# Pull the latest code and rebuild the app. Run by the "CoastlineDeploy"
# scheduled task, so it runs in the logged-in Windows session (Docker needs the
# Windows Credential Manager, which SSH sessions can't reach).
# Start it from anywhere with:  schtasks /run /tn CoastlineDeploy
# Output goes to deploy.log next to this repo's docker-compose.yml.
$ErrorActionPreference = "Continue"
$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo
$log = Join-Path $repo "deploy.log"
"=== Deploy started $(Get-Date -Format s) ===" | Out-File $log -Encoding utf8
git pull 2>&1 | Out-File $log -Append -Encoding utf8
# One stage at a time. Docker builds them all at once otherwise, and with 6 GB that has crashed it,
# which takes every site on this PC down with it. Finished stages are cached, so this is quick.
# The site itself is built last, once, by compose.
$orca = (docker compose config --format json | ConvertFrom-Json).services.app.build.args.ORCA_APPIMAGE_URL
$code = 0
foreach ($stage in "libs", "orca", "deps") {
  "--- $stage $(Get-Date -Format s) ---" | Out-File $log -Append -Encoding utf8
  docker build --progress plain --target $stage --build-arg "ORCA_APPIMAGE_URL=$orca" --output type=cacheonly . 2>&1 | Out-File $log -Append -Encoding utf8
  $code = $LASTEXITCODE
  if ($code -ne 0) { break }
}
if ($code -eq 0) {
  docker compose up -d --build 2>&1 | Out-File $log -Append -Encoding utf8
  $code = $LASTEXITCODE
}
"=== Deploy finished $(Get-Date -Format s), exit $code ===" | Out-File $log -Append -Encoding utf8
