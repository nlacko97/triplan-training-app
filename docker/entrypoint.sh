#!/bin/sh
set -e
# Run migrations first; a failed migration stops the deploy instead of serving a
# half-migrated database. SKIP_MIGRATIONS=1 starts the server without them.
if [ "${SKIP_MIGRATIONS:-0}" != "1" ]; then
  node migrate/migrate.mjs
fi
exec node .output/server/index.mjs
