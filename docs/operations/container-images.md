# Container images

The API server and the MCP server run from container images, so any host that runs containers can
serve them. One file, [`docker/Dockerfile`](../../docker/Dockerfile), has a target for each. The
email gateway has [its own](../../packages/email-ingestion-gateway/Dockerfile), because it needs
Chromium.

## Build

From the repo root, with BuildKit (the default in current Docker):

```sh
docker build -f docker/Dockerfile --target server --build-arg RELEASE=$(git rev-parse HEAD) -t accounter-server .
```

```sh
docker build -f docker/Dockerfile --target mcp-server -t accounter-mcp-server .
```

- **No database is needed.** The server's SQL types come from a database, so the build starts its
  own Postgres, applies this commit's migrations and generates from that. It never connects to a
  deployed database.
- **No secrets go in.** `.dockerignore` keeps env files out, and the images take their settings when
  they start.
- `RELEASE` is the commit shown as `release` on every server log line.

## Run

| Image      | Port | Health check                                    | Settings                            |
| ---------- | ---- | ----------------------------------------------- | ----------------------------------- |
| server     | 4000 | `/ready` (503 when the database is unreachable) | `packages/server/.env.template`     |
| mcp-server | 3100 | `/health`                                       | `packages/mcp-server/.env.template` |

- The process runs as the unprivileged user `node` and cannot change the application's files.
- It receives the stop signal directly and finishes open requests before it exits.
- **Migrations are not part of these images.** Run `yarn db:migrate` before starting a server
  version that needs them.
- `POSTGRES_SSL=1` is needed for a database that requires TLS.

## Checks

The "Container images" workflow builds both images and runs `docker/smoke-test.sh` when a pull
request changes a Dockerfile, a dependency or the Node version. To run it locally:

```sh
sh docker/smoke-test.sh accounter-server accounter-mcp-server
```
