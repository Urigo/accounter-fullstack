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

1. Signing in works as the templates have it (`packages/server/.env.template`,
   `packages/mcp-server/.env.template`). What is missing is that the server knows this one. Make a
   secret with the command in [`.env.template`](../.env.template), the same for both.

   Add to `packages/server/.env`:

   ```bash
   MCP_RESOURCE_URL=http://localhost:3100/mcp
   MCP_SERVER_SECRET=your-secret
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
rejected outright — and register and trade tokens from Anthropic's servers. So the API and the MCP
server both need a public address. The web app needs one too, under the same domain, because the
browser sends the API's session cookie only within one site: for example `dev-app.example.com`,
`dev-api.example.com` and `dev-mcp.example.com`.

That takes a **named tunnel** (`cloudflared` with a domain of yours at Cloudflare). Quick tunnels do
not do, since each one is a site of its own. Keep the names one level deep: Cloudflare's free
certificate does not cover `app.dev.example.com`. A deployment is set up in the same way, but nobody
has run these steps on a computer yet.

> A stdio→HTTP bridge (e.g. `supergateway`) does **not** work. Those bridges have no OAuth client;
> they receive the server's `401` challenge, give up, and exit — surfacing in Claude as the generic
> "Server disconnected".

### 1. Make the tunnel

```bash
brew install cloudflared
cloudflared tunnel login
cloudflared tunnel create accounter-dev
cloudflared tunnel route dns accounter-dev dev-app.example.com
cloudflared tunnel route dns accounter-dev dev-api.example.com
cloudflared tunnel route dns accounter-dev dev-mcp.example.com
```

In `config.yml`, in the `.cloudflared` directory that `create` wrote the credentials file to:

```yaml
tunnel: your-tunnel-id
credentials-file: /Users/you/.cloudflared/your-tunnel-id.json
ingress:
  - hostname: dev-app.example.com
    service: http://localhost:3001
    originRequest:
      # Vite answers 403 to a host it does not know.
      httpHostHeader: localhost
  - hostname: dev-api.example.com
    service: http://localhost:4000
  - hostname: dev-mcp.example.com
    service: http://localhost:3100
  - service: http_status:404
```

### 2. Point the three of them at it

In `packages/server/.env`:

```bash
FRONTEND_URL=https://dev-app.example.com
AUTH_PUBLIC_URL=https://dev-api.example.com
MCP_RESOURCE_URL=https://dev-mcp.example.com/mcp
MCP_SERVER_SECRET=your-secret
```

`EMAIL_PROVIDER=console` is refused with a public `FRONTEND_URL`: comment it out, and sign in with
Google instead. Its OAuth client takes `https://dev-api.example.com/auth/google/callback` as the
redirect address (`GOOGLE_SIGN_IN_CLIENT_ID` in `packages/server/.env.template`).

In `packages/client/.env`:

```bash
GRAPHQL_URL=https://dev-api.example.com/graphql
```

In `packages/mcp-server/.env`:

```bash
MCP_PUBLIC_BASE_URL=https://dev-mcp.example.com
GRAPHQL_UPSTREAM_URL=http://localhost:4000/graphql
AUTH_PUBLIC_URL=https://dev-api.example.com
MCP_SERVER_SECRET=your-secret
```

**`MCP_PUBLIC_BASE_URL` is an origin — scheme and host, no path.** The server builds the OAuth
`resource` identifier as `${MCP_PUBLIC_BASE_URL}/mcp` and serves the metadata at
`/.well-known/oauth-protected-resource/mcp` (and at the root alias
`/.well-known/oauth-protected-resource` for clients that probe the origin). The `resource` value
must match the connector URL including `/mcp`.

### 3. Start everything

`.env` is only read at startup. Each of these keeps running in a terminal of its own:

```bash
yarn server:dev
```

```bash
yarn client:dev
```

```bash
yarn workspace @accounter/mcp-server dev
```

```bash
cloudflared tunnel run accounter-dev
```

### 4. Sign in once

Open `https://dev-app.example.com` and sign in with an address that has a business:
`yarn local:tenant --owner-email you@example.com` creates one that it owns.

### 5. Add the connector

Follow [the steps for Claude](../../../docs/agent-api/connect-your-ai-assistant.md#claude) with
`https://dev-mcp.example.com/mcp` as the address, **with** `/mcp`.

### 6. Verify

```bash
BASE=https://dev-mcp.example.com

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

Stop `cloudflared` when you are not actively testing — the tunnel publishes your local servers on
the public internet. They ask for a sign-in, but what is behind them is your local database. Put the
localhost addresses back for normal local work.

### Troubleshooting

Symptoms, with the diagnosis for each:

| Symptom in Claude                                     | Cause                                                                                 | Fix                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------- |
| "Server disconnected" via a stdio bridge              | bridge has no OAuth client; got `401` and exited                                      | use a native custom connector, not `supergateway` |
| Connector URL rejected on entry                       | `http://localhost` is not HTTPS                                                       | tunnel (step 1)                                   |
| "Couldn't register with … sign-in service"            | the API is not reachable at `AUTH_PUBLIC_URL`, or `MCP_RESOURCE_URL` is not set there | step 2, then the check below                      |
| Signed in, then back at the sign-in page              | the web app and the API are not under one domain                                      | step 2; the server logs `sign-in-across-sites`    |
| "no MCP server was found at the provided URL"         | connector URL path wrong — only exact `/mcp` works (`/` and `/mcp/` both `404`)       | fix the connector URL                             |
| "Authorization with … failed"                         | `resource` mismatch — usually `/mcp` in `MCP_PUBLIC_BASE_URL`                         | step 2                                            |
| "authorized, but … returned an error when connecting" | tunnel hostname does not resolve — `cloudflared` is running but never registered it   | restart the tunnel (see below)                    |

#### Dead tunnel that still looks alive

`cloudflared` can keep running while its hostname does not lead to it: the name then returns
`NXDOMAIN`, or Cloudflare's own error page. The servers look perfectly healthy on localhost, which
makes this easy to misdiagnose as a config problem.

Check the way in first — it separates "tunnel dead" from "config wrong" in one second:

```bash
dig +short dev-mcp.example.com # empty ⇒ no DNS record: `cloudflared tunnel route dns`
curl -s https://dev-mcp.example.com/health
curl -s https://dev-api.example.com/.well-known/oauth-authorization-server
cloudflared tunnel info accounter-dev # no active connectors ⇒ it is not running
```

The MCP server's own logs show nothing for most of these, because the request either never arrives
or is rejected before the auth layer. Two sources are far more useful:

**`GET /metrics`** distinguishes "never arrived" from "arrived and was rejected":

- `authFailuresTotal.missing_token` — reached `/mcp` without a token
- `authFailuresTotal.invalid_token` — token present but failed verification
- empty `requestsTotal` with no `invalid_token` — Claude never reached `/mcp` at all (wrong
  URL/path, or dead tunnel)

**The GraphQL server's log** has the reason when it refuses a connection or a token, in
`oauth-request-refused` lines.
