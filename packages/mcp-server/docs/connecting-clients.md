# MCP Server — Connecting Clients

How MCP hosts connect to an Accounter MCP server, and how the server is set up for them.

This guide is for operators. The steps a user follows, for every assistant, are in
[Connect Accounter to your AI assistant](../../../docs/agent-api/connect-your-ai-assistant.md). Keep
the two in step.

People sign in to the connector in one of two ways:

- [At Accounter](#signing-in-at-accounter): the GraphQL server is the authorization server. Any
  assistant can connect, with nothing to set up for each one.
- [With Auth0](#with-auth0): each assistant needs an Auth0 application that an operator creates.

`https://mcp.accounter.tax/mcp` was [moved over](#moving-over-from-auth0) from Auth0 to Accounter on
2026-12-29, and Auth0's tokens are no longer accepted there. A connector that was added with a
client ID before that has to be removed and added again without one.

For running the server locally see [`local-development.md`](./local-development.md); for incidents
see [`operations-runbook.md`](./operations-runbook.md).

## Signing in at Accounter

What the authorization server does, and why it is safe to let any client register, is in
[`docs/architecture/authentication.md`](../../../docs/architecture/authentication.md#ai-assistants-and-programs).

### How a client connects

1. The client calls the connector's address without a token. The `401` leads it to the metadata,
   which names the GraphQL server as the authorization server.
2. It registers there by itself (`POST /oauth/register`,
   [RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)). It chooses its name and where it is sent
   back to: an `https` address, `http` on localhost with any port, or an app's scheme. That is a
   domain name in reverse (`com.example.app:`), or one of the short ones that assistants use, such
   as `cursor:`. It gets no client secret; PKCE takes its place.
3. It opens Accounter in the browser. The person signs in, unless they did in the last 15 minutes,
   and sees which app asks and where their answer goes. They allow it to read, or to read and change
   data, or refuse. They are asked every time an app connects.
4. The client gets an access token for one hour, and a refresh token for 30 days that is replaced
   whenever it is used.

A connection ends 180 days after the person allowed it, after 30 days without use, or as soon as
they disconnect the app on their account page.

Clients that prefer Client ID Metadata Documents (CIMD), as the MCP specification now does, fall
back to registering: the authorization server does not advertise CIMD, which the library it is built
on has only as an experiment. Where a person can choose, as in Claude's dialog, it has to be
**Automatic registration (DCR)**.

### Settings

| Where                                       | Variables                                                                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| GraphQL server (`packages/server`)          | `AUTH_PUBLIC_URL` and `FRONTEND_URL` (sign-in at Accounter), `MCP_RESOURCE_URL` (the connector's address, with `/mcp`), `MCP_SERVER_SECRET`          |
| MCP server (this package)                   | `MCP_PUBLIC_BASE_URL` (the same address without `/mcp`), and `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET` with the same values as on the GraphQL server |
| Web app (`packages/client`), when it builds | `AUTH_SESSIONS=1`. The page that asks the person is part of the web app, and exists only when people sign in to the web app at Accounter too         |

Check from the outside:

```bash
# authorization_servers must be the GraphQL server
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/mcp
# issuer and registration_endpoint must be on the same address
curl -s https://api.example.com/.well-known/oauth-authorization-server
```

### Clients that do not register themselves

- **One that takes a header:** the user makes an access token on their account page in Accounter,
  and sends it as `Authorization: Bearer acct_pat_…`. It has an expiry date, only reads unless they
  choose otherwise, and can be limited to some of their businesses.
- **One that wants a client ID:** register it once by hand, with the redirect URI its documentation
  names, and give out the `client_id` from the answer. A registration that nobody connects with is
  deleted after 30 days.

  ```bash
  curl -s https://api.example.com/oauth/register -H 'Content-Type: application/json' \
    -d '{"client_name":"Example assistant","redirect_uris":["https://assistant.example/callback"]}'
  ```

- **One that insists on a client secret** cannot sign in here. If it takes a header, use an access
  token.

### Moving over from Auth0

1. First let people sign in to the web app at Accounter
   ([`docs/architecture/authentication.md`](../../../docs/architecture/authentication.md#turning-it-on)).
2. Set the variables above. Keep `AUTH0_ISSUER_URL` and `AUTH0_AUDIENCE` on the MCP server, so that
   assistants which are connected now go on working with the tokens they have.
3. Connect Claude and Cursor again, as a test.
4. Tell the people who use the connector. An assistant that looks up where to sign in finds
   Accounter from now on and asks for a new sign-in. **A connector that was added with a client ID
   from this guide has to be removed and added again without one**: Accounter does not know the IDs
   of Auth0.
5. Watch the `tool_call` lines in the log ([runbook](./operations-runbook.md#3-logs)). A `userId`
   with a `|` in it came with a token of Auth0. When there has been none for 30 days, remove the two
   Auth0 variables, and then the Auth0 applications.

Going back is removing `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET` from the MCP server. Assistants
that signed in at Accounter then have to connect again.

### When a client cannot connect

| Symptom                                                                                  | Cause                                                                                                                                              | Fix                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounter shows a page that the app is not known                                         | The client sent a client ID of Auth0, a CIMD address, or an ID that was deleted because nobody connected with it for 30 days.                      | Remove the connector and add it again without a client ID, in Claude with **Automatic registration (DCR)**.                                                                                                 |
| `invalid_redirect_uri` when registering                                                  | The redirect URI is plain `http` on another host, has a fragment, or uses a short scheme that is not on our list.                                  | The client has to use `https`, localhost, or a scheme that is a domain name in reverse. For an app that people do use, add its scheme to `APP_SCHEMES` in `packages/server/src/auth/oauth/registration.ts`. |
| `429` when registering, or "Too many attempts" when connecting                           | More than 200 registrations, or 100 connections started, in an hour from one network, which many people may share when a service does it for them. | Wait. If it is not abuse, raise the limit in `packages/server/src/auth/oauth/server.ts`.                                                                                                                    |
| The client reports `invalid_target`, or sign-in succeeds and every call fails with `401` | `MCP_RESOURCE_URL` on the GraphQL server is not the connector's address.                                                                           | Set it to `<MCP_PUBLIC_BASE_URL>/mcp`.                                                                                                                                                                      |
| Sign-in succeeds, then every call fails with `500`                                       | `MCP_SERVER_SECRET` differs between the two servers.                                                                                               | Set the same value on both.                                                                                                                                                                                 |
| Signed in, but "cannot read the books of any business"                                   | The person is in no business, or their role does not read books (an employee, for example).                                                        | Invite them, or change their role, under Access Management.                                                                                                                                                 |
| "This access is only for reading"                                                        | They allowed the app only to read.                                                                                                                 | Connect the app again and allow changes.                                                                                                                                                                    |
| Accounter asks to sign in again before it shows the app's question                       | Connecting an app needs a sign-in in the last 15 minutes.                                                                                          | Sign in. The question comes next.                                                                                                                                                                           |

## With Auth0

For a server whose assistants sign in with Auth0. `https://mcp.accounter.tax/mcp` has not been one
since 2026-12-29. Its address and client IDs below no longer work together: they are the record of
the Auth0 applications it used.

### How it works

The MCP server is only an OAuth protected resource. Auth0 is the authorization server, and the
server checks a token's issuer, audience and signature, not which client requested it. So connecting
a client is entirely Auth0 configuration.

**Policy: one pre-registered Auth0 application per MCP client family.** Each one is:

- a **Native**, public client: Authorization Code with PKCE, no client secret
  (`token_endpoint_auth_method: none`), so its client ID can be published;
- limited to the **Authorization Code** and **Refresh Token** grants;
- given **exact** callback URLs — Auth0 does not accept wildcards or "any port" loopback redirects;
- authorized for user access on the Accounter API (`https://api.accounter.com`) through its own
  client grant.

Every token, whichever client requests it, has the audience `https://api.accounter.com`. Auth0
ignores the RFC 8707 `resource` parameter MCP clients send and uses the tenant Default Audience,
which is that same API (gap 3 in
[`connector-gaps-and-decisions.md`](./connector-gaps-and-decisions.md)).

### Claude (claude.ai / Claude Desktop)

**Customize → Connectors → Add → Add custom connector**

| Field                 | Value                                                        |
| --------------------- | ------------------------------------------------------------ |
| Remote MCP server URL | `https://mcp.accounter.tax/mcp`                              |
| Name                  | `Accounter`                                                  |
| Sign-in method        | OAuth                                                        |
| OAuth client          | **Your own OAuth client** (not the option Claude preselects) |
| Client ID             | `YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`                           |
| Client secret         | leave empty                                                  |

Connect, complete the Auth0 sign-in in the browser, then ask Claude to list your businesses.

Claude's dialog was rearranged after this app was verified: it now offers three OAuth clients
(Claude's own through a Client ID Metadata Document, automatic registration, and your own) and
preselects one of the first two. Only **Your own OAuth client** uses the app above. Automatic
registration creates a third-party client, which signs in and is then refused (see
[Dynamic Client Registration](#dynamic-client-registration-current-behaviour)). The sign-in settings
of a connector cannot be edited afterwards: remove it and add it again. The labels are from Claude's
documentation as of 2026-12-08; the client ID and the callback are unchanged.

A connector added in Claude is also available in Claude Code when the user signs in there with the
same Claude account, with no Auth0 app of its own.

### Cursor

Cursor's documentation now calls the product Grok Build (cursor.com/docs redirects to
docs.grok.com). The configuration file, its keys and the desktop callback are the same. Its web and
cloud agents use another callback, `https://www.cursor.com/agents/mcp/oauth/callback`, which is not
in the app's Allowed Callback URLs: only the desktop app is supported.

1. In Cursor, remove any older Accounter entry first.
2. Add this to `~/.cursor/mcp.json`:

   ```json
   {
     "mcpServers": {
       "accounter": {
         "url": "https://mcp.accounter.tax/mcp",
         "auth": {
           "CLIENT_ID": "gcOHgI2VxNcwLPmmBZwIG93GKHTLw5G5",
           "scopes": ["openid", "profile", "email", "offline_access"]
         }
       }
     }
   }
   ```

   There is no client secret. `offline_access` is what gets Cursor a refresh token.

3. Connect and sign in. Expect a one-time consent screen: Auth0 always asks for consent when the
   callback is on `localhost`.
4. Cursor should list `accounter_search`, `accounter_query` and `accounter_feedback`, and
   `accounter_mutate` where the server enables writes (`MCP_ENABLE_WRITE_TOOLS`).

### Checking a connection

- **Auth0 Logs** (Dashboard → Monitoring → Logs), filtered by the app's client ID: a sign-in shows
  `s` then `seacft` (code exchanged for a token); later refreshes show `sertft`.
- **`GET /metrics`** on the MCP server: entries under `requestsTotal`, and nothing new under
  `authFailuresTotal`.

### Troubleshooting

| Symptom                                                    | Cause                                                                                                                                       | Fix                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Auth0 error page, "Callback URL mismatch"                  | The client sent a `redirect_uri` that is not in the app's Allowed Callback URLs. Matching is exact: scheme, host, port, path, trailing `/`. | Open the `f` event in Auth0 Logs; it shows the exact `redirect_uri`. Add that URI to the right app (operators only).      |
| Sign-in succeeds, then "not authorized"                    | The client connected **without a client ID** and registered itself through Dynamic Client Registration (see below).                         | Configure the client ID from this guide.                                                                                  |
| Sign-in succeeds, then "not authorized", client ID was set | The app has no user-access grant on the Accounter API.                                                                                      | Operators: check the app under Applications → APIs → Accounter API → Application Access.                                  |
| `feacft` in Auth0 Logs                                     | The code exchange failed, usually because the client sent a secret (or the app expects one). These apps take none.                          | Remove the client secret from the client; check the app's authentication method is None.                                  |
| Works, then asks to reconnect                              | Refresh tokens expire after 30 days, or 15 days without use.                                                                                | Expected — reconnect. Anything sooner: see playbook E in [`operations-runbook.md`](./operations-runbook.md).              |
| Connection or tool calls fail with `401`                   | Token rejected by the MCP server.                                                                                                           | Playbook A in [`operations-runbook.md`](./operations-runbook.md).                                                         |
| Signed in, but no businesses                               | The Auth0 login they used is not one that their account has.                                                                                | See the identity model in [`docs/operations/auth0-runbook.md`](../../../docs/operations/auth0-runbook.md#identity-model). |

#### Dynamic Client Registration (current behaviour)

Dynamic Client Registration (DCR) is enabled on the tenant. A client that connects without a client
ID can register itself, but the result is a **third-party** client, and the Accounter API only
accepts apps authorized one by one. Such a client signs in successfully and then fails with "not
authorized". That is expected under the current tenant settings. Whether to keep DCR, and whether
self-registered clients should get API access, is open in #4616.

### Tenant configuration record

There is no Auth0 config-as-code, so this is the record. Production tenant, as of 2026-10-18.

| Setting               | Claude — "Accounter MCP server"                                     | Cursor — "Cursor MCP connector"                                                                                                                            |
| --------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client ID             | `YHHwkpmelOQBnQw4WLctlIBcBsWrcuis`                                  | `gcOHgI2VxNcwLPmmBZwIG93GKHTLw5G5`                                                                                                                         |
| Type                  | Native, first-party, public client                                  | Native, first-party, public client                                                                                                                         |
| Token auth method     | None (PKCE, no secret)                                              | None (PKCE, no secret)                                                                                                                                     |
| Allowed callback URLs | `https://claude.ai/api/mcp/auth_callback`                           | `http://localhost:8787/callback`, `http://127.0.0.1:8787/callback`, `http://127.0.0.1:5602/oauth/callback`, `cursor://anysphere.cursor-mcp/oauth/callback` |
| Grant types           | `authorization_code`, `refresh_token` (implicit removed 2026-10-18) | `authorization_code`, `refresh_token`                                                                                                                      |
| Connections           | `Username-Password-Authentication`, `google-oauth2`                 | `Username-Password-Authentication`, `google-oauth2`                                                                                                        |
| Refresh tokens        | Rotating (30 s overlap); expire after 30 days, or 15 days idle      | Rotating (30 s overlap); expire after 30 days, or 15 days idle                                                                                             |
| Client grant          | `https://api.accounter.com`, `subject_type: user`, `scope: []`      | `https://api.accounter.com`, `subject_type: user`, `scope: []`                                                                                             |

Rotation and expiration were turned on for both apps on 2026-10-18 and verified across two refreshes
on each.

Related tenant settings: the Default Audience is `https://api.accounter.com`; the Accounter API's
access policy is per-app authorization; DCR is on (see above). The API's auto-created test
application (`jTQFYG0Jgzoj5HlQzB2YNiRbfiB8dYJh`), which earlier docs named as the Claude connector,
no longer exists.

### Adding another static-client MCP host

For operators. It is the production tenant: record each value before you change it, and update the
record above afterwards.

1. **Find the exact redirect URI.** Have the client try to connect with an existing connector app's
   client ID. The attempt fails with "Callback URL mismatch", and the `f` event in Auth0 Logs shows
   the `redirect_uri` it sent. The client must use a fixed one; a random port per session cannot be
   allowed.
2. **Create the app.** Applications → Create Application → **Native**. Name it after the client
   family, for example "&lt;Client&gt; MCP connector".
3. **Settings → Allowed Callback URLs:** the exact URI(s) from step 1.
4. **Advanced Settings → Grant Types:** Authorization Code and Refresh Token only.
5. **Credentials → Authentication Method:** None.
6. **Connections:** `Username-Password-Authentication` and `google-oauth2` only.
7. **Refresh Token Rotation and Expiration:** rotation on with a 30-second overlap; absolute
   expiration 30 days; inactivity expiration 15 days.
8. **API access:** Applications → APIs → Accounter API → Application Access → authorize the new app
   for user access, with no scopes. Leave client access off. Don't change the API's access policy;
   it must stay per-app authorization.
9. **Verify** with a real client: sign in, see `s` then `seacft` for the new client ID, list the
   tools. Then add a section to this guide.

Leave the existing apps alone: don't add another client's callbacks to them, and don't change
tenant-wide settings (Default Audience, DCR, default client grants).

#### Not yet configured

These clients have no Auth0 app yet. What follows is from each client's own documentation, read on
2026-12-08, and is **unverified against our tenant**: confirm the exact `redirect_uri` from the
Auth0 `f` log on the first attempt.

| Client                                | How it takes a client ID                                                                         | Redirect URI(s) it documents                                                                                                   | Open point                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Claude Code, added directly           | `claude mcp add --transport http --client-id … --callback-port …`                                | `http://localhost:PORT/callback`                                                                                               | The port is random unless `--callback-port` pins it. Pick one port and publish it with the client ID.                                      |
| ChatGPT                               | "Static credentials" in the **Add custom MCP server** dialog (under **Plugins**)                 | `https://chatgpt.com/connector_platform_oauth_redirect`, or per connection `https://chatgpt.com/connector/oauth/{callback_id}` | The stable URI is used only when the authorization server returns the RFC 9207 `iss` parameter. Otherwise each connection has its own URI. |
| Gemini app                            | **Advanced features → Show more** when adding a custom app                                       | Not documented                                                                                                                 | Read it from the `f` log. US personal accounts only.                                                                                       |
| Gemini CLI                            | `oauth.clientId` and `oauth.redirectUri` in `~/.gemini/settings.json`                            | `http://localhost:PORT/oauth/callback`                                                                                         | The port is random unless `redirectUri` fixes it.                                                                                          |
| Antigravity                           | `oauth.clientId` in its `mcp_config.json`                                                        | `https://antigravity.google/oauth-callback`                                                                                    |                                                                                                                                            |
| VS Code with GitHub Copilot           | `oauthClientId` in `~/.copilot/mcp-config.json` (the older `.vscode/mcp.json`: `oauth.clientId`) | `http://127.0.0.1:33418/` (with the trailing slash) and `https://vscode.dev/redirect`                                          |                                                                                                                                            |
| Cursor web and cloud agents           | The same `auth.CLIENT_ID` as the desktop app                                                     | `https://www.cursor.com/agents/mcp/oauth/callback`                                                                             | Could be added to the existing Cursor app, since it is the same client family.                                                             |
| Perplexity                            | **Client ID** under **Advanced** when adding a remote MCP connector                              | `https://www.perplexity.ai/rest/connections/oauth_callback` (Enterprise organizations: `https://enterprise.perplexity.ai/…`)   | Whether the secret may stay empty is not documented.                                                                                       |
| Devin Desktop (formerly Windsurf)     | `oauthClientId` in `~/.config/devin/mcp_config.json`                                             | Not documented                                                                                                                 | Read it from the `f` log.                                                                                                                  |
| Copilot Studio, Microsoft 365 Copilot | Manual OAuth: client ID, client secret, endpoints                                                | Shown after the tool is created; declarative agents use `https://teams.microsoft.com/api/platform/v1.0/oAuthRedirect`          | They ask for a client secret, which the policy above rules out. Needs a decision before an app is created.                                 |
| Gemini Enterprise                     | Client ID and client secret, both listed as required                                             | `https://vertexaisearch.cloud.google.com/oauth-redirect`                                                                       | The same decision about a secret.                                                                                                          |
| Mistral Vibe (formerly Le Chat)       | None: only automatic registration is documented                                                  | Not documented                                                                                                                 | Cannot connect under the policy above.                                                                                                     |
