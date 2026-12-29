#!/bin/sh
# Starts the server and MCP server images next to an empty throwaway Postgres, and checks that each
# answers its health check, runs unprivileged and stops cleanly. Signing in is on, as it is on a
# deployed server. Needs only Docker.
#
#   sh docker/smoke-test.sh <server image> <mcp-server image>
set -eu
server_image=$1
mcp_image=$2
run=accounter-smoke-$$

cleanup() {
  docker rm -f "$run-server" "$run-mcp" "$run-db" > /dev/null 2>&1 || true
  docker network rm "$run" > /dev/null 2>&1 || true
}
trap cleanup EXIT

# Runs JavaScript inside a container, which has Node but no curl.
in_node() {
  docker exec "$1" node --input-type=module -e "$2"
}

# Tries for about 40 seconds for a URL to answer 200 from inside its container.
wait_for() {
  tries=0
  until in_node "$1" "process.exit((await fetch('$2')).ok ? 0 : 1)" > /dev/null 2>&1; do
    tries=$((tries + 1))
    if [ "$tries" -ge 40 ] || [ "$(docker inspect -f '{{.State.Running}}' "$1")" != true ]; then
      echo "FAIL $2 did not answer 200. Last log lines:"
      docker logs --tail 40 "$1"
      exit 1
    fi
    sleep 1
  done
  echo "ok   $2"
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

echo "server"
docker run -d --name "$run-server" --network "$run" \
  -e POSTGRES_HOST="$run-db" -e POSTGRES_PORT=5432 -e POSTGRES_DB=accounter \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_SSL=0 \
  -e CREDENTIALS_ENCRYPTION_KEY="$encryption_key" \
  -e AUTH_PUBLIC_URL=https://api.example.test -e FRONTEND_URL=https://app.example.test \
  -e MCP_RESOURCE_URL=https://mcp.example.test/mcp -e MCP_SERVER_SECRET="$mcp_secret" \
  "$server_image" > /dev/null
wait_for "$run-server" http://localhost:4000/ready
wait_for "$run-server" http://localhost:4000/auth/config
check_unprivileged "$run-server"
check_stops "$run-server"

echo "mcp-server"
docker run -d --name "$run-mcp" --network "$run" \
  -e MCP_PUBLIC_BASE_URL=https://mcp.example.test -e AUTH_PUBLIC_URL=https://api.example.test \
  -e MCP_SERVER_SECRET="$mcp_secret" -e GRAPHQL_UPSTREAM_URL=http://server.example.test/graphql \
  "$mcp_image" > /dev/null
wait_for "$run-mcp" http://localhost:3100/health
check_unprivileged "$run-mcp"
check_stops "$run-mcp"
