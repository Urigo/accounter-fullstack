#!/bin/sh
# Starts the server and MCP server images next to an empty throwaway Postgres, and checks that each
# answers its health check, runs unprivileged and stops cleanly. Signing in is on, as it is on a
# deployed server. The server also applies its migrations, the way a release starts it. Needs only
# Docker.
#
#   sh docker/smoke-test.sh <server image> <mcp-server image>
set -eu
server_image=$1
mcp_image=$2
run=accounter-smoke-$$

cleanup() {
  docker rm -f "$run-server" "$run-server-2" "$run-server-failing" "$run-mcp" "$run-db" > /dev/null 2>&1 || true
  docker network rm "$run" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# Runs JavaScript inside a container, which has Node but no curl.
in_node() {
  docker exec "$1" node --input-type=module -e "$2"
}

# Tries for about a minute and a half for a URL to answer 200, or the given status, from inside its
# container. The server applies every migration first.
wait_for() {
  tries=0
  until in_node "$1" "process.exit((await fetch('$2')).status === ${3:-200} ? 0 : 1)" > /dev/null 2>&1; do
    tries=$((tries + 1))
    if [ "$tries" -ge 90 ] || [ "$(docker inspect -f '{{.State.Running}}' "$1")" != true ]; then
      echo "FAIL $2 did not answer ${3:-200}. Last log lines:"
      docker logs --tail 40 "$1"
      exit 1
    fi
    sleep 1
  done
  echo "ok   $2${3:+ answers $3}"
}

expect() {
  [ "$2" = "$3" ] || { echo "FAIL $1: expected $3, got $2"; exit 1; }
  echo "ok   $1"
}

check_unprivileged() {
  user=$(docker exec "$1" id -un)
  [ "$user" = node ] || { echo "FAIL $1 runs as $user"; exit 1; }
  echo "ok   runs as $user"
}

# `docker stop` sends SIGTERM and kills after the timeout, which shows as exit code 137.
check_stops() {
  docker stop -t 20 "$1" > /dev/null
  code=$(docker inspect -f '{{.State.ExitCode}}' "$1")
  [ "$code" = 0 ] || { echo "FAIL $1 stopped with exit code $code"; docker logs --tail 20 "$1"; exit 1; }
  echo "ok   stops on SIGTERM"
}

# A secret for this run only.
new_secret() {
  docker run --rm --entrypoint node "$server_image" -p 'crypto.randomBytes(32).toString("hex")'
}

docker network create "$run" > /dev/null
encryption_key=$(new_secret)
# The two servers share it: the MCP server proves itself to the API with it.
mcp_secret=$(new_secret)
docker run -d --name "$run-db" --network "$run" -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=accounter \
  postgres:18-alpine > /dev/null

# Starts a server that applies its migrations to a database first.
start_server() {
  docker run -d --name "$1" --network "$run" -e MIGRATE_ON_START=1 \
    -e POSTGRES_HOST="$run-db" -e POSTGRES_PORT=5432 -e POSTGRES_DB="$2" \
    -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_SSL=0 \
    -e CREDENTIALS_ENCRYPTION_KEY="$encryption_key" \
    -e AUTH_PUBLIC_URL=https://api.example.test -e FRONTEND_URL=https://app.example.test \
    -e MCP_RESOURCE_URL=https://mcp.example.test/mcp -e MCP_SERVER_SECRET="$mcp_secret" \
    "$server_image" > /dev/null
}

in_db() {
  docker exec "$run-db" psql -h localhost -U postgres -v ON_ERROR_STOP=1 -Atqc "$1" "${2:-accounter}"
}
until in_db 'SELECT 1' > /dev/null 2>&1; do sleep 1; done

echo "server"
# Two at once, as on a host that runs more than one.
start_server "$run-server" accounter
start_server "$run-server-2" accounter
wait_for "$run-server" http://localhost:4000/ready
wait_for "$run-server-2" http://localhost:4000/ready
wait_for "$run-server" http://localhost:4000/auth/config
applied_by() { docker logs "$1" 2>&1 | grep -c 'Running migration: ' || true; }
expect "one of the two applied the migrations" \
  "$(printf '%s\n' "$(applied_by "$run-server")" "$(applied_by "$run-server-2")" | grep -vc '^0$')" 1
expect "/ready names the version" \
  "$(in_node "$run-server" "console.log((await fetch('http://localhost:4000/ready')).headers.get('x-release'))")" \
  "$(docker exec "$run-server" sh -c 'echo "${RELEASE:-unknown}"')"
check_unprivileged "$run-server"
check_stops "$run-server"
check_stops "$run-server-2"

echo "server whose migrations fail"
in_db 'CREATE DATABASE broken'
in_db 'CREATE SCHEMA accounter_schema; CREATE VIEW accounter_schema.migration AS SELECT 1 AS name' broken
start_server "$run-server-failing" broken
wait_for "$run-server-failing" http://localhost:4000/ready 500
expect "says why" \
  "$(in_node "$run-server-failing" "console.log(await (await fetch('http://localhost:4000/ready')).text())")" \
  migrations-failed
check_stops "$run-server-failing"

echo "mcp-server"
docker run -d --name "$run-mcp" --network "$run" \
  -e MCP_PUBLIC_BASE_URL=https://mcp.example.test -e AUTH_PUBLIC_URL=https://api.example.test \
  -e MCP_SERVER_SECRET="$mcp_secret" -e GRAPHQL_UPSTREAM_URL=http://server.example.test/graphql \
  "$mcp_image" > /dev/null
wait_for "$run-mcp" http://localhost:3100/health
check_unprivileged "$run-mcp"
check_stops "$run-mcp"
