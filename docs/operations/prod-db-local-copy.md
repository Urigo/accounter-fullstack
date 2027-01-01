# Local copy of the production database

How to copy the production database (Azure Database for PostgreSQL, Flexible Server) into your local
dev Postgres, for testing against real data.

Each fetch creates a **new** local database named after the fetch time, such as
`accounter_prod_20261202_1309`. Earlier copies stay as they are until you drop them, so you can keep
an older snapshot next to a fresh one.

> **The copy holds real customer and bank data.** Nothing from a copy (rows, IDs, amounts, names)
> goes into code, tests, fixtures, PRs, issues or chat tools. See
> [Handling the data](#handling-the-data).

## Why not download the Azure backup?

Azure Flexible Server does not let you download its automated backups; it can only restore them into
a new server. The script uses `pg_dump` against the live server instead, which takes a consistent
snapshot. If you need the state of an earlier point in time, restore it into a temporary server
first (`az postgres flexible-server restore … --restore-time <ISO time>`), point the script at that
server, and delete the temporary server afterwards, since it bills like a full one.

## Prerequisites

- Docker running. The script brings up the local dev database from `docker/docker-compose.dev.yml`
  itself. `pg_dump`, `psql` and `pg_restore` run in a `postgres:18-alpine` container, pinned by
  digest in the script (`PG_CLIENT_IMAGE`), so no local Postgres client is needed.
- Unless you use `--firewall` or `--az`, which do this for you (see
  [Let the script handle the firewall](#let-the-script-handle-the-firewall)), or
  [a tunnel](#through-a-tunnel): your public IP allowed through the production server's firewall,
  under a rule named after you, so a forgotten one is easy to trace:

  ```sh
  az postgres flexible-server firewall-rule create -g "<resource-group>" -s "<server-name>" \
    --name "local-dump-$(whoami)" \
    --start-ip-address "<your-ip>" --end-ip-address "<your-ip>"
  ```

  Open it only from a network whose public IP is yours alone, such as your home connection. Office,
  café and hotel Wi-Fi, and mobile hotspots, share one public IP between many people, and the rule
  lets every one of them reach the production database's port. Close it as soon as the dump is done
  (see [Close the firewall](#close-the-firewall)).

- The production credentials below.

## Credentials

Keep them in a password manager. **Never** put them in a file inside the repo, and never in the root
`.env`, which must only point at a local database (see "Database safety" in the root `README.md`).

The connection details come from environment variables, set for that one command. The **password is
prompted for**, without echoing, unless you pass `--az` (see
[Sign in with Azure](#sign-in-with-azure)). It is not read from `PGPASSWORD`, so it never lands in
shell history. The script hands it to the Postgres client containers through a temporary pgpass file
that only you can read and that is deleted as soon as the dump finishes (or the run fails). It never
appears on a command line or in a container's environment (`docker inspect`).

| Variable                | Required | What                                                                                                                        |
| ----------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `PROD_DUMP_HOST`        | yes      | Production server host (`<server>.postgres.database.azure.com`)                                                             |
| `PROD_DUMP_DB`          | yes      | Production database name                                                                                                    |
| `PROD_DUMP_USER`        | yes      | The read-only `accounter_dump` role; see below. With `--az`, defaults to your Azure account                                 |
| `PROD_DUMP_PORT`        | no       | Default `5432`                                                                                                              |
| `PROD_DUMP_TUNNEL_PORT` | no       | The port of your machine where [a tunnel](#through-a-tunnel) to the server is open                                          |
| `PROD_DUMP_SSLMODE`     | no       | Default `verify-full`. Anything weaker is refused for a remote host; see below                                              |
| `PROD_DUMP_PG_IMAGE`    | no       | Default: the script's pinned `postgres:18-alpine`. Its major must be at least the server's. Pin a digest if you override it |
| `ACCOUNTER_BACKUPS_DIR` | no       | Where the dump is written. Default `~/accounter-backups`. The script refuses the repo dir                                   |

### Certificate verification

The script connects with `sslmode=verify-full sslrootcert=system`: it checks that the server's
certificate is signed by a trusted CA and issued for `PROD_DUMP_HOST`. With plain `require` the
connection is encrypted but the server is not authenticated, so anyone on the network path (public
Wi-Fi, a compromised router) could pose as the server, pass your login through to the real one, and
then read or change production as your role. The client image's CA bundle holds the roots Azure uses
(DigiCert Global Root G2 and Microsoft RSA Root Certificate Authority 2017).

`PROD_DUMP_SSLMODE` can be lowered only when `PROD_DUMP_HOST` is local (`localhost`, `127.0.0.1`,
`::1` or `host.docker.internal`), for testing the script against a local server.

### Which role

The tables use `FORCE ROW LEVEL SECURITY`, so the tenant-isolation policies apply even to the role
that owns them. A tenant-scoped role (such as the one the app connects with) sees no rows without
`app.current_business_id`, and `pg_dump` stops with:

```
ERROR:  query would be affected by row-level security policy for table "documents"
```

So the dump needs a role with `BYPASSRLS`. Use a dedicated one that can only read, not the server
admin role. The dump never writes, and a login typed on developer laptops should be worth as little
as possible if it leaks: the admin role can also change data and schema, and create roles. The
script checks the role before dumping. It stops if the role cannot read every tenant's rows, and
warns if it can do more than read (superuser, Azure admin, `CREATEROLE` or `CREATEDB`).

Do **not** work around this on production with `ALTER TABLE … NO FORCE ROW LEVEL SECURITY` or by
granting `BYPASSRLS` to the app's role: both switch off tenant isolation for the running app.

#### One-time setup: the `accounter_dump` role

The server admin creates it once. Connect as the admin, with the certificate checked:

```sh
docker run --rm -it postgres:18-alpine@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5 psql \
  "host=<server>.postgres.database.azure.com dbname=<database> user=<admin-user> sslmode=verify-full sslrootcert=system"
```

Then:

```sql
CREATE ROLE accounter_dump LOGIN BYPASSRLS;
\password accounter_dump
GRANT pg_read_all_data TO accounter_dump;
ALTER ROLE accounter_dump SET default_transaction_read_only = on;
```

- `\password` prompts for the new password and sends only its hash, so the password does not land in
  the server's logs or your shell history, as it would with `CREATE ROLE … PASSWORD '…'`.
- `pg_read_all_data` lets it read every table, including ones that later migrations add. It cannot
  write, and `default_transaction_read_only` makes every session read-only as a second guard.
- If `GRANT pg_read_all_data` is refused
  (`Only roles with the ADMIN option on role "pg_read_all_data" may grant this role`), grant read
  access to the schema instead. Run this as the role that runs the migrations, so the default
  privileges cover the tables they add later:

  ```sql
  GRANT USAGE ON SCHEMA accounter_schema TO accounter_dump;
  GRANT SELECT ON ALL TABLES IN SCHEMA accounter_schema TO accounter_dump;
  GRANT SELECT ON ALL SEQUENCES IN SCHEMA accounter_schema TO accounter_dump;
  ALTER DEFAULT PRIVILEGES IN SCHEMA accounter_schema GRANT SELECT ON TABLES TO accounter_dump;
  ALTER DEFAULT PRIVILEGES IN SCHEMA accounter_schema GRANT SELECT ON SEQUENCES TO accounter_dump;
  ```

- Keep its password in the team's password manager, shared only with whoever fetches copies, and
  change it (`\password accounter_dump` as the admin) when one of them leaves.
- Granting `BYPASSRLS` needs Postgres 16 or later when the admin is not a superuser, which on Azure
  it is not. If the server refuses a statement, use the admin role until it can be set up; the
  script works with it and warns.

### Let the script handle the firewall

With `--firewall`, the script opens the server to your public IP, under a rule named
`local-dump-<you>`, and closes it as soon as the dump is written, before the restore. Run `az login`
once, then:

```sh
PROD_DUMP_HOST="<server>.postgres.database.azure.com" \
  PROD_DUMP_DB="<database>" \
  PROD_DUMP_USER="accounter_dump" \
  yarn db:fetch-prod --firewall
```

A run that fails or is stopped with Ctrl-C closes the rule too. If closing fails, the script prints
the command to run; a killed process or a lost connection can also leave the rule open, so
[check for open rules](#close-the-firewall) after one.

- Your Azure account must be allowed to list the server and change its firewall rules, and the
  server must be in the current subscription (`az account set -s <name>`).
- The script asks `api.ipify.org` for your public IP.
- Run it only from a network whose public IP is yours alone (see [Prerequisites](#prerequisites)).

### Sign in with Azure

`--az` handles the firewall like `--firewall`, and also replaces the password with a short-lived
token from the Azure CLI:

```sh
PROD_DUMP_HOST="<server>.postgres.database.azure.com" \
  PROD_DUMP_DB="<database>" \
  yarn db:fetch-prod --az
```

The role is the account `az` is signed in as; set `PROD_DUMP_USER` if its Postgres role has another
name. The token goes through the same temporary pgpass file as a password.

Access to the server in Azure is not a login on the database: without one, the script stops with
`password authentication failed`. To set it up once, the server needs a Microsoft Entra admin
(portal: the server, Authentication):

- Choose **PostgreSQL and Microsoft Entra authentication**. With "Microsoft Entra authentication
  only", Accounter's own server can no longer sign in to the database.
- The admin has full control of the database with that one account. Add one person who has two-step
  verification, not everyone who fetches copies.
- Turning this on can restart the server, so do it when nobody is working.

That admin connects to the database named `postgres`, the only one with this function, and runs:

```sql
SELECT * FROM pgaadauth_create_principal('<azure-account>', false, true);
GRANT pg_read_all_data TO "<azure-account>";
ALTER ROLE "<azure-account>" BYPASSRLS;
ALTER ROLE "<azure-account>" SET default_transaction_read_only = on;
```

`false, true` means: not an admin, and only with two-step verification. The server's password admin
cannot create such a login.

Once everyone who fetches copies signs in this way, drop `accounter_dump`, so that no shared
password is left.

### Through a tunnel

A production server without a public address, or whose firewall should stay closed, can be reached
through a tunnel. Open one to a port of your machine, for example with SSH through a machine in the
server's private network:

```sh
ssh -N -L 127.0.0.1:55432:<server>.postgres.database.azure.com:5432 <machine>
```

Then tell the script the port, for that one command:

```sh
PROD_DUMP_TUNNEL_PORT=55432 \
  PROD_DUMP_HOST="<server>.postgres.database.azure.com" \
  PROD_DUMP_DB="<database>" \
  yarn db:fetch-prod --az
```

- The script leaves the firewall alone then, also with `--az` or `--firewall`.
- `PROD_DUMP_HOST` stays the server's own name. Its certificate is checked for that name, so the
  machine in between can neither read nor change what passes through.
- Let the tunnel listen on `127.0.0.1`, as above. On any other address, your whole network could use
  it.

## Fetch a new copy

```sh
PROD_DUMP_HOST="<server>.postgres.database.azure.com" \
  PROD_DUMP_DB="<database>" \
  PROD_DUMP_USER="accounter_dump" \
  yarn db:fetch-prod
```

It asks for the password (or, with `--az`, gets a token), then:

1. starts the local dev database, waits until it accepts connections, and refuses to go on if its
   port is reachable from other machines (see [Handling the data](#handling-the-data));
2. checks that the role can read every tenant's rows, and warns if it can do more than read;
3. dumps production into `~/accounter-backups/prod-dump-<timestamp>/` (`pg_dump -Fd -j 4`);
4. creates `accounter_prod_<timestamp>` locally and restores into it;
5. runs `ANALYZE` on it. A restore carries no planner statistics, and without them the planner picks
   plans that never finish on real volumes (the charges page filtered to financial charges times
   out);
6. prints the table count, the number of tables with forced RLS, and the latest applied migration
   next to the newest migration in the repo;
7. locks the copy down so it enforces tenant isolation (see [Tenant isolation](#tenant-isolation)),
   and stops if it cannot prove that it does;
8. deletes the dump files.

If the run fails or you stop it, the script removes the partial dump and the incomplete local
database. Pass `--keep-dump` to keep the dump files after a successful run (for example to restore
them again later); delete them yourself when done. The script never writes to the production server.

### Close the firewall

With `--firewall` or `--az` the script closes its own rule. Without them, the script reminds you on
every exit, failed runs included, but cannot close the rule itself. Close it as soon as the dump is
done.

The production server has a delete lock, which also stops its firewall rules from being deleted
(`ScopeLocked`). Leave the lock on, and point the rule at `192.0.2.1` instead, an address reserved
for documentation that no machine has. Never use `0.0.0.0`: Azure reads it as "every Azure service".

```sh
az postgres flexible-server firewall-rule create -g "<resource-group>" -s "<server-name>" \
  --name "local-dump-<you>" --start-ip-address 192.0.2.1 --end-ip-address 192.0.2.1
```

To find rules that were left open (yours or anyone's), list those that point anywhere else; there
should be none between fetches:

```sh
az postgres flexible-server firewall-rule list -g "<resource-group>" -s "<server-name>" \
  --query "[?starts_with(name, 'local-dump-') && startIpAddress!='192.0.2.1'].{name:name, ip:startIpAddress}" \
  -o table
```

## Use a copy

Point the server at the copy for that command, with the local settings inline. Values set on the
command line win over your `.env` files:

```sh
POSTGRES_HOST=localhost POSTGRES_PORT=5432 POSTGRES_USER=accounter_local_app \
  POSTGRES_PASSWORD=accounter_local_app POSTGRES_DB=accounter_prod_20261202_1309 POSTGRES_SSL=0 \
  ALLOW_DEV_AUTH=0 OTEL_ENABLED=0 \
  yarn server:dev
```

- **`POSTGRES_USER=accounter_local_app`, not `postgres`.** As `postgres` the server sees every
  tenant's rows, whatever business is in scope. See [Tenant isolation](#tenant-isolation).

- **`ALLOW_DEV_AUTH=0`.** Your `.env` may turn on the `X-Dev-Auth` bypass for local work, which lets
  a request act as any user by naming their ID. Against a copy that means production's users and
  data. The server listens on every network interface, not only `localhost`, so anyone on the same
  network can send it requests: keep the bypass off, and run a copy only on a network you trust.
- **`OTEL_ENABLED=0`.** With tracing on, the server sends traces of the copy's requests to whatever
  collector your `.env` names, which may be a shared one.
- **Migrations.** If the script shows that your branch has newer migrations than the copy, apply
  them with:

  ```sh
  yarn db:fetch-prod migrate accounter_prod_20261202_1309
  ```

  Do not run `migration:run` as `accounter_local_app`; it fails. The migrator starts with
  `CREATE SCHEMA IF NOT EXISTS`, which needs `CREATE` on the database. And
  `FORCE ROW LEVEL SECURITY` holds the tables' owner to the policies too, so a migration that reads
  or writes tenant rows (a backfill, a data fix) is refused without a business context. `migrate`
  runs the migrations as `postgres`, with the connection inline so no `.env` can point them
  elsewhere, then locks the copy down again: what they created is handed to `accounter_local_app`,
  and both checks run again (see [Tenant isolation](#tenant-isolation)).

- **Tests do not use the copy.** DB-backed tests always run against their own `accounter_test`.
- **Seeds refuse it.** `yarn seed:staging-demo` refuses any database whose name carries `prod`, so
  it cannot wipe a copy.
- **Login.** Sign in at your local server with a link to your own address: run it with
  `EMAIL_PROVIDER=console`, which prints the link in the server's log instead of sending it (see
  `packages/server/.env.template`). If that opens `/welcome`, the copy does not know your address:
  set `email` of your row in `user_accounts`, **in the copy**.

### Tenant isolation

Tenants are kept apart by row-level security: each table's `tenant_isolation` policy shows only the
rows whose `owner_id` is in the request's business scope, which the server sets per request
(`app.current_business_id`, `app.current_business_scope`). Postgres skips those policies for a
superuser or a `BYPASSRLS` role, `FORCE ROW LEVEL SECURITY` or not, and a view runs with the rights
of the role that owns it.

The restore (`--no-owner`) leaves every object owned by `postgres`, a superuser. Left like that, a
server connected as `postgres` showed every business whatever scope was selected, and even a server
connected as an ordinary role would read every tenant through the views (`extended_charges`,
`extended_tags`, …), because `postgres` owns them.

So the script locks every copy down (`scripts/prod-copy-lockdown.sql`), mirroring production, where
the app connects as, and the objects belong to, roles that RLS applies to:

- it creates the role `accounter_local_app` (once per container; not a superuser, no `BYPASSRLS`,
  password `accounter_local_app`; the container only listens on `127.0.0.1`);
- it hands the schema and every table, view, sequence, function and type in it to that role;
- it then checks that nothing in `accounter_schema` still belongs to a role that skips RLS, and that
  `accounter_local_app` is refused a read without a business context. The fetch stops, and the copy
  is dropped, if either check fails.

`yarn db:fetch-prod migrate` locks the copy down again after migrating it. Copies fetched before
this step, and copies you changed as `postgres` some other way, can be locked down in place:

```sh
yarn db:fetch-prod lockdown accounter_prod_20261202_1309
```

It is safe to run again. The server also logs `db-role-bypasses-rls` at startup when it connects as
a role that skips RLS. Against the dev database that is expected; against a copy it means the
`POSTGRES_USER` above was not used.

Some admin work needs to see every tenant, such as finding your user to set its `email` (see Login
above). Do that in `psql` as `postgres`, not through the server.

## Handling the data

- **Only you can reach the copy.** The dev container's password is the well-known `postgres`, so
  `docker/docker-compose.dev.yml` publishes its port on `127.0.0.1` only, and the script refuses to
  restore into a container that listens on any other address. If you started the container before
  that change, `docker compose -f docker/docker-compose.dev.yml up -d --wait db` recreates it (the
  data directory is kept).
- **Dump files stay private and short-lived.** They are written outside the repo, readable by you
  only (`umask 077`, directory mode `700`), and deleted when the run ends. Keep full-disk encryption
  (FileVault) on.
- **Drop copies you no longer need** (`yarn db:fetch-prod drop <name>`). A copy is a snapshot of
  real data; old ones are a liability, not a backup.
- **Do not share it.** No pasting rows, screenshots or query results into PRs, issues, chat tools or
  AI prompts, and no fixtures or tests built from it. Tests use their own `accounter_test` database.
- **Claude Code sessions do not query it.** A session in this repo reaches the local server with the
  same password as the dev database, and whatever it reads goes into the conversation. A hook
  (`.claude/hooks/deny-prod-copy-access.mjs`) denies any shell command that names a copy, apart from
  `yarn db:fetch-prod drop <name>` on its own. It denies fetching with `--az` too, so that no
  session copies production with your Azure login. It cannot see a server you pointed at a copy
  yourself, so do not ask a session to exercise the app while it runs against one.

## List and drop copies

```sh
yarn db:fetch-prod list                                  # name and size of each copy
yarn db:fetch-prod drop accounter_prod_20261202_1309     # drop one
yarn db:fetch-prod lockdown accounter_prod_20261202_1309 # enforce tenant isolation on one
yarn db:fetch-prod migrate accounter_prod_20261202_1309  # apply new migrations, then lock down
yarn db:fetch-prod analyze accounter_prod_20261202_1309  # rebuild planner statistics on one
```

`migrate` also runs `ANALYZE` after the migrations. Run `analyze` yourself on a copy fetched before
the script did it, or after changing many rows in one.

`drop` only accepts names of the form `accounter_prod_YYYYMMDD_HHMM`, so it cannot drop the dev
database or anything else.

## Troubleshooting

| Symptom                                                                              | Cause and fix                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `could not connect to … as …` after a timeout                                        | Your IP is not in the server's firewall rules, or the host is wrong.                                                                                                                                                 |
| `password authentication failed for user …`                                          | The password is wrong or, with `--az`, your Azure account has no login on the database: see [Sign in with Azure](#sign-in-with-azure), or use `--firewall` with `accounter_dump`.                                    |
| `… is subject to row-level security`                                                 | The role is tenant-scoped. Use the `accounter_dump` role (see [Which role](#which-role)).                                                                                                                            |
| `certificate verify failed` or `server certificate for "…" does not match host name` | `PROD_DUMP_HOST` must be the server's own name (`<server>.postgres.database.azure.com`), not an IP or an alias. If it is, the certificate is not what Azure serves: stop and find out why before going on.           |
| `permission denied for table …` (or schema, or sequence)                             | `accounter_dump` was set up with the per-schema grants and cannot read that object, for example a table created by a role other than the one that ran `ALTER DEFAULT PRIVILEGES`. Grant `SELECT` on it as its owner. |
| `pg_dump: error: server version mismatch`                                            | The server runs a newer major than the client image. Set `PROD_DUMP_PG_IMAGE=postgres:<major>-alpine@<digest>`, with the digest from `docker buildx imagetools inspect postgres:<major>-alpine`.                     |
| `pg_restore` warns about extensions or roles                                         | Azure-only extensions and roles (`azure_pg_admin`, …) do not exist locally. Harmless while the table count looks right.                                                                                              |
| `the local db port is published on a non-loopback address`                           | The dev container still listens on all interfaces. Recreate it from the current compose file: `docker compose -f docker/docker-compose.dev.yml up -d --wait db`.                                                     |
| `run this from an interactive terminal`                                              | A person starts every copy of production, with `--az` too. Run the script in a terminal, not from CI, a pipe or an AI agent.                                                                                         |
| `… already exists (a fetch in the same minute?)`                                     | Names have minute resolution. Wait a minute and run again.                                                                                                                                                           |
| Running the steps by hand: `createdb: … socket … failed`                             | The container had just started and Postgres was not ready yet. Start it with `docker compose -f docker/docker-compose.dev.yml up -d --wait db`, which waits for the healthcheck.                                     |
| Running the steps by hand: `directory "…" is not empty`                              | A failed `pg_dump -Fd` left a partial directory behind. Delete it before running again. The script always writes to a new timestamped directory.                                                                     |
