# MCP Server — Connecting Clients

How MCP hosts connect to an Accounter MCP server, and how the server is set up for them.

This guide is for operators. The steps a user follows, for every assistant, are in
[Connect Accounter to your AI assistant](../../../docs/agent-api/connect-your-ai-assistant.md). Keep
the two in step.

People sign in at Accounter to connect an assistant: the GraphQL server is the authorization server.
Any assistant can connect, with nothing to set up for each one. What the authorization server does,
and why it is safe to let any client register, is in
[`docs/architecture/authentication.md`](../../../docs/architecture/authentication.md#ai-assistants-and-programs).

For running the server locally see [`local-development.md`](./local-development.md); for incidents
see [`operations-runbook.md`](./operations-runbook.md).

## How a client connects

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

## Settings

| Where                              | Variables                                                                                                                                            |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| GraphQL server (`packages/server`) | `AUTH_PUBLIC_URL` and `FRONTEND_URL` (signing in), `MCP_RESOURCE_URL` (the connector's address, with `/mcp`), `MCP_SERVER_SECRET`                    |
| MCP server (this package)          | `MCP_PUBLIC_BASE_URL` (the same address without `/mcp`), and `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET` with the same values as on the GraphQL server |

The page that asks the person is part of the web app, which `FRONTEND_URL` names.

Check from the outside:

```bash
# authorization_servers must be the GraphQL server
curl -s https://mcp.example.com/.well-known/oauth-protected-resource/mcp
# issuer and registration_endpoint must be on the same address
curl -s https://api.example.com/.well-known/oauth-authorization-server
```

## Clients that do not register themselves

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

## When a client cannot connect

| Symptom                                                                                  | Cause                                                                                                                                              | Fix                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounter shows a page that the app is not known                                         | The client sent a client ID that Accounter did not give out, a CIMD address, or an ID deleted because nobody connected with it for 30 days.        | Remove the connector and add it again without a client ID, in Claude with **Automatic registration (DCR)**.                                                                                                 |
| `invalid_redirect_uri` when registering                                                  | The redirect URI is plain `http` on another host, has a fragment, or uses a short scheme that is not on our list.                                  | The client has to use `https`, localhost, or a scheme that is a domain name in reverse. For an app that people do use, add its scheme to `APP_SCHEMES` in `packages/server/src/auth/oauth/registration.ts`. |
| `429` when registering, or "Too many attempts" when connecting                           | More than 200 registrations, or 100 connections started, in an hour from one network, which many people may share when a service does it for them. | Wait. If it is not abuse, raise the limit in `packages/server/src/auth/oauth/server.ts`.                                                                                                                    |
| The client reports `invalid_target`, or sign-in succeeds and every call fails with `401` | `MCP_RESOURCE_URL` on the GraphQL server is not the connector's address.                                                                           | Set it to `<MCP_PUBLIC_BASE_URL>/mcp`.                                                                                                                                                                      |
| Sign-in succeeds, then every call fails with `500`                                       | `MCP_SERVER_SECRET` differs between the two servers.                                                                                               | Set the same value on both.                                                                                                                                                                                 |
| Signed in, but "cannot read the books of any business"                                   | The person is in no business, or their role does not read books (an employee, for example).                                                        | Invite them, or change their role, under Access Management.                                                                                                                                                 |
| "This access is only for reading"                                                        | They allowed the app only to read.                                                                                                                 | Connect the app again and allow changes.                                                                                                                                                                    |
| Accounter asks to sign in again before it shows the app's question                       | Connecting an app needs a sign-in in the last 15 minutes.                                                                                          | Sign in. The question comes next.                                                                                                                                                                           |
