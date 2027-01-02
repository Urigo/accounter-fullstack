#!/bin/sh
# Starts the images next to an empty throwaway Postgres, and checks that each answers its health
# check, runs unprivileged and stops cleanly. Signing in is on, as it is on a deployed server. The
# server also applies its migrations, the way a release starts it. Needs only Docker.
#
#   sh docker/smoke-test.sh <server image> <mcp-server image> <email-gateway image> [<page-pictures image>]
set -eu
server_image=$1
mcp_image=$2
gateway_image=$3
pictures_image=${4:-}
run=accounter-smoke-$$

cleanup() {
  docker rm -f "$run-server" "$run-server-2" "$run-server-failing" "$run-mcp" "$run-gateway" \
    "$run-pictures" "$run-pictures-open" "$run-db" > /dev/null 2>&1 || true
  docker network rm "$run" > /dev/null 2>&1 || true
  rm -f "$answer"
}
answer=$(mktemp)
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
  [ "$user" = "$2" ] || { echo "FAIL $1 runs as $user"; exit 1; }
  echo "ok   runs as $user"
}

# `docker stop` sends SIGTERM and kills after the timeout, which shows as exit code 137.
check_stops() {
  docker stop -t 20 "$1" > /dev/null
  code=$(docker inspect -f '{{.State.ExitCode}}' "$1")
  [ "$code" = 0 ] || { echo "FAIL $1 stopped with exit code $code"; docker logs --tail 20 "$1"; exit 1; }
  echo "ok   stops on SIGTERM"
}

# Stops a container that is in the middle of a request, as a release does with the version before.
# The rest of the request arrives after the stop signal, and still has to get its answer.
#
#   check_finishes <container> <url> <headers as JSON> <another container, which asks>
check_finishes() {
  in_node "$4" "
    const rest = new Promise(resolve => setTimeout(resolve, 6000, '}'));
    const response = await fetch('$2', {
      method: 'POST',
      headers: $3,
      body: (async function* () { yield Buffer.from('{'); yield Buffer.from(await rest); })(),
      duplex: 'half',
    });
    console.log('answered', response.status);" > "$answer" 2>&1 &
  asking=$!
  sleep 3
  check_stops "$1"
  wait "$asking" || true
  grep -q '^answered ' "$answer" || { echo "FAIL $1 dropped a request:"; cat "$answer"; exit 1; }
  echo "ok   finishes a request that is under way"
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
check_unprivileged "$run-server" node
check_finishes "$run-server" "http://$run-server:4000/graphql" '{"content-type":"application/json"}' "$run-server-2"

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
check_unprivileged "$run-mcp" node
check_stops "$run-mcp"

echo "email-gateway"
docker run -d --name "$run-gateway" --network "$run" -e EMAIL_INGESTION_V2_ENABLED=1 \
  -e CF_WEBHOOK_SECRET="$(new_secret)" -e GATEWAY_SERVER_URL=http://server.example.test \
  "$gateway_image" > /dev/null
wait_for "$run-gateway" http://localhost:3000/health
check_unprivileged "$run-gateway" pwuser
# It reads the whole email before it checks who sent it.
check_finishes "$run-gateway" "http://$run-gateway:3000/webhook" \
  '{"x-cf-timestamp":"1","x-cf-signature":"0","x-cf-nonce":"1","x-cf-recipient":"a@example.test","x-cf-message-id":"1"}' \
  "$run-server-2"
check_stops "$run-server-2"

[ -n "$pictures_image" ] || exit 0
echo "page-pictures"
# As closed off as it is meant to be. It has drawn a page when its health check answers.
docker run -d --name "$run-pictures" --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges -e MUST_NOT_REACH=1.1.1.1:443 "$pictures_image" > /dev/null
wait_for "$run-pictures" http://localhost:4010/health
check_unprivileged "$run-pictures" node
check_stops "$run-pictures"

echo "page-pictures that can reach the database"
docker run -d --name "$run-pictures-open" --network "$run" -e MUST_NOT_REACH="$run-db:5432" \
  "$pictures_image" > /dev/null
wait_for "$run-pictures-open" http://localhost:4010/health 503
expect "says why" \
  "$(in_node "$run-pictures-open" "console.log((await (await fetch('http://localhost:4010/health')).json()).canReach.join())")" \
  "$run-db:5432"
check_stops "$run-pictures-open"
