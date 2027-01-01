# syntax=docker/dockerfile:1

# The API server, the MCP server and the service that draws pages, one target each. Build from the
# repo root:
#
#   docker build -f docker/Dockerfile --target server -t accounter-server .
#   docker build -f docker/Dockerfile --target mcp-server -t accounter-mcp-server .
#   docker build -f docker/Dockerfile --target page-pictures -t accounter-page-pictures .
#
# See docs/operations/container-images.md. The email gateway has its own Dockerfile, because it
# needs Chromium.

# The version in `.node-version`; `scripts/__tests__/docker-images.test.ts` holds the two together.
FROM node:26.15.1-bookworm-slim AS node

# --- Dependencies and source ---
# Postgres is the base because the server's SQL types are generated from a migrated database. The
# build starts its own, so it never connects to a deployed one.
FROM postgres:18-bookworm AS workspace
# Node links against libatomic, which the Postgres image does not have.
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
ENV HUSKY=0

COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn ./.yarn
# The Node image ships no Yarn; use the release the repo commits.
RUN chmod +x .yarn/releases/yarn-*.cjs && ln -s /app/.yarn/releases/yarn-*.cjs /usr/local/bin/yarn

# Only the manifests, so the install layer is reused until a dependency changes.
COPY --parents packages/*/package.json ./
RUN yarn install --immutable

COPY . .

# --- API server ---
FROM workspace AS server-build
RUN <<'EOF'
set -eu
export POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_DB=accounter
export POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres POSTGRES_SSL=0 ENFORCE_LOCAL_DB=1

install -d -o postgres /tmp/codegen-db
gosu postgres initdb -D /tmp/codegen-db -U postgres --auth=trust > /dev/null
gosu postgres pg_ctl -D /tmp/codegen-db -o '-c fsync=off' -l /tmp/codegen-db/log -w start
createdb -h localhost -U postgres accounter

yarn db:migrate
yarn workspace @accounter-helper/migrations bundle
yarn workspace @accounter/server server:build:prod

gosu postgres pg_ctl -D /tmp/codegen-db -m immediate stop
EOF
RUN yarn workspaces focus @accounter/server --production && sh docker/collect-runtime.sh server /runtime

# --- MCP server ---
FROM workspace AS mcp-server-build
RUN yarn generate:graphql && yarn workspace @accounter/mcp-server build
RUN yarn workspaces focus @accounter/mcp-server --production && sh docker/collect-runtime.sh mcp-server /runtime

# --- Page pictures ---
FROM workspace AS page-pictures-build
RUN yarn workspace @accounter/page-pictures build
RUN yarn workspaces focus @accounter/page-pictures --production && sh docker/collect-runtime.sh page-pictures /runtime

# --- Runtime images ---
# The app files belong to root and the process runs as `node`, so it cannot change its own code.
# `node` is the container's main process, not Yarn, so it receives the stop signal and can drain.
FROM node AS runtime
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "./dist/bootstrap-telemetry.js", "dist/index.js"]

FROM runtime AS mcp-server
COPY --from=mcp-server-build /runtime /app
WORKDIR /app/packages/mcp-server
EXPOSE 3100

FROM runtime AS page-pictures
COPY --from=page-pictures-build /runtime /app
WORKDIR /app/packages/page-pictures
CMD ["node", "dist/main.js"]
EXPOSE 4010

FROM runtime AS server
COPY --from=server-build /runtime /app
# This version's migrations, as one file. They run only when MIGRATE_ON_START is 1.
COPY --from=server-build /app/packages/migrations/dist/migrate.cjs /app/
COPY docker/start-server.sh docker/migrations-failed.mjs /app/
CMD ["sh", "/app/start-server.sh"]
WORKDIR /app/packages/server
EXPOSE 4000
# The commit the image was built from, on every log line and in the answer of /ready.
ARG RELEASE
ENV RELEASE=${RELEASE}
