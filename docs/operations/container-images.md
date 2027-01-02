# Container images

The API server, the MCP server and the service that
[draws the pages of a file](../../packages/page-pictures/README.md) run from container images, so
any host that runs containers can serve them. One file,
[`docker/Dockerfile`](../../docker/Dockerfile), has a target for each. The email gateway has
[its own](../../packages/email-ingestion-gateway/Dockerfile), because it needs Chromium.

A [release](releases.md) builds and starts them by itself, except for `page-pictures`, which nothing
uses yet.

## Build

From the repo root, with BuildKit (the default in current Docker):

```sh
docker build -f docker/Dockerfile --target server --build-arg RELEASE=$(git rev-parse HEAD) -t accounter-server .
```

```sh
docker build -f docker/Dockerfile --target mcp-server -t accounter-mcp-server .
```

```sh
docker build -f packages/email-ingestion-gateway/Dockerfile -t accounter-email-gateway .
```

```sh
docker build -f docker/Dockerfile --target page-pictures -t accounter-page-pictures .
```

- **No database is needed.** The server's SQL types come from a database, so the build starts its
  own Postgres, applies this commit's migrations and generates from that. It never connects to a
  deployed database.
- **No secrets go in.** `.dockerignore` keeps env files out, and the images take their settings when
  they start.
- `RELEASE` is the commit shown as `release` on every server log line, and in the `x-release` header
  of `/ready`.
- [`docker/release.hcl`](../../docker/release.hcl) builds the three images of a release at once, for
  the processors that servers have:
  `RELEASE=$(git rev-parse --short=9 HEAD) docker buildx bake -f docker/release.hcl`

## Run

| Image         | Port | Health check                                    | Settings                                         |
| ------------- | ---- | ----------------------------------------------- | ------------------------------------------------ |
| server        | 4000 | `/ready` (503 when the database is unreachable) | `packages/server/.env.template`                  |
| mcp-server    | 3100 | `/health`                                       | `packages/mcp-server/.env.template`              |
| email-gateway | 3000 | `/health`                                       | `packages/email-ingestion-gateway/.env.template` |
| page-pictures | 4010 | `/health` (200 once it has drawn a page)        | `packages/page-pictures/README.md`               |

- The process runs as an unprivileged user: `node`, or `pwuser` in the email gateway. Apart from the
  gateway's, it cannot change the application's files.
- **`page-pictures` opens files that strangers sent.** Give it no secrets, no way out to the network
  and a read-only file system, as the check below does, and let only the API server reach it. With
  [`MUST_NOT_REACH`](../../packages/page-pictures/README.md#closing-it-off) it makes sure itself
  that there is no way out.
- It receives the stop signal directly and finishes open requests before it exits, so give it time:
  Docker ends a container after 10 seconds unless `docker stop -t` says otherwise.
- **The server applies its migrations only when `MIGRATE_ON_START` is `1`.** It does so before it
  starts. Several servers may start at once: one of them does the work and the others wait. When a
  migration fails, the container stays up and answers every request with 500 and
  `migrations-failed`. Without the setting, run `yarn db:migrate` before starting a version that
  needs it.
- `POSTGRES_SSL=1` is needed for a database that requires TLS.

## Checks

The "Container images" workflow builds the images and runs `docker/smoke-test.sh` when a pull
request changes a Dockerfile, a migration, a dependency or the Node version. To run it locally:

```sh
sh docker/smoke-test.sh accounter-server accounter-mcp-server accounter-email-gateway accounter-page-pictures
```
