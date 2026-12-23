#!/usr/bin/env bash
# Builds the client the load benchmark serves, from the checkout in $1, into $2.
#
# Both builds of a benchmark come from here: the pull request's, and the base branch's. The base
# build is also made once per commit on main (the `base-client` job of
# .github/workflows/client-bench.yml) and cached under that commit, so a pull request whose base it
# is reuses it. The cache key includes this file, so a change to how the client is built also
# changes which builds are compared.
#
# Both builds authenticate with dev auth as the seeded e2e user, against the one server.
set -euo pipefail

src="$1"
out="$2"

cd "$src/packages/client"
ALLOW_DEV_AUTH=1 \
  DEV_AUTH_USER_ID=00000000-0000-4000-8000-00000000e2e1 \
  GRAPHQL_URL=http://localhost:4000/graphql \
  AUTH0_DOMAIN='' \
  AUTH0_AUDIENCE='' \
  AUTH0_FRONTEND_CLIENT_ID='' \
  yarn vite build --outDir dist-bench
rm -rf "$out"
mkdir -p "$(dirname "$out")"
cp -R dist-bench "$out"
