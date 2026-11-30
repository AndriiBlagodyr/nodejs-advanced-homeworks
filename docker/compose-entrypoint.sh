#!/bin/bash
set -euo pipefail
cd /app
if [ -z "${JWT_PRIVATE_KEY:-}" ]; then
  eval "$(node /app/docker/dev-keys.mjs)"
fi
node ./node_modules/typeorm/cli.js migration:run -d dist/src/data-source.js
node dist/src/seed.js
exec node dist/src/k8s/serve-main.js
