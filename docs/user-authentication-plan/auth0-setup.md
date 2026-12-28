# Auth0 Setup Guide

This document describes the setup that signing in with Auth0 needs. Accounter can also sign people
in itself, beside Auth0 or instead of it: see
[Turning it on](../architecture/authentication.md#turning-it-on).

## 1. Architecture Summary

Auth0 is the identity provider.

- Auth0 responsibilities:
  - Login and session management
  - Password reset / email verification
  - JWT issuance
- Accounter responsibilities:
  - Map Auth0 `sub` to a local account (`user_accounts`) and its memberships (`business_users`)
  - Tenant authorization and role resolution
  - API key auth (non-Auth0 flow)

## 2. What Must Exist in Auth0

Create or verify the following objects in the Auth0 tenant.

### 2.1 Single Page Application (Frontend Login)

Create an Auth0 Application of type `Single Page Application`. The client signs in with
`@auth0/auth0-react`, a browser PKCE flow with no client secret.

Configure:

- `Allowed Callback URLs`:
  - `http://localhost:3001/auth/callback`
  - `https://<your-frontend-domain>/auth/callback`
- `Allowed Logout URLs`, with `/login`: the web app returns there after signing out, and Auth0 shows
  an error page for an address that is not on the list:
  - `http://localhost:3001/login`
  - `https://<your-frontend-domain>/login`
- `Allowed Web Origins`:
  - `http://localhost:3001`
  - `https://<your-frontend-domain>`
- `Allowed Origins (CORS)`:
  - `http://localhost:3001`
  - `https://<your-frontend-domain>`

Save:

- `Domain`
- Frontend `Client ID`

Refresh token requirements (critical for `getAccessTokenSilently` token renewal):

- Enable `Refresh Token Rotation`
- Configure both `Absolute Expiration` and `Inactivity Expiration`
- Ensure `Grant Types` include `Authorization Code` and `Refresh Token`

Note:

- If using `@auth0/auth0-react` in a browser-only SPA, ensure application type and grant settings
  are compatible with SPA + PKCE flows in your tenant policy.

### 2.2 API (Backend JWT Audience)

Create or verify an Auth0 API that represents the GraphQL backend.

Configure:

- `Identifier` (this becomes backend audience), for example:
  - `https://api.accounter.com`
- `Signing Algorithm`:
  - `RS256`
- `Allow Offline Access`:
  - Enabled (required for `offline_access` scope and refresh token issuance)

Save:

- API `Identifier` (used as `AUTH0_AUDIENCE` and `VITE_AUTH0_AUDIENCE`)

### 2.3 Machine-to-Machine Application (Management API)

Create a Machine-to-Machine application, with which the server reads the names and addresses of the
people who sign in.

Authorize it against `Auth0 Management API` with:

- `read:users`
- `delete:users` (removes the blocked users that invitations used to create)

Save:

- M2M `Client ID`
- M2M `Client Secret`

### 2.4 Database Connection

Enable the `Username-Password-Authentication` connection, with sign-ups allowed, if people may sign
in with a password. Invitations do not need it.

## 3. Backend Environment Configuration

Auth0 configuration is read from `packages/server/src/environment.ts`.

`AUTH0_DOMAIN` and `AUTH0_AUDIENCE` are shared with the client, so set them once, in the root `.env`
(the server falls back to it). Don't also set them in `packages/server/.env`: a value there
overrides the root one for the server only.

```bash
# Root .env: JWT verification (shared with the client)
AUTH0_DOMAIN= < tenant > .auth0.com
AUTH0_AUDIENCE=https://api.accounter.com
```

Set the rest in `packages/server/.env` (see `packages/server/.env.template`):

```bash
# Management API credentials (M2M app)
AUTH0_CLIENT_ID=<m2m-client-id>
AUTH0_CLIENT_SECRET=<m2m-client-secret>
AUTH0_MANAGEMENT_AUDIENCE=https://<tenant>.auth0.com/api/v2/

# The client ID of the frontend application (2.1)
AUTH0_FRONTEND_CLIENT_ID=<spa-client-id>
```

Notes:

- `AUTH0_MANAGEMENT_AUDIENCE` must usually be `https://<tenant>.auth0.com/api/v2/`
- If any Auth0 variable is set, all required Auth0 variables must be set (validated by zod)
- `AUTH0_FRONTEND_CLIENT_ID` tells the token of a person at the web app from the token of an
  assistant that they connected, which may not invite people or make keys. The server warns at
  startup when it is not set
- Server startup prints whether Auth0 is configured

## 4. Frontend Environment Configuration

Auth0 frontend config is used in `packages/client/src/auth0-app.tsx`.

`AUTH0_DOMAIN` and `AUTH0_AUDIENCE` come from the root `.env` (section 3, shared with the server).
Set the client ID in `packages/client/.env` (see `packages/client/.env.template`). `build-env.ts`
inlines all three into the app as `VITE_AUTH0_*`:

```bash
AUTH0_FRONTEND_CLIENT_ID=<spa-client-id>
```

Notes:

- Redirect URI is built from route config and should resolve to `/auth/callback`
- Frontend requests token scope: `openid profile email offline_access`
- Tokens are cached in `localstorage` by the Auth0 SDK

## 5. Token Validation Requirements (Current Backend Behavior)

Backend auth context provider verifies:

- Issuer: `https://<AUTH0_DOMAIN>/`
- Audience: `AUTH0_AUDIENCE`
- Signature: JWKS from `https://<AUTH0_DOMAIN>/.well-known/jwks.json`

The JWT `sub` claim must lead to an account with at least one membership in `business_users`;
otherwise the request remains unauthenticated for business operations. How it is looked up:
[Identity model](../operations/auth0-runbook.md#identity-model).

## 6. Management API Usage (Current Backend Behavior)

`Auth0ManagementProvider`
(`packages/server/src/modules/auth/providers/auth0-management.provider.ts`):

- reads the name and address of a person who signed in with Auth0, for the list of members, for
  `/welcome` and to match them to an invitation
- deletes the blocked users that invitations used to create, unless someone has signed in with them

Invitations create nothing in Auth0: see
[Invite New User](../operations/auth0-runbook.md#invite-new-user).

## 7. Setup Checklist

Use this checklist after configuration:

- [ ] Auth0 tenant exists and is reachable
- [ ] Single Page Application configured with correct callback/logout/origin URLs
- [ ] Callback/logout/web origins/cors values exactly match frontend URL (scheme/host/port, no
      mismatch)
- [ ] Refresh Token Rotation enabled with absolute + inactivity expiration configured
- [ ] App grant types include `Authorization Code` and `Refresh Token`
- [ ] API exists with RS256 and expected identifier/audience
- [ ] API `Allow Offline Access` is enabled
- [ ] M2M app exists and has required Management API scopes
- [ ] `Username-Password-Authentication` connection enabled, if people may use a password
- [ ] Server Auth0 env vars set (`AUTH0_*`)
- [ ] Client Auth0 env vars set (`AUTH0_DOMAIN`, `AUTH0_FRONTEND_CLIENT_ID`, `AUTH0_AUDIENCE`)
- [ ] The person has an account with a membership: they accepted an invitation

## 8. Validation Steps

1. Start server and verify startup log indicates Auth0 is configured.
2. Start client and open login page.
3. Click `Continue with Auth0`.
4. Complete login in Auth0 Universal Login.
5. Verify redirect returns to `/auth/callback` and then app home.
6. Execute a GraphQL request requiring auth and verify it succeeds.
7. Verify the authenticated Auth0 user is linked in local DB.
8. Keep session idle until access token expiry (~15 min), then execute an authenticated request and
   verify silent renewal succeeds without redirect loop.

## 9. Troubleshooting

- Symptom: `Auth0 configuration is missing`
  - Cause: Missing backend env vars
  - Fix: Set all required `AUTH0_*` vars and restart server

- Symptom: JWT verification fails (`issuer` or `audience` mismatch)
  - Cause: Wrong `AUTH0_DOMAIN` or `AUTH0_AUDIENCE`
  - Fix: Ensure API identifier equals backend audience and issuer matches tenant domain

- Symptom: Login succeeds in Auth0 but API acts unauthenticated
  - Cause: `sub` leads to no account, or to one that is in no business
  - Fix: Invite them, or [link the login](../operations/auth0-runbook.md#identity-model) to the one
    they used before

- Symptom: The list of members shows no names or addresses
  - Cause: Missing Management API scopes or wrong management audience
  - Fix: Verify M2M scopes and `AUTH0_MANAGEMENT_AUDIENCE`

- Symptom: Auth0 `403` from `/oauth/token` (refresh/silent token renewal fails)
  - Cause: Missing refresh/offline-access settings or URL mismatch
  - Fix checklist:
    - Verify app grant types include `Authorization Code` and `Refresh Token`
    - Verify `Refresh Token Rotation` is enabled with valid expiration settings
    - Verify API `Allow Offline Access` is enabled
    - Verify callback/logout/web origins/cors values exactly match current frontend URL
    - Verify client env values (`AUTH0_DOMAIN`, `AUTH0_FRONTEND_CLIENT_ID`, `AUTH0_AUDIENCE`) match
      tenant configuration
    - Force a clean interactive login (logout + clear local session artifacts) to mint a new refresh
      token after config changes
    - Check Auth0 logs (`Monitoring -> Logs`) for the exact failure reason (`invalid_grant`,
      `access_denied`, `unauthorized_client`, etc.)

## 10. Runtime Configuration Record

Populate this section per environment (do not commit secrets):

- Tenant Domain:
- API Audience:
- Frontend Client ID:
- M2M Client ID:
- Frontend URL:
- Last Verified Date:
- Verified By:
