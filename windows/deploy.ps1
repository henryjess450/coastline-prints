# Building the site here is off: this PC runs out of memory and every site on it goes down.
# Deploy from the Mac instead, in this project's folder:  npm run deploy
$log = Join-Path (Split-Path -Parent $PSScriptRoot) "deploy.log"
"$(Get-Date -Format s) Nothing was deployed. Building on this PC is off: run ""npm run deploy"" on the Mac." | Out-File $log -Encoding utf8
exit 1
