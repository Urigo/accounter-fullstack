---
'@accounter/client': minor
'@accounter/mcp-server': minor
'@accounter/server': minor
---

Support for Auth0 is gone: people and AI assistants sign in at Accounter itself. **A deployment that
still uses Auth0 has to move people over before it updates**: see
`docs/operations/moving-off-auth0.md`.

- The `AUTH0_*` variables, and `AUTH_SESSIONS` of the web app, are not read any more.
- Nobody can sign in until the server has `AUTH_PUBLIC_URL` and `FRONTEND_URL`. API keys still work.
- The MCP server does not start without `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET`.
- "Use the login you had before" is gone from the sign-in page. Whoever used Google at Auth0 finds
  their account with "Continue with Google".
- `seed:super-admin` takes only `SUPER_ADMIN_EMAIL`, and the demo seed takes `DEMO_OWNER_EMAIL` in
  place of `DEMO_AUTH0_USER_ID`.
