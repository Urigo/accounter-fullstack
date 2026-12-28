# MCP Server — Local Development

How to run `@accounter/mcp-server` on your own computer and connect an assistant to it. To connect a
client to the production server, see [`connecting-clients.md`](./connecting-clients.md).

For the server's own configuration reference see [`packages/mcp-server/README.md`](../README.md);
for incident handling see [`operations-runbook.md`](./operations-runbook.md).

- [An assistant on your computer](#an-assistant-on-your-computer), such as Claude Code, Cursor or a
  script: everything runs on localhost, and you sign in at your own Accounter. Start here.
- [Claude Desktop or claude.ai](#claude-desktop-or-claudeai): they call the connector from
  Anthropic's servers, so it needs a public address.
- No sign-in at all, to call the tools from a script:
  [local dev-auth mode](../README.md#local-dev-auth-mode-no-sign-in).

## An assistant on your computer

1. Turn on sign-in at Accounter in the server, the web app and this package. Make a secret with the
   command in [`.env.template`](../.env.template), the same for both servers.

   In `packages/server/.env`:

   ```bash
   FRONTEND_URL=http://localhost:3001
   AUTH_PUBLIC_URL=http://localhost:4000
   EMAIL_PROVIDER=console
   MCP_RESOURCE_URL=http://localhost:3100/mcp
   MCP_SERVER_SECRET=your-secret
   ```

   In `packages/client/.env`:

   ```bash
   AUTH_SESSIONS=1
   ```

   In `packages/mcp-server/.env`:

   ```bash
   MCP_PUBLIC_BASE_URL=http://localhost:3100
   GRAPHQL_UPSTREAM_URL=http://localhost:4000/graphql
   AUTH_PUBLIC_URL=http://localhost:4000
   MCP_SERVER_SECRET=your-secret
   ```

2. Start the three of them:

   ```bash
   yarn server:dev
   yarn client:dev
   yarn workspace @accounter/mcp-server dev
   ```

3. Open <http://localhost:3001>, enter your address and open the sign-in link. With
   `EMAIL_PROVIDER=console` nothing is sent: the email is in the log of the server. An address with
   no membership opens the onboarding page: `yarn local:tenant --owner-email you@example.com`
   creates a business that it owns.
4. Add the connector. In Claude Code:

   ```bash
   claude mcp add --transport http accounter-local http://localhost:3100/mcp
   ```

   Then run `/mcp` in a session, choose `accounter-local` and authenticate. Accounter opens in the
   browser and asks what the assistant may do.

A script needs no OAuth: make an access token on the account page (<http://localhost:3001/account>)
and send it as the bearer token.

## Claude Desktop or claude.ai

Their custom connectors require an **HTTPS** URL — a plain `http://localhost:3100/mcp` connector is
rejected outright — and register and trade tokens from Anthropic's servers. The steps below put a
tunnel in front of the MCP server and sign in with the production Auth0 tenant, so nothing else has
to be public. They need the two Auth0 variables in `packages/mcp-server/.env`, **without**
`AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET`:

```bash
AUTH0_ISSUER_URL=https://your-tenant.us.auth0.com/
AUTH0_AUDIENCE=https://api.accounter.com
```

Signing in at your own Accounter from there takes three public addresses under one domain, because
the browser sends the session cookie of the API only within one site: a named tunnel for the web
app, the API and the MCP server each, for example `app.`, `api.` and `mcp.dev.example.com`. Quick
tunnels do not do, since each one is a site of its own.

> A stdio→HTTP bridge (e.g. `supergateway`) does **not** work. Those bridges have no OAuth client;
> they receive the server's `401` challenge, give up, and exit — surfacing in Claude as the generic
> "Server disconnected".

### 1. Start the upstream and the server

```bash
# Accounter GraphQL server must be reachable (default GRAPHQL_UPSTREAM_URL)
yarn workspace @accounter/server dev # http://localhost:4000/graphql

yarn workspace @accounter/mcp-server dev # http://localhost:3100
curl http://localhost:3100/health        # → {"status":"ok",...}
```

### 2. Start the HTTPS tunnel

```bash
brew install cloudflared
cloudflared tunnel --url http://localhost:3100
```

It prints a hostname such as `https://clip-austin-cohen-threaded.trycloudflare.com`. Keep this
process running — the connector is unreachable without it.

> **Quick tunnels get a new hostname on every restart.** Each rotation silently invalidates both
> `MCP_PUBLIC_BASE_URL` and the connector URL in Claude. If you restart `cloudflared`, redo steps 3
> and 5. For repeated work, a named tunnel (`cloudflared tunnel create`) gives a stable hostname.

Recovering the current hostname without the tunnel's own output:

```bash
PORT=$(lsof -nP -a -p "$(pgrep -f 'cloudflared tunnel')" -iTCP -sTCP:LISTEN \
  | awk 'NR>1{split($9,a,":"); print a[length(a)]}')
curl -s "http://127.0.0.1:$PORT/metrics" | grep -oE "[a-z0-9-]+\.trycloudflare\.com" | sort -u
```

### 3. Point the server at the tunnel origin

In `packages/mcp-server/.env`:

```bash
MCP_PUBLIC_BASE_URL=https://clip-austin-cohen-threaded.trycloudflare.com
```

**`MCP_PUBLIC_BASE_URL` is an origin — scheme and host, no path.** The server builds the OAuth
`resource` identifier as `${MCP_PUBLIC_BASE_URL}/mcp` and serves the metadata at
`/.well-known/oauth-protected-resource/mcp` (and at the root alias
`/.well-known/oauth-protected-resource` for clients that probe the origin). The `resource` value
must match the connector URL including `/mcp`.

The connector URL in step 5 also includes `/mcp`.

Restart the server; `.env` is only read at startup.

### 4. Use the production Claude connector app

There is no separate Auth0 tenant for development: local development uses the production tenant and
audience. Reuse the production Claude connector app, "Accounter MCP server"
(`YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`). Its configuration is recorded in
[`connecting-clients.md`](./connecting-clients.md#tenant-configuration-record).

- Claude's connector connects from Anthropic's side, so a local MCP server needs the public tunnel
  URL from step 2. The callback stays `https://claude.ai/api/mcp/auth_callback`, so no Auth0 change
  is needed.
- Tokens issued this way are **real production tokens** for your own account, valid against the
  production API. Treat them as production credentials.
- Your production Auth0 `sub` must be mapped in your local `user_accounts.auth0_user_id` (an account
  with memberships in `business_users`), or calls fail as not authorized.
- **Never modify the production Auth0 apps** (callbacks, grant types, refresh-token settings) for
  local testing.
- If a dedicated dev tenant is introduced later, create a separate app there instead, following
  [Adding another static-client MCP host](./connecting-clients.md#adding-another-static-client-mcp-host).

### 5. Add the connector in Claude Desktop

**Settings → Connectors → Add custom connector**

| Field                 | Value                                         |
| --------------------- | --------------------------------------------- |
| Name                  | `Accounter (local)`                           |
| Remote MCP server URL | `https://<tunnel-host>/mcp` — **with** `/mcp` |
| OAuth Client ID       | `YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`            |
| OAuth Client Secret   | leave empty — the app is a public client      |

Connect, and complete the Auth0 login in the browser.

### 6. Verify

```bash
BASE=https://clip-austin-cohen-threaded.trycloudflare.com

curl -s -o /dev/null -w '%{http_code}\n' "$BASE/health"  # 200
curl -s "$BASE/.well-known/oauth-protected-resource/mcp" # resource == $BASE/mcp
curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/mcp" \
  -H 'Content-Type: application/json' -d '{}' # 401

curl -s http://localhost:3100/metrics # after a tool call
```

`resource` must equal the connector URL, including `/mcp`. A healthy connector shows entries under
`requestsTotal` (e.g. `accounter_query|success`) and nothing new in `authFailuresTotal`.

#### End-to-end business scoping

Worth checking once from a real client, because a broken scope still returns plausible-looking data
— it is just the wrong (wider) set. Ask Claude to run the three steps below and inspect the replies.

1. **Discover** — "which businesses do I have in Accounter?". Claude answers from the server's
   instructions, which name each business you act for; no tool call is needed.
2. **Scope a call** — "list the tags of Acme Ltd" (one of those names). The call should carry
   `business` with that name or its id. With several businesses and no `business`, the tool must
   refuse and list them rather than pick one.
3. **Negative check** — ask for a business id you do not belong to (any random UUID). It must come
   back as an error that starts `VALIDATION_ERROR` and lists the businesses you do act for. A
   successful reply, or an empty-but-successful one, means the id was silently dropped instead of
   refused — the failure mode scope validation exists to prevent.

To confirm the header itself is doing the work rather than the MCP-side check, tail the GraphQL
server and check `app.current_business_scope` is set per request. Note that
`parseBusinessScopeHeader` requires strict UUIDs upstream, so a dev database seeded with non-UUID
business ids will fail every scoped call with an `UPSTREAM_ERROR`.

### 7. Shutting down

Stop `cloudflared` when you are not actively testing — the quick tunnel publishes your local server
on the public internet. It is auth-gated, but it proxies to your local GraphQL with real data.
Restore `MCP_PUBLIC_BASE_URL=http://localhost:3100` for normal local work.

### Troubleshooting

Symptoms observed in practice, with the diagnosis for each:

| Symptom in Claude                                     | Cause                                                                               | Fix                                               |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------- |
| "Server disconnected" via a stdio bridge              | bridge has no OAuth client; got `401` and exited                                    | use a native custom connector, not `supergateway` |
| Connector URL rejected on entry                       | `http://localhost` is not HTTPS                                                     | tunnel (step 2)                                   |
| Auth0 branded "Oops!, something went wrong"           | `/authorize` rejected by Auth0                                                      | read the tenant log — see below                   |
| "Couldn't register with … sign-in service"            | no client ID set, so Claude tried to register with Auth0 (gap 1)                    | set the client ID (step 5)                        |
| "no MCP server was found at the provided URL"         | connector URL path wrong — only exact `/mcp` works (`/` and `/mcp/` both `404`)     | fix the connector URL                             |
| "Authorization with … failed"                         | `resource` mismatch — usually `/mcp` in `MCP_PUBLIC_BASE_URL`                       | step 3                                            |
| "authorized, but … returned an error when connecting" | tunnel hostname does not resolve — `cloudflared` is running but never registered it | restart the tunnel (see below)                    |

#### Dead tunnel that still looks alive

`cloudflared` can keep running, and keep reporting a hostname, while having failed to register it
with Cloudflare's edge — the hostname then returns `NXDOMAIN` and the server is simply unreachable.
The server itself looks perfectly healthy on localhost, which makes this easy to misdiagnose as a
config problem.

Check DNS first — it separates "tunnel dead" from "config wrong" in one second:

```bash
HOST=$(grep MCP_PUBLIC_BASE_URL packages/mcp-server/.env | cut -d= -f2 | sed 's|https://||')
dig +short "$HOST" # empty ⇒ tunnel is dead
curl -s --max-time 5 "http://127.0.0.1:20241/metrics" \
  | grep -E "tunnel_register_fail|register_connection" # non-zero ⇒ registration failing
```

Recovery is a full restart of the tunnel, followed by steps 3 and 5 with the new hostname:

```bash
pkill -f 'cloudflared tunnel'
cloudflared tunnel --url http://localhost:3100
```

Given how often quick tunnels rotate or fail, a named `cloudflared` tunnel (Cloudflare account +
domain) or an ngrok static domain is worth the one-time setup — it removes the `.env`/connector
re-editing entirely.

The MCP server's own logs show nothing for most of these, because the request either never arrives
or is rejected before the auth layer. Two sources are far more useful:

**`GET /metrics`** distinguishes "never arrived" from "arrived and was rejected":

- `authFailuresTotal.missing_token` — reached `/mcp` without a token
- `authFailuresTotal.invalid_token` — token present but failed verification
- empty `requestsTotal` with no `invalid_token` — Claude never reached `/mcp` at all (wrong
  URL/path, or dead tunnel)

**Auth0 tenant logs** carry the real OAuth errors that the branded error page hides — Dashboard →
**Monitoring → Logs**, or via the Management API with `read:logs`. Look for type `f` (failed)
entries; `details.qs` shows the exact `/authorize` parameters Claude sent, including `resource` and
`redirect_uri`.
