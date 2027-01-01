#!/usr/bin/env bash
#
# Copy the production database into the local dev Postgres container, as a new database named
# after the fetch time (accounter_prod_YYYYMMDD_HHMM). Earlier copies are left untouched.
#
# Guide: docs/operations/prod-db-local-copy.md
#
# Usage:
#   scripts/fetch-prod-db.sh                 # dump prod, restore as a new timestamped database
#   scripts/fetch-prod-db.sh --firewall      # same, opening the server's firewall to your public IP
#                                            # only while it dumps (needs `az login`)
#   scripts/fetch-prod-db.sh --az            # same as --firewall, and signing in to the database with
#                                            # your Azure account (Microsoft Entra), not a password
#   scripts/fetch-prod-db.sh --keep-dump     # keep the dump files afterwards (combines with the above)
#   scripts/fetch-prod-db.sh list            # list local prod copies
#   scripts/fetch-prod-db.sh drop <name>     # drop one local prod copy
#   scripts/fetch-prod-db.sh migrate <name>  # apply the repo's migrations to a copy (as postgres),
#                                            # then lock it down again
#   scripts/fetch-prod-db.sh lockdown <name> # make a copy enforce tenant isolation (a copy fetched
#                                            # before lockdown existed, or migrated by hand)
#   scripts/fetch-prod-db.sh analyze <name>  # rebuild a copy's planner statistics (a copy fetched
#                                            # before the fetch did it)
#
# Required environment (never put these in a file inside the repo):
#   PROD_DUMP_HOST   production server host
#   PROD_DUMP_DB     production database name
#   PROD_DUMP_USER   a read-only role that bypasses RLS (the guide's accounter_dump role) -- a
#                    tenant role fails, and an admin role works but gets a warning. With --az it
#                    defaults to the account `az` is signed in as
# The password is prompted for, or with --az is a short-lived token from `az`. It reaches the
# Postgres client containers only through a private, temporary pgpass file -- never a command line,
# a container's environment or a file that outlives the run.
# Optional:
#   PROD_DUMP_PORT        default 5432
#   PROD_DUMP_TUNNEL_PORT the port of this machine where a tunnel to the server is open. The script
#                         then goes through it and leaves the firewall alone, also with --firewall
#                         or --az
#   PROD_DUMP_SSLMODE     default verify-full (checks the server certificate against the image's
#                         system CAs). Anything weaker is refused unless PROD_DUMP_HOST is local
#                         (localhost, 127.0.0.1, ::1, host.docker.internal), for testing the script
#   PROD_DUMP_PG_IMAGE    default PG_CLIENT_IMAGE below, postgres:18-alpine pinned by digest (its
#                         major must be >= the server's; pin a digest if you override it)
#   ACCOUNTER_BACKUPS_DIR default ~/accounter-backups (must be outside the repo)
#
# The restore target is always the local dev container from docker/docker-compose.dev.yml; this
# script never reads .env and never writes to the production server.
#
# Every copy is locked down (scripts/prod-copy-lockdown.sql): its objects belong to, and the server
# connects as, accounter_local_app, a role that row-level security applies to, as in production.
# Connected as postgres, a superuser, the server would see every tenant's rows.

set -euo pipefail
# Everything this script writes (dump files, the temporary pgpass file) is readable by you only.
umask 077

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COMPOSE_FILE="$REPO_ROOT/docker/docker-compose.dev.yml"
COPY_NAME_PATTERN='^accounter_prod_[0-9]{8}_[0-9]{4}$'
LOCKDOWN_SQL="$REPO_ROOT/scripts/prod-copy-lockdown.sql"
# The role the server connects to a copy as. Its password is well known on purpose, like the dev
# container's postgres login: the container only listens on loopback (assert_loopback_only).
APP_ROLE="accounter_local_app"
# Pinned by digest, not a tag: this image receives the production password and every row, and a
# tag can be moved to other code. Renovate updates the digest (renovate.json, customManagers).
PG_CLIENT_IMAGE="postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5"

die() {
  echo "error: $*" >&2
  exit 1
}
info() { echo "==> $*" >&2; }

compose() { docker compose -f "$COMPOSE_FILE" "$@" 2> >(grep -v 'attribute `version` is obsolete' >&2); }

