# The PC's half of "npm run deploy" (scripts/deploy/deploy.sh sends it here and runs it).
param([switch]$Check, [switch]$Undo, [string]$Modules, [string]$App)
$ErrorActionPreference = "Continue"
$image = "coastline-prints-app"
$repo = "C:\coastline-prints"
$ship = "C:\coastline-ship"
$name = "coastline-prints-app-1"

function Stop-With($why) { Write-Output "   $why"; exit 1 }
function Image-Id($tag) { docker images "${image}:$tag" --format "{{.ID}}" }
# A print being sliced or sent would be cut off by a restart. One that's already printing carries on.
function Busy {
  $js = 'const {DatabaseSync}=require(`node:sqlite`);const d=new DatabaseSync(`/app/data/coastline.db`,{readOnly:true});console.log(d.prepare(`select count(*) n from MachineJob where status in (''PREPARING'',''STARTING'')`).get().n)'
  $n = $js | docker exec -i $name node -
  "$n".Trim() -ne "0"
}
function Start-Latest {
  Set-Location $repo
  docker compose up -d --no-build 2>&1 | Out-Null
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep 1
    $code = curl.exe -s -m 4 -o NUL -w "%{http_code}" http://127.0.0.1:3100/
    if ($code -eq "200") { return $true }
  }
  return $false
}

docker info 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { Stop-With "Docker isn't answering on the PC." }

if ($Check) {
  if (-not (Image-Id "base")) { Stop-With "The PC has no ${image}:base image to build on." }
  if (Busy) { Stop-With "A print is being sliced or sent right now. Try again in a few minutes." }
  $free = [math]::Round((Get-PSDrive C).Free / 1GB)
  if ($free -lt 5) { Stop-With "Only $free GB is free on the PC." }
  Write-Output "   Ready, $free GB free"
  if ((Test-Path "$ship\modules.tar.gz") -and (Test-Path "$ship\modules.txt")) { Write-Output "modules $((Get-Content "$ship\modules.txt").Trim())" }
  exit 0
}

if ($Undo) {
  if (-not (Image-Id "previous")) { Stop-With "There's no earlier version to go back to." }
  if (Busy) { Stop-With "A print is being sliced or sent right now. Try again in a few minutes." }
  # Swapped, so undoing twice comes back to where you were.
  docker tag "${image}:latest" "${image}:swap"
  docker tag "${image}:previous" "${image}:latest"
  docker tag "${image}:swap" "${image}:previous"
  docker rmi "${image}:swap" | Out-Null
  if (Start-Latest) { Write-Output "   Back on the version before."; exit 0 }
  Stop-With "The earlier version isn't answering either."
}

if ((Get-FileHash "$ship\app.tar.gz" -Algorithm SHA256).Hash.ToLower() -ne $App) { Stop-With "The site didn't arrive in one piece. The live site hasn't changed." }
Set-Content "$ship\modules.txt" $Modules
$out = docker build --progress plain -f "$ship\swap.Dockerfile" -t "${image}:next" $ship 2>&1 | ForEach-Object { "$_" }
if ($LASTEXITCODE -ne 0) { $out | Select-Object -Last 15; Stop-With "Packing it failed. The live site hasn't changed." }
if (Busy) { Stop-With "A print is being sliced or sent right now. Try again in a few minutes." }

# A copy of the database from just before, in case an update to it goes wrong. The last 5 are kept.
$copy = "before-deploy-$(Get-Date -Format yyyyMMdd-HHmmss).db"
"const {DatabaseSync}=require(``node:sqlite``);new DatabaseSync(``/app/data/coastline.db``).exec(``VACUUM INTO '/app/backups/$copy'``)" | docker exec -i $name node -
if (-not (Test-Path "$repo\backups\$copy")) { Stop-With "Couldn't copy the database first. The live site hasn't changed." }
Get-ChildItem "$repo\backups\before-deploy-*.db" | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item

Set-Location $repo
git pull -q --ff-only 2>&1 | Out-Null
$old = Image-Id "previous"
docker tag "${image}:latest" "${image}:previous"
docker tag "${image}:next" "${image}:latest"
docker rmi "${image}:next" | Out-Null
if (Start-Latest) {
  # The version before last isn't needed now (Docker refuses if anything still uses it).
  if ($old -and $old -ne (Image-Id "previous") -and $old -ne (Image-Id "latest") -and $old -ne (Image-Id "base")) { docker rmi $old 2>&1 | Out-Null }
  Write-Output "   The new version is running."
  exit 0
}
docker logs --tail 15 $name 2>&1 | ForEach-Object { "$_" }
docker tag "${image}:previous" "${image}:latest"
if (Start-Latest) { Stop-With "The new version didn't answer, so the PC went back to the one before." }
Stop-With "The new version didn't answer, and neither does the one before."
