#!/bin/bash
# Puts the pushed version live:   npm run deploy
# Goes back to the last one:      npm run deploy -- --undo
#
# The PC has too little memory to build the site (it has taken every site on it down), so this
# Mac builds it, tries it, and sends over the result. The PC only swaps it in, and switches back
# by itself if the new version doesn't answer.
set -Eeuo pipefail
trap 'printf "\nStopped: line %s of deploy.sh failed (%s).\n" "$LINENO" "$BASH_COMMAND" >&2' ERR
cd "$(dirname "$0")/../.."
PC=coastline-pc
SITE=https://coastlineprints.ca/
say() { printf '\n%s\n' "$*"; }
stop() { printf '\nStopped: %s\n' "$*" >&2; exit 1; }
swap() { ssh -T "$PC" "powershell -NoProfile -ExecutionPolicy Bypass -File C:\\coastline-ship\\swap.ps1 $*" | tr -d '\r'; }

if [ "${1:-}" = "--undo" ]; then
  ssh -T "$PC" 'New-Item -ItemType Directory -Force C:\coastline-ship | Out-Null'
  scp -q scripts/deploy/swap.ps1 "$PC:C:/coastline-ship/"
  swap -Undo || stop "the PC couldn't switch back. See above."
  exit 0
fi
[ $# -eq 0 ] || stop "the only option is --undo."

# Keep the Mac awake until this is done.
if [ -z "${DEPLOY_AWAKE:-}" ] && command -v caffeinate >/dev/null; then DEPLOY_AWAKE=1 exec caffeinate -i "$0"; fi

[ "$(git branch --show-current)" = main ] || stop "switch to main first."
[ -z "$(git status --porcelain)" ] || stop "there are changes that aren't committed."
git fetch -q origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" ] || stop "push (or pull) first, so this matches GitHub."
REV=$(git rev-parse --short HEAD)

WORK=$(mktemp -d)
STARTED=""
finish() {
  docker rm -f coastline-try >/dev/null 2>&1 || true
  rm -rf "$WORK"
  if [ -n "$STARTED" ]; then docker desktop stop >/dev/null 2>&1 || true; fi
}
trap finish EXIT

say "1. Checking the PC ($REV)"
ssh -T "$PC" 'New-Item -ItemType Directory -Force C:\coastline-ship | Out-Null'
scp -q scripts/deploy/swap.ps1 scripts/deploy/swap.Dockerfile "$PC:C:/coastline-ship/"
swap -Check | tee "$WORK/pc" || stop "the PC isn't ready. See above."
# The packages and the system part of the image stay on the PC, so they have to be the ones this version needs.
sum() { tr -d '\r' | shasum -a 256 | cut -d' ' -f1; }
ssh -T "$PC" 'docker run --rm --entrypoint cat coastline-prints-app:base /app/Dockerfile' | tr -d '\r' > "$WORK/base.Dockerfile"
system() { grep '^FROM .* AS base' "$1"; sed -n '/^# 3\. /,$p' "$1" | grep -v '^#'; }
[ "$(system "$WORK/base.Dockerfile")" = "$(system Dockerfile)" ] || stop "the Dockerfile's system part (OrcaSlicer, its libraries or Node) changed. This command only sends the site and its packages, so the base image has to be made again by hand."
ssh -T "$PC" 'docker run --rm --entrypoint cat coastline-prints-app:base /app/package-lock.json' | tr -d '\r' > "$WORK/base-lock.json"
LOCK=$(sum < package-lock.json)
HAS=$(sum < "$WORK/base-lock.json")
[ "$LOCK" = "$HAS" ] && LOCK=base || LOCK="changed-$LOCK"
SENT=$(sed -n 's/^modules //p' "$WORK/pc")

if ! docker info >/dev/null 2>&1; then
  open -ga Docker; STARTED=1
  for _ in $(seq 1 90); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || stop "Docker didn't start on this Mac."
fi

say "2. Building it on this Mac (a few minutes, longer when packages changed)"
mkdir "$WORK/src" "$WORK/send"
git archive HEAD | tar -x -C "$WORK/src"
docker build --progress plain --target build -t coastline-ship "$WORK/src" > "$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; stop "the build failed. The live site hasn't changed."; }

say "3. Trying it on this Mac"
docker rm -f coastline-try >/dev/null 2>&1 || true
docker run -d --name coastline-try -p 127.0.0.1:3107:3100 -e NODE_ENV=production -e HOST=0.0.0.0 -e PORT=3100 -e DATABASE_URL=file:/app/data/try.db -e STORAGE_DIR=/app/storage -e OUTBOX_WORKER=off \
  coastline-ship sh -c 'mkdir -p data storage && npx prisma migrate deploy && node scripts/start.mjs' >/dev/null
for _ in $(seq 1 60); do curl -s -m 2 -o /dev/null http://127.0.0.1:3107/ && break; sleep 1; done
for page in / /lightlab /order /admin/login; do
  code=$(curl -s -m 20 -o /dev/null -w '%{http_code}' "http://127.0.0.1:3107$page" || true)
  echo "   $page $code"
  [ "$code" = 200 ] || { docker logs --tail 20 coastline-try; stop "$page didn't open. The live site hasn't changed."; }
done
docker rm -f coastline-try >/dev/null

say "4. Sending it to the PC"
docker run --rm coastline-ship tar -cz --exclude=./node_modules --exclude=./.next/cache . > "$WORK/send/app.tar.gz"
if [ "$LOCK" != "$SENT" ]; then
  # Only the packages that differ from the base: unpacking all of them needs more memory than the PC has.
  : > "$WORK/send/changed.txt"
  if [ "$LOCK" = base ]; then
    tar -czf "$WORK/send/modules.tar.gz" -T /dev/null
  else
    node scripts/deploy/changed.mjs "$WORK/base-lock.json" package-lock.json > "$WORK/send/changed.txt"
    echo "   Packages changed ($(wc -l < "$WORK/send/changed.txt" | tr -d ' ')), so getting the PC's version of them"
    docker build --progress plain --platform linux/amd64 --target deps -t coastline-ship-modules "$WORK/src" > "$WORK/build.log" 2>&1 || { tail -30 "$WORK/build.log"; stop "the packages didn't install. The live site hasn't changed."; }
    # Some are only for other kinds of computer, so they aren't there.
    docker run --rm -i --platform linux/amd64 coastline-ship-modules sh -c 'while read -r d; do [ -e "$d" ] && echo "$d"; done > /tmp/list; tar -cz -T /tmp/list' < "$WORK/send/changed.txt" > "$WORK/send/modules.tar.gz"
    SIZE=$(($(wc -c < "$WORK/send/modules.tar.gz") / 1000000))
    echo "   $SIZE MB"
    [ "$SIZE" -le 80 ] || stop "that's too many changed packages for the PC to unpack ($SIZE MB). The live site hasn't changed. Make a new base image first."
  fi
  # Forget which packages were there first, so a cut-off copy is never mistaken for a good one.
  ssh -T "$PC" 'if (Test-Path C:\coastline-ship\modules.txt) { Remove-Item C:\coastline-ship\modules.txt }; exit 0'
  scp -q "$WORK/send/modules.tar.gz" "$WORK/send/changed.txt" "$PC:C:/coastline-ship/"
fi
scp -q "$WORK/send/app.tar.gz" "$PC:C:/coastline-ship/"

say "5. Switching over (the shop is off for about 10 seconds)"
swap -Modules "$LOCK" -App "$(shasum -a 256 "$WORK/send/app.tar.gz" | cut -d' ' -f1)" || stop "the new version isn't live. See above."

for _ in $(seq 1 20); do
  [ "$(curl -s -m 5 -o /dev/null -w '%{http_code}' "$SITE" || true)" = 200 ] && { say "Live: $REV at $SITE  (to go back: npm run deploy -- --undo)"; exit 0; }
  sleep 2
done
stop "the app is up on the PC, but $SITE doesn't answer from here."
