#!/usr/bin/env bash
# Builds the web version on this machine into deploy/prebuilt/ for web-prebuilt.Dockerfile: for a Docker host that cannot reach
# the npm registry (netdock). Run from anywhere; then copy the repository with deploy/prebuilt/ to the host.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build:web -w @notwik/app
npm run build -w @notwik/web
rm -rf deploy/prebuilt
mkdir -p deploy/prebuilt/server
cp packages/web/dist/notwik-web.mjs deploy/prebuilt/server/
cp -r app/dist-web deploy/prebuilt/app
# jsdom stays outside the bundle; it is plain JavaScript, so a copy installed here runs in the container too.
cp deploy/runtime/package.json deploy/runtime/package-lock.json deploy/prebuilt/
(cd deploy/prebuilt && npm ci --omit=dev --no-audit --no-fund && rm package.json package-lock.json)
echo "deploy/prebuilt ready"
