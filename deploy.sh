#!/usr/bin/env bash
# Deploy crypto4ac.com from a git ref (default origin/main): the site into nginx's docroot and the API
# (server/) into ~/c4c-api, run by pm2 as `c4c-api` on 127.0.0.1:8899 and served at /api.
#
# Builds in a throwaway worktree, so the clone's working tree is never touched or shipped.
# Usage: ./deploy.sh [ref]
set -euo pipefail

REF="${1:-origin/main}"
REPO="$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --path-format=absolute --git-common-dir)/.."
DOCROOT=/var/www/crypto4ac.com
API_DIR="$HOME/c4c-api"
API_ENV="$HOME/.c4c-api.env"
WT="$(mktemp -d /tmp/c4c-build-XXXXXX)"
cleanup() { git -C "$REPO" worktree remove --force "$WT" >/dev/null 2>&1 || true; rm -rf "$WT"; }
trap cleanup EXIT

test -f "$API_ENV" || { echo "missing $API_ENV (MONGO_URI, MONGO_DB, UNIBLOCK_API_KEY, C4C_API_PORT)"; exit 1; }

echo "==> fetching"
git -C "$REPO" fetch --quiet origin
git -C "$REPO" worktree add --quiet --detach "$WT" "$REF"
SHA="$(git -C "$WT" rev-parse --short HEAD)"

echo "==> API ($SHA)"
mkdir -p "$API_DIR"
rsync -a --delete --exclude node_modules "$WT/server/" "$API_DIR/"
( cd "$API_DIR" && bun install --frozen-lockfile --production >/dev/null )
if pm2 describe c4c-api >/dev/null 2>&1; then
  pm2 restart c4c-api --update-env >/dev/null
else
  pm2 start "$API_DIR/run.sh" --name c4c-api --interpreter bash >/dev/null
  pm2 save >/dev/null
fi
for i in $(seq 1 20); do curl -sf http://127.0.0.1:8899/api/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:8899/api/health >/dev/null || { echo "c4c-api did not come up: pm2 logs c4c-api"; exit 1; }

echo "==> site ($SHA)"
( cd "$WT" && bun install --frozen-lockfile >/dev/null && bun x vite build >/dev/null )
test -f "$WT/dist/index.html" || { echo "build produced no index.html"; exit 1; }
sudo rsync -a --delete "$WT/dist/" "$DOCROOT/"
sudo chown -R www-data:www-data "$DOCROOT"

echo "==> deployed $SHA"
echo "    check: curl -s https://crypto4ac.com/api/health"
