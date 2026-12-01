#!/bin/bash
set -euo pipefail
cd /app
node dist/src/outbox/relay-main.js &
node dist/src/outbox/consumer-main.js &
wait -n
exit 1
