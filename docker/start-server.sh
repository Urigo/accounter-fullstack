#!/bin/sh
# Starts the API server in its container.
#
# With MIGRATE_ON_START=1 it applies this version's migrations first. A release starts the new
# version that way, beside the one that serves users, and switches over once it answers: see
# docs/operations/releases.md. Several servers may start at once; the migrator works on one of them,
# and the others wait for it.
set -eu
# A stop signal that arrives during the migrations ends this after them, instead of being lost.
trap 'exit 0' TERM
if [ "${MIGRATE_ON_START:-}" = 1 ] && ! node /app/migrate.cjs; then
  exec node /app/migrations-failed.mjs
fi
# `exec`: node takes the place of this shell, so it receives the stop signal and can drain.
exec node --import ./dist/bootstrap-telemetry.js dist/index.js