local_db_container() {
  info "Starting the local dev Postgres container (waits until it accepts connections)"
  compose up -d --wait db > /dev/null
  local id
  id="$(compose ps -q db)"
  [[ -n "$id" ]] || die "could not find the local db container"
  echo "$id"
}

# The copy holds real data and the dev container's password is the well-known `postgres`, so
# refuse to restore into a container whose port is reachable from other machines.
assert_loopback_only() {
  local container="$1" bindings
  bindings="$(docker port "$container" 5432/tcp || true)"
  if grep -vqE '^(127\.0\.0\.1|\[::1\]):' <<< "$bindings"; then
    die "the local db port is published on a non-loopback address:
$bindings
Bind it to 127.0.0.1 in docker/docker-compose.dev.yml (\"127.0.0.1:5432:5432\") and re-run."
  fi
}

local_psql() {
  local container="$1"
  shift
  docker exec "$container" psql -U postgres -v ON_ERROR_STOP=1 "$@"
}

cmd_list() {
  local container
  container="$(local_db_container)"
  local_psql "$container" -d postgres -Atc "
    SELECT datname || '  ' || pg_size_pretty(pg_database_size(datname))
    FROM pg_database WHERE datname ~ '$COPY_NAME_PATTERN' ORDER BY datname"
}

# Hand every object in the copy to APP_ROLE, then prove that it took: nothing in accounter_schema
# is left to a role that skips RLS, and APP_ROLE is refused a read without a business context.
# Neither check prints a row of the copy.
lockdown_copy() {
  local container="$1" name="$2"
  info "Locking down $name: objects owned by, and the server connecting as, $APP_ROLE"
  docker exec -i "$container" psql -U postgres -v ON_ERROR_STOP=1 -q -d "$name" < "$LOCKDOWN_SQL" > /dev/null

  local bypass_owned
  bypass_owned="$(local_psql "$container" -d "$name" -Atc "
    SELECT count(*) FROM (
      SELECT relowner AS owner FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'accounter_schema'
      UNION ALL SELECT proowner FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'accounter_schema'
      UNION ALL SELECT typowner FROM pg_type t
        JOIN pg_namespace n ON n.oid = t.typnamespace WHERE n.nspname = 'accounter_schema'
      UNION ALL SELECT nspowner FROM pg_namespace WHERE nspname = 'accounter_schema'
    ) o JOIN pg_roles r ON r.oid = o.owner WHERE r.rolsuper OR r.rolbypassrls")"
  [[ "$bypass_owned" == "0" ]] \
    || die "$bypass_owned objects in $name still belong to a role that bypasses RLS"

  # Over TCP with the password, the way the server connects. The output is only ever the error.
  local probe
  probe="$(docker exec -e PGPASSWORD="$APP_ROLE" "$container" \
    psql -h 127.0.0.1 -U "$APP_ROLE" -d "$name" -Atc 'SELECT 1 FROM accounter_schema.charges LIMIT 1' 2>&1 || true)"
  grep -q 'No business context set' <<< "$probe" \
    || die "$APP_ROLE was not refused a read of $name without a business context; tenant isolation is not enforced"
  info "Tenant isolation is enforced for $APP_ROLE"
}

# pg_restore copies the rows but not the planner statistics, and autovacuum takes its time to get to
# a freshly loaded database. Until it does, the planner takes every table for nearly empty and picks
# plans that never finish on real volumes: the charges page filtered to financial charges times out.
# ANALYZE rebuilds the statistics in seconds.
analyze_copy() {
  local container="$1" name="$2"
  info "Rebuilding planner statistics for $name (ANALYZE)"
  local_psql "$container" -q -d "$name" -c 'ANALYZE' > /dev/null
}

assert_copy_exists() {
  local container="$1" name="$2"
  [[ -n "$(local_psql "$container" -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$name'")" ]] \
    || die "no local database named $name (see: yarn db:fetch-prod list)"
}

cmd_lockdown() {
  local name="${1:-}"
  [[ "$name" =~ $COPY_NAME_PATTERN ]] || die "refusing to lock down '$name': only accounter_prod_YYYYMMDD_HHMM copies"
  local container
  container="$(local_db_container)"
  assert_copy_exists "$container" "$name"
  lockdown_copy "$container" "$name"
}

# Apply the repo's migrations to a copy, then lock it down again.
#
# They run as postgres, not APP_ROLE. FORCE ROW LEVEL SECURITY holds the tables' owner to the
# policies too, so a migration that reads or writes tenant rows (a backfill, a data fix) is refused
# without a business context, and some need a superuser (CREATE EXTENSION). Production migrates as a
# role that RLS does not apply to, for the same reason. The lockdown afterwards hands APP_ROLE what
# the migrations created and checks the copy again.
#
# The connection is passed inline, so no .env can point the migrations elsewhere (the env loader never
# overrides a variable that is already set).
migrate_copy() {
  local container="$1" name="$2"
  local port
  port="$(docker port "$container" 5432/tcp | head -n 1)"
  port="${port##*:}"
  [[ "$port" =~ ^[0-9]+$ ]] || die "could not tell which local port the db container publishes"

  info "Migrating $name as postgres"
  (
    cd "$REPO_ROOT"
    POSTGRES_HOST=127.0.0.1 POSTGRES_PORT="$port" POSTGRES_DB="$name" \
      POSTGRES_USER=postgres POSTGRES_PASSWORD=postgres POSTGRES_SSL=0 ENFORCE_LOCAL_DB=1 \
      yarn workspace @accounter-helper/migrations migration:run
  ) || die "migrating $name failed; it is left as the failed migration left it (run lockdown before serving it)"

  # A migration can add an index, and CREATE INDEX leaves an expression index without statistics.
  analyze_copy "$container" "$name"
  lockdown_copy "$container" "$name"
}

cmd_migrate() {
  local name="${1:-}"
  [[ "$name" =~ $COPY_NAME_PATTERN ]] || die "refusing to migrate '$name': only accounter_prod_YYYYMMDD_HHMM copies"
  local container
  container="$(local_db_container)"
  assert_loopback_only "$container"
  assert_copy_exists "$container" "$name"
  migrate_copy "$container" "$name"
}

cmd_analyze() {
  local name="${1:-}"
  [[ "$name" =~ $COPY_NAME_PATTERN ]] || die "refusing to analyze '$name': only accounter_prod_YYYYMMDD_HHMM copies"
  local container
  container="$(local_db_container)"
  assert_copy_exists "$container" "$name"
  analyze_copy "$container" "$name"
}

cmd_drop() {
  local name="${1:-}"
  [[ "$name" =~ $COPY_NAME_PATTERN ]] || die "refusing to drop '$name': only accounter_prod_YYYYMMDD_HHMM copies can be dropped"
  local container
  container="$(local_db_container)"
  docker exec "$container" dropdb -U postgres --if-exists "$name"
  info "Dropped $name"
}

# State for cleanup(), which runs on every exit -- success, failure or Ctrl-C -- so a failed run
# leaves no real data and no password behind.
SECRETS_DIR=""
DUMP_DIR=""
KEEP_DUMP=0
CONTAINER=""
CONTAINER_DUMP=""
COPY_NAME=""
SUCCEEDED=0
REACHED_PROD=0
# The firewall rule open_firewall() opened, while it may exist.
FIREWALL_RULE=""
FIREWALL_GROUP=""
FIREWALL_SERVER=""
# What a closed rule points at: an address reserved for documentation (RFC 5737), which no machine
# has. Never 0.0.0.0, which Azure reads as "every Azure service".
CLOSED_IP="192.0.2.1"

# Creates the rule, or changes it when it exists.
set_firewall_rule() {
  az postgres flexible-server firewall-rule create --only-show-errors --output none \
    --resource-group "$FIREWALL_GROUP" --server-name "$FIREWALL_SERVER" --name "$FIREWALL_RULE" \
    --start-ip-address "$1" --end-ip-address "$1"
}

# Let this machine's public IP through the production server's firewall, under your own rule.
open_firewall() {
  local servers ip user
  info "Looking up $PROD_DUMP_HOST in Azure"
  servers="$(az postgres flexible-server list --only-show-errors --output tsv \
    --query "[?fullyQualifiedDomainName=='$PROD_DUMP_HOST'].[resourceGroup, name]")" \
    || die "could not list the Azure Postgres servers; run: az login"
  [[ -n "$servers" ]] \
    || die "$PROD_DUMP_HOST is not in your current Azure subscription; pick its subscription with: az account set -s <name>"
  IFS=$'\t' read -r FIREWALL_GROUP FIREWALL_SERVER <<< "$servers"

  ip="$(curl -4fsS --max-time 10 https://api.ipify.org)" || die "could not find out your public IP (api.ipify.org)"
  [[ "$ip" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ && "$ip" != "0.0.0.0" ]] || die "api.ipify.org did not answer with an IPv4 address"

  user="$(id -un | tr -cd 'a-zA-Z0-9_-')"
  info "Opening the production firewall to $ip for this dump"
  # Set before the call: an interrupted create may still go through, and cleanup() must close it.
  FIREWALL_RULE="local-dump-${user}"
  set_firewall_rule "$ip" \
    || die "could not open the firewall (your Azure account needs permission to change the server's firewall rules)"
}

# Point the rule at an address nobody has. It is not deleted: the production server has a delete
# lock, which covers its firewall rules too, and allows changing them. One rule per person is reused,
# so they do not pile up. Azure refuses a change while another is in progress, so retry.
close_firewall() {
  [[ -n "$FIREWALL_RULE" ]] || return 0
  # A second Ctrl-C must not leave the rule behind.
  trap '' INT TERM HUP
  info "Closing the production firewall (rule $FIREWALL_RULE)"
  local attempt
  for attempt in 1 2 3; do
    if set_firewall_rule "$CLOSED_IP"; then
      FIREWALL_RULE=""
      break
    fi
    [[ "$attempt" == "3" ]] || sleep 5
  done
  trap 'exit 130' INT TERM HUP
  [[ -n "$FIREWALL_RULE" ]] || return 0
  echo "warning: THE PRODUCTION FIREWALL MAY STILL BE OPEN to your IP. Close it yourself:" >&2
  echo "      az postgres flexible-server firewall-rule create -g $FIREWALL_GROUP -s $FIREWALL_SERVER --name $FIREWALL_RULE --start-ip-address $CLOSED_IP --end-ip-address $CLOSED_IP" >&2
  return 1
}

cleanup() {
  [[ -n "$SECRETS_DIR" ]] && rm -rf "$SECRETS_DIR"
  if [[ -n "$CONTAINER" && -n "$CONTAINER_DUMP" ]]; then
    docker exec "$CONTAINER" rm -rf "$CONTAINER_DUMP" > /dev/null 2>&1 || true
  fi
  if [[ -n "$DUMP_DIR" && -e "$DUMP_DIR" ]] && [[ "$SUCCEEDED" != "1" || "$KEEP_DUMP" != "1" ]]; then
    rm -rf "$DUMP_DIR"
    [[ "$SUCCEEDED" == "1" ]] || echo "==> Removed the partial dump at $DUMP_DIR" >&2
  fi
  if [[ "$SUCCEEDED" != "1" && -n "$COPY_NAME" && -n "$CONTAINER" ]]; then
    docker exec "$CONTAINER" dropdb -U postgres --if-exists "$COPY_NAME" > /dev/null 2>&1 || true
    echo "==> Dropped the incomplete local database $COPY_NAME" >&2
  fi
  # Last, and it may take a while: everything above is local and quick.
  close_firewall || true
  # A firewall rule left open is the easiest thing to forget, and a failed run needs closing too.
  if [[ "$REACHED_PROD" == "1" ]]; then
    echo "==> If you opened the production firewall for this run, close it now:" >&2
    echo "      az postgres flexible-server firewall-rule create -g <resource-group> -s <server-name> --name <rule-name> --start-ip-address $CLOSED_IP --end-ip-address $CLOSED_IP" >&2
    echo "    (guide: \"Close the firewall\")" >&2
  fi
}

# pgpass fields escape '\' and ':' with a backslash.
pgpass_escape() {
  local value="${1//\\/\\\\}"
  printf '%s' "${value//:/\\:}"
}

cmd_fetch() {
  KEEP_DUMP="$1"
  local use_az="$2" manage_firewall="$3"
  trap cleanup EXIT
  trap 'exit 130' INT TERM HUP

  # The password prompt needs a person anyway. --az asks nothing, so without this check a script or
  # an AI agent could copy production on its own.
  [[ -t 0 ]] || die "run this from an interactive terminal: a person starts every copy of production"

  : "${PROD_DUMP_HOST:?set PROD_DUMP_HOST (see docs/operations/prod-db-local-copy.md)}"
  : "${PROD_DUMP_DB:?set PROD_DUMP_DB}"
  local tunnel_port="${PROD_DUMP_TUNNEL_PORT:-}"
  if [[ -n "$tunnel_port" ]]; then
    [[ "$tunnel_port" =~ ^[0-9]{1,5}$ ]] || die "PROD_DUMP_TUNNEL_PORT is not a port: $tunnel_port"
    manage_firewall=0
  fi
  if [[ "$use_az" == "1" || "$manage_firewall" == "1" ]]; then
    command -v az > /dev/null || die "--firewall and --az need the Azure CLI (az), which is not installed"
  fi
  if [[ "$manage_firewall" == "1" ]]; then
    command -v curl > /dev/null || die "--firewall and --az need curl, which is not installed"
  fi
  if [[ "$use_az" == "1" && -z "${PROD_DUMP_USER:-}" ]]; then
    PROD_DUMP_USER="$(az account show --query user.name --output tsv)" \
      || die "could not read your Azure account; run: az login"
  fi
  : "${PROD_DUMP_USER:?set PROD_DUMP_USER}"
  local port="${tunnel_port:-${PROD_DUMP_PORT:-5432}}"
  local sslmode="${PROD_DUMP_SSLMODE:-verify-full}"
  local image="${PROD_DUMP_PG_IMAGE:-$PG_CLIENT_IMAGE}"
  local backups_dir="${ACCOUNTER_BACKUPS_DIR:-$HOME/accounter-backups}"

  # Without certificate verification, anyone on the network path can pose as the server, relay the
  # login and then read (or write) production as this role. Only a local test server may skip it.
  if [[ "$sslmode" != "verify-full" ]]; then
    case "$PROD_DUMP_HOST" in
      localhost | 127.0.0.1 | ::1 | host.docker.internal) ;;
      *) die "PROD_DUMP_SSLMODE=$sslmode does not verify the server certificate; only verify-full is allowed for a remote host" ;;
    esac
  fi

  command -v docker > /dev/null || die "docker is not installed"
  mkdir -p "$backups_dir"
  chmod 700 "$backups_dir"
  backups_dir="$(cd "$backups_dir" && pwd -P)"
  case "$backups_dir/" in
    "$(cd "$REPO_ROOT" && pwd -P)/"*) die "ACCOUNTER_BACKUPS_DIR is inside the repo; the dump holds real data and must stay outside it" ;;
  esac

  local stamp copy_name dump_dir
  stamp="$(date +%Y%m%d_%H%M)"
  copy_name="accounter_prod_${stamp}"
  dump_dir="$backups_dir/prod-dump-${stamp}"
  [[ ! -e "$dump_dir" ]] || die "$dump_dir already exists (a fetch in the same minute?); wait a minute or remove it"

  local container
  container="$(local_db_container)"
  assert_loopback_only "$container"
  if [[ -n "$(local_psql "$container" -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$copy_name'")" ]]; then
    die "local database $copy_name already exists; wait a minute and re-run"
  fi

  local password
  if [[ "$use_az" == "1" ]]; then
    info "Getting an access token for $PROD_DUMP_USER from az"
    # The server checks the token only when a connection opens, so a long dump may outlive it.
    password="$(az account get-access-token --resource https://ossrdbms-aad.database.windows.net \
      --query accessToken --output tsv)" || die "could not get an access token; run: az login"
    [[ -n "$password" ]] || die "az returned an empty access token; run: az login"
  else
    read -rsp "Password for $PROD_DUMP_USER@$PROD_DUMP_HOST: " password
    echo
    [[ -n "$password" ]] || die "no password entered"
  fi
  SECRETS_DIR="$(mktemp -d)"
  printf '*:*:*:*:%s\n' "$(pgpass_escape "$password")" > "$SECRETS_DIR/pgpass"
  unset password

  local conninfo="host=$PROD_DUMP_HOST port=$port dbname=$PROD_DUMP_DB user=$PROD_DUMP_USER sslmode=$sslmode"
  # The client image's CA bundle holds Azure's roots (DigiCert Global Root G2, Microsoft RSA Root
  # Certificate Authority 2017). libpq accepts sslrootcert=system only with verify-full.
  if [[ "$sslmode" == "verify-full" ]]; then
    conninfo+=" sslrootcert=system"
  fi
  local remote=(docker run --rm --user "$(id -u):$(id -g)"
  -v "$SECRETS_DIR/pgpass":/run/pgpass:ro -e PGPASSFILE=/run/pgpass
  -v "$backups_dir":/out)
  if [[ -n "$tunnel_port" ]]; then
    info "Going through the tunnel at port $tunnel_port; the firewall stays as it is"
    # The tunnel ends on this machine, so in the container the server's name has to lead here. The
    # certificate is still checked for that name.
    if [[ "$(uname -s)" == "Linux" ]]; then
      # There, a container reaches this machine's 127.0.0.1 only when it shares its network.
      remote+=(--network host --add-host "$PROD_DUMP_HOST:127.0.0.1")
    else
      remote+=(--add-host "$PROD_DUMP_HOST:host-gateway")
    fi
  fi
  remote+=("$image")

  if [[ "$manage_firewall" == "1" ]]; then
    open_firewall
    info "Waiting for the firewall to let this machine through"
    local attempt ready_status reachable=0
    for attempt in {1..12}; do
      ready_status=0
      # -U is needed: the container has no name for our uid, and without one pg_isready never connects.
      "${remote[@]}" pg_isready -q -h "$PROD_DUMP_HOST" -p "$port" -U "$PROD_DUMP_USER" -d "$PROD_DUMP_DB" -t 5 \
        || ready_status=$?
      if [[ "$ready_status" == "0" ]]; then
        reachable=1
        break
      fi
      # 1: refusing connections for now, 2: no answer. Anything else is not about the firewall.
      [[ "$ready_status" == "1" || "$ready_status" == "2" ]] \
        || die "could not check whether $PROD_DUMP_HOST answers (pg_isready exit $ready_status)"
      sleep 5
    done
    [[ "$reachable" == "1" ]] \
      || die "$PROD_DUMP_HOST does not answer, though the firewall was opened (does a VPN send this traffic from another IP?)"
  elif [[ -z "$tunnel_port" ]]; then
    # Only then may someone have opened the firewall by hand.
    REACHED_PROD=1
  fi

  info "Checking that $PROD_DUMP_USER can read every tenant's rows"
  # can_bypass: the role reads every tenant's rows. more_than_read: it can also create roles or
  # databases or is a superuser or Azure admin -- more than a dump needs, so it gets a warning.
  local role_info can_bypass more_than_read
  role_info="$("${remote[@]}" psql "$conninfo" -AtF '|' -c "
    SELECT rolsuper OR rolbypassrls,
           rolsuper OR rolcreaterole OR rolcreatedb
             OR coalesce(pg_has_role(current_user, to_regrole('azure_pg_admin'), 'MEMBER'), false)
    FROM pg_roles WHERE rolname = current_user")" \
    || die "could not connect to $PROD_DUMP_HOST as $PROD_DUMP_USER; the error above says why (no answer: the firewall, or the tunnel; a rejected login or a certificate: the guide's Troubleshooting)"
  IFS='|' read -r can_bypass more_than_read <<< "$role_info"
  [[ "$can_bypass" == "t" ]] \
    || die "$PROD_DUMP_USER is subject to row-level security; tables use FORCE RLS, so the dump would fail. Use the accounter_dump role from the guide"
  if [[ "$more_than_read" == "t" ]]; then
    echo "warning: $PROD_DUMP_USER can do more than read production (superuser, Azure admin, CREATEROLE or" >&2
    echo "         CREATEDB). The dump only reads, but this login is worth far more if it leaks." >&2
    echo "         Set up the read-only accounter_dump role instead (guide: \"Which role\")." >&2
  fi

  info "Dumping production to $dump_dir"
  DUMP_DIR="$dump_dir"
  "${remote[@]}" pg_dump "$conninfo" -Fd -j 4 --no-owner --no-privileges -f "/out/prod-dump-${stamp}"
  [[ -f "$dump_dir/toc.dat" ]] || die "dump finished without toc.dat; it is incomplete"
  rm -rf "$SECRETS_DIR"
  SECRETS_DIR=""
  # The rest is local. If this fails, cleanup() tries again and repeats the warning.
  close_firewall || true

  info "Restoring into local database $copy_name"
  CONTAINER="$container"
  CONTAINER_DUMP="/tmp/prod-dump-${stamp}"
  docker cp "$dump_dir" "$container:$CONTAINER_DUMP" > /dev/null
  COPY_NAME="$copy_name"
  docker exec "$container" createdb -U postgres "$copy_name"
  local restore_status=0
  docker exec "$container" pg_restore -U postgres -d "$copy_name" --no-owner --no-privileges -j 4 \
    "$CONTAINER_DUMP" || restore_status=$?
  docker exec "$container" rm -rf "$CONTAINER_DUMP"
  CONTAINER_DUMP=""

  analyze_copy "$container" "$copy_name"

  info "Checking the restored copy"
  local_psql "$container" -d "$copy_name" -Atc "
    SELECT 'tables in accounter_schema: ' || count(*) FROM information_schema.tables WHERE table_schema = 'accounter_schema';
    SELECT 'tables with forced RLS:     ' || count(*) FROM pg_class WHERE relforcerowsecurity;
    SELECT 'latest migration:           ' || name FROM accounter_schema.migration ORDER BY date DESC LIMIT 1;"
  echo "latest migration in repo:   $(find "$REPO_ROOT/packages/migrations/src/actions" -maxdepth 1 -name '*.ts' -exec basename {} .ts \; | sort | tail -1)"

  lockdown_copy "$container" "$copy_name"

  SUCCEEDED=1
  if [[ "$KEEP_DUMP" == "1" ]]; then
    info "Kept the dump at $dump_dir -- it holds real data; delete it when done"
  else
    info "The local dump files are deleted on exit"
  fi

  if [[ "$restore_status" != "0" ]]; then
    echo "warning: pg_restore reported errors (exit $restore_status); see its output above." >&2
    echo "         Errors about Azure-only extensions or roles are expected and harmless." >&2
  fi

  cat << EOF

Done: production copy restored as local database '$copy_name'.
Run the server against it as $APP_ROLE, so a request sees only the businesses in its scope (pass
these inline; they win over .env, which may connect as postgres or turn on the dev-auth bypass or
tracing -- see the guide's "Use a copy"):

  POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_USER=$APP_ROLE \\
  POSTGRES_PASSWORD=$APP_ROLE POSTGRES_DB=$copy_name POSTGRES_SSL=0 \\
  ALLOW_DEV_AUTH=0 OTEL_ENABLED=0 \\
  yarn server:dev

Connected as postgres, a superuser, the server skips row-level security and sees every tenant.

If your branch has newer migrations than the copy (compare above), apply them with the script, not
as $APP_ROLE, which row-level security stops from changing tenant rows:

  yarn db:fetch-prod migrate $copy_name
EOF
}

case "${1:-}" in
  list) cmd_list ;;
  drop) cmd_drop "${2:-}" ;;
  lockdown) cmd_lockdown "${2:-}" ;;
  migrate) cmd_migrate "${2:-}" ;;
  analyze) cmd_analyze "${2:-}" ;;
  "" | --az | --firewall | --keep-dump)
    keep_dump=0
    use_az=0
    manage_firewall=0
    for arg in "$@"; do
      case "$arg" in
        --az)
          use_az=1
          manage_firewall=1
          ;;
        --firewall) manage_firewall=1 ;;
        --keep-dump) keep_dump=1 ;;
        *) die "unknown argument '$arg' (try --help)" ;;
      esac
    done
    cmd_fetch "$keep_dump" "$use_az" "$manage_firewall"
    ;;
  -h | --help) awk 'NR == 1 { next } /^#/ { sub(/^# ?/, ""); print; next } { exit }' "$0" ;;
  *) die "unknown argument '$1' (try --help)" ;;
esac
