#!/usr/bin/env bash
# pm2 entry for c4c-api: load the env file, then run the server.
set -euo pipefail
set -a; . "$HOME/.c4c-api.env"; set +a
cd "$(dirname "${BASH_SOURCE[0]}")"
exec bun src/index.ts
