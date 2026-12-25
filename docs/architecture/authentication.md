# Authentication Architecture

How Accounter finds out who is calling its API, and what that caller may do.

People sign in at Accounter itself: with Google, a passkey, or a link sent to their email. There are
no passwords. The browser holds only a cookie and the session is a row in our database, so ending it
works at once. AI assistants and programs get tokens of their own from the same server.

A deployment uses this once it is [turned on](#turning-it-on). Until then people sign in
[with Auth0](#with-auth0), as before, and both can be on while people move over.

Related pages:

- [Sign-in runbook](../operations/sign-in-runbook.md): ending someone's access, helping someone who
  cannot sign in, changing secrets.
- [Auth0 runbook](../operations/auth0-runbook.md).
- Connecting an AI assistant: [for users](../agent-api/connect-your-ai-assistant.md) and
  [for operators](../../packages/mcp-server/docs/connecting-clients.md).

```mermaid
flowchart LR
  W[Web app] -- "session cookie" --> S
  P["A person's own program"] -- "access token" --> S
  K["A program of a business,<br/>such as the bank scraper"] -- "API key" --> S
  A[AI assistant] -- "OAuth token" --> M[MCP server]
  M -- "the same token + the MCP server's secret" --> S
  subgraph S[GraphQL server]
    direction TB
    I["Signing in: /auth<br/>Connecting assistants: /oauth"]
    C[Who is calling, and in which businesses]
    R[What they may do]
  end
  S --> D[(Postgres: row-level security by business)]
```

## Who can call the API

| Who                                               | What they send                               | What they may do                                                                        | Until                                      |
| ------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------ |
| A person in the web app                           | The session cookie                           | What their role allows                                                                  | 30 days after signing in, or 7 without use |
| The same, with Auth0                              | `Authorization: Bearer <token of Auth0>`     | What their role allows                                                                  | The token expires                          |
| A person's own program                            | `Authorization: Bearer acct_pat_…`           | Read, or also change data if the person chose that, in all or some of their businesses  | 1 to 365 days, as chosen                   |
| An AI assistant                                   | A token issued to it, through the MCP server | Read, or also change data, as the person allowed, within the [rules for agents][agents] | 180 days, or 30 without use                |
| A program of a business, such as the bank scraper | `X-API-Key: acct_key_…`                      | What the role `scraper` or `gmail_listener` allows, in that business                    | 1 to 730 days, as chosen                   |
| The email gateway                                 | `X-Gateway-CP-Token`                         | Hand in the documents of an incoming email, for the business it was sent to             | `GATEWAY_CP_TOKEN` is changed              |
| A developer on their own machine                  | `X-Dev-Auth: <user id>`                      | Anything, as any user. Only when the server runs with `ALLOW_DEV_AUTH=1`                |                                            |

[agents]: ../agent-api/README.md

Changing who has access is only for a person who is signed in, never for a program: see
[What a request may do](#what-a-request-may-do).

## People, logins and businesses

Three things are kept apart:

- An **account** (`user_accounts`) is a person. Its id is their `user_id` everywhere: in every
  business, in the audit log, on a comment. It never changes.
- A **login** (`user_identities`, `user_passkeys`) is a way to prove who they are. A person can have
  several. Each opens exactly one account. A login is known by the id its provider has for it, not
  by its email address, because an address can pass to someone else.
- A **membership** (`business_users`) is the role that an account has in one business.

### A login nobody has used before

It is connected to the account that already has its email address, or it opens a new account. That
is how someone who was invited by email, or who used Auth0 before, comes in with Google and finds
their businesses. These rules keep it safe:

1. **The address must be proven, and now.** A link sent to the address proves it. Google's word
   counts only for mailboxes that Google runs: `gmail.com`, and the domains of Google Workspace.
   Everyone else first opens a link sent to their address. An address can pass to somebody else,
   while a Google account or a login at Auth0 that was once made with it goes on saying that it was
   verified, and would open the books of whoever has the address today. So what Auth0 says about an
   address leads to no account, except for a Google login with a `gmail.com` address.
2. **It is decided once.** From then on the login belongs to that account by its id, so two logins
   with one address cannot take the account from each other. The one exception is an account that
   nobody works in: a login moves from it to the account with the same address that belongs to a
   business. That is for people who signed in before they accepted their invitation.
3. **The person is told**, by email, and the audit log has an entry (`SIGN_IN_METHOD_ADDED`).
4. **A login the person removed stays out** until they add it back from their account page. When
   they removed their email address, no other login with that address leads to the account either,
   and nobody else can use the address here until an operator
   [frees it](../operations/sign-in-runbook.md#an-address-passed-to-someone-else).

### Changing the ways to sign in

People do it on their account page. It needs a sign-in in the last 15 minutes, so an open laptop is
not enough. The last way in cannot be removed. Removing one ends every other session. Each change is
told by email to every address of the account, the removed one included, because whoever got in may
be reading one of them.

### Super-admins

`super_admins` names accounts. The server can only read the table: a database administrator adds and
removes people. See the [super-admin runbook](../super-user/super-admin-runbook.md).

## Signing in

- **Google.** OpenID Connect with PKCE, a state and a nonce. A cookie ties Google's answer to the
  browser that asked, for 10 minutes. When the address still has to be proven, a link is sent to it.
  That link adds the Google account only in the browser that came from Google. Anywhere else it just
  signs in, so nobody can get their own Google account added by the owner of a mailbox.
- **A link by email.** It works once, for 15 minutes. The page it opens names the address and waits
  for a click, because mail scanners open links too. The secret comes after the `#`, so it reaches
  no server log and no other site. Whoever asks for a link gets the same answer whether or not the
  address has an account.
- **A passkey.** WebAuthn. The device has to check its user (a fingerprint, a face, a PIN), so a
  passkey is two factors in one step. It works only on our own domain, so a look-alike site gets
  nothing.
- **The earlier login at Auth0**, traded for a session, as long as Auth0 is set up. The token has to
  be new, at most 5 minutes old, so one that somebody took earlier does not become a session.

**Why there are no passwords.** Passwords get reused, guessed and typed into the wrong site, and
they need a way to reset them, which is a link by email anyway. Someone who had a password at Auth0
asks for a link to the same address and lands in the same account.

## Sessions

- The cookie holds 256 random bits and the database only their hash, so a copy of the database opens
  no session.
- It is `HttpOnly`: a script on the page cannot read it. With Auth0 the tokens are in
  `localStorage`, where any script can.
- It is `Secure`, `SameSite=Lax`, and has the `__Host-` prefix: it goes only to the API's own host,
  over https, and no other subdomain can plant one.
- Every request looks the session up. Signing out, or ending a session from another device, works at
  once.
- It ends 30 days after signing in, or after 7 days without use. Signing in again in the same
  browser ends the earlier one.

**The API and the web app must be on one site**, such as `api.example.com` and `app.example.com`.
Between unrelated domains browsers leave the cookie out.

### Requests from other sites

A browser adds the cookie to a request to our server whoever made the page that sends it. So the
cookie counts only when the request comes from the web app, which the browser states in `Origin`:
`FRONTEND_URL`, and what `AUTH_ALLOWED_ORIGINS` adds. Every `POST` under `/auth/`, and every answer
on the page that connects an assistant, needs the same. Pages of other sites can still call the API
with a token or a key, but not with someone's cookie.

## Invitations

An owner invites an address with a role, and the server emails a link that works once, for 7 days.
Where no email provider is set up, or sending fails, the owner gets the link to pass on.

To accept, the person signs in, in any way, to an account that has the invited address: as its main
one, or as the proven address of one of its logins. The link alone opens nothing. Without the link
they find the invitation on `/welcome` after signing in. Until someone accepts, a placeholder
account holds the role in `business_users`.

Someone who was removed from the business keeps their account. If they could accept an invitation to
the address, the server asks the owner first (`REMOVED_MEMBER`): the address may belong to somebody
else by now, and then both could accept. Removals from before this check name no address, so they
count only once the person has signed in here.

No user is created in Auth0 any more. Earlier invitations left blocked users there, which kept the
owner of the address from signing up with a password; they are deleted when the invitation is
accepted, revoked, sent again or expires.

## AI assistants and programs

### Assistants

An assistant reaches the API through the [MCP server](../../packages/mcp-server/README.md). To
connect it, its person signs in with OAuth. The GraphQL server is the authorization server.

```mermaid
sequenceDiagram
  participant A as Assistant
  participant M as MCP server
  participant S as GraphQL server
  participant P as Person, in a browser
  A->>M: A call without a token
  M-->>A: 401: sign in at the GraphQL server
  A->>S: Register: a name, and where to send the person back
  A->>P: Open the sign-in address
  P->>S: Sign in, and allow it to read, or to read and make changes
  S-->>A: A code, traded for tokens
  A->>M: The call, with the access token
  M->>S: The same token + the MCP server's own secret
```

- **There is one flow:** an authorization code with PKCE. Apps get no secret.
- **The person is asked every time**, on a page of the web app: which app asks, where their answer
  goes, and in which businesses it will work. They can allow only reading when the app asked for
  more. It needs a sign-in in the last 15 minutes, because a connection outlives the session.
- **An access token lasts an hour.** The refresh token lasts 30 days and is replaced whenever it is
  used. If a used one comes back, two parties have it, and the connection ends for both. (Within 30
  seconds it is taken for a retry.)
- **Disconnecting works at once**, because every request looks the connection up. It ends by itself
  after 180 days. Connecting the same app again replaces its earlier connection.
- **An assistant is held to the rules for agents:** only the mutations marked `@agent`, a preview
  before anything that cannot be undone, and nothing that is only for a person.

### Why any app may register

Assistants register themselves ([RFC 7591](https://www.rfc-editor.org/rfc/rfc7591)), so nobody
vouches for them, and anyone can call their app "Claude". That is acceptable because registering
gives an app nothing. It gets an id, and no access until a person allows it. The page that asks them
says that the name is only what the app calls itself, and shows the one thing an app cannot make up:
the address that receives the answer. That address must match a registered one, and be one of these:

- an `https` website;
- a program on the person's own computer (`http://localhost`, on any port);
- an app, by a scheme that is a domain name in reverse (`com.example.app:`), or by one of the short
  ones that assistants are known to use, such as `cursor:`. The list is in
  `packages/server/src/auth/oauth/registration.ts`. Other short schemes are refused: many belong to
  a browser or to the system, and open whatever website they are given.

Until the person has answered, nobody is sent to an app's address: an error is shown on a page of
our own. Otherwise a link to Accounter could lead to any website.

One network can register 200 apps and start 100 connections an hour. What expired is deleted every
hour, and an app that nobody connects after 30 days.

### Why the MCP server passes the token on

The MCP specification warns against passing a client's token on to another service. The service
cannot tell who the token was meant for, and may accept one that was made for something else.

Here both servers are ours, and a token is made for exactly this path. It names the MCP server as
its audience, and the MCP server checks it. The GraphQL server takes such a token only from the MCP
server, which proves itself with `MCP_SERVER_SECRET`, and then checks it again. So a token taken
from an assistant does not open the API, and a token made for anything else opens neither.

### Access tokens

A person makes them on their account page, for a script or for an assistant that takes a header
instead of signing in. A token must have an end date, only reads unless they choose otherwise, and
can be limited to some of their businesses. It never gives more than the person has at that moment:
when they lose a role or a business, so does the token. It is shown once and stored as a hash.

### API keys

An owner makes them for a program that works for the business, not for a person: the bank scraper
and the email listener. A key has one business and one of those two roles. It belongs to the
business, so it goes on working when whoever made it leaves.

Keys start with `acct_key_` and access tokens with `acct_pat_`, so that people, and scanners that
look for leaked secrets, can recognise them. Older keys have neither the prefix nor an end date, and
still work.

## What a request may do

1. **The field's directives** (`auth-directives.ts`): `@requiresAuth` for a member of a business,
   `@requiresRole` and `@requiresAnyRole` for a role, and `@requiresSignIn` for a person rather than
   a program. That last one is on everything that changes who has access: invitations, roles,
   removing members, API keys, access tokens, the ways to sign in, and what super-admins do.
2. **Read-only credentials** run no mutation, whatever its directives. The one exception is
   `submitAgentFeedback`, which changes nobody's books. A few queries store something on the side: a
   month's first VAT report, a crypto rate, a security's price, the salary records that a salary
   charge lacks, an employee's link to their login. For these credentials they answer without
   storing it, and `ledger(generateIfMissing: true)` is refused. Postgres refuses what was missed,
   because their queries run in a `READ ONLY` transaction. That does not cover a query that writes
   on a connection of its own, as the one for a security's price does.
3. **The rules for agents**, when the request is one of an agent
   ([The schema is the agent API](../agent-api/README.md)).
4. **Row-level security in Postgres**, the last line of defence for the books. A query sees only
   rows of the businesses the request is about, even when the code above it forgot to check. It is
   not on the tables of raw bank and card data, nor on those of this page (accounts, memberships,
   invitations, keys, the audit log). There every query has to name the business or the person.

A request reads from all the businesses its caller belongs to, unless the header `X-Business-Scope`
names some of them, and writes to one. A person who belongs to no business gets the error
`ONBOARDING_REQUIRED`, which leads the web app to `/welcome` instead of back to the sign-in page.

Access goes by role. The tables `permissions`, `role_permissions`, `user_permission_overrides` and
`api_key_permission_overrides` exist, but nothing reads them: a row there grants or takes away
nothing.

## When something is down

"We could not find out who you are" is never answered with "you are not signed in". When the
database, or the keys of Auth0, cannot be reached, a request fails with `AUTH_UNAVAILABLE` (on
`/auth/*`, with HTTP status 503). The web app asks to try again and keeps the person signed in.

## Audit trail

`audit_logs` says who did what, from which address:

| About              | Actions                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Signing in and out | `USER_LOGIN` (how, and in which browser), `USER_LOGOUT`, `USER_SESSIONS_ENDED`                                                                |
| Ways to sign in    | `SIGN_IN_METHOD_ADDED`, `SIGN_IN_METHOD_REMOVED`                                                                                              |
| Members            | `INVITATION_CREATED`, `INVITATION_ACCEPTED`, `INVITATION_REVOKED`, `INVITATION_EXPIRED_CLEANUP`, `USER_ROLE_CHANGED`, `BUSINESS_USER_REMOVED` |
| Programs           | `ACCESS_TOKEN_CREATED`, `ACCESS_TOKEN_REVOKED`, `APP_CONNECTED`, `APP_DISCONNECTED`, `API_KEY_CREATED`, `API_KEY_REVOKED`                     |

What a person does to their own account belongs to no business (`business_id` is null). An entry
stays when the person leaves the business. When Google, a passkey or the email provider fails, the
reason is in the server's log (`sign-in-refused`). While the web app signs people in with Auth0,
their sign-ins are in Auth0's log only.

## What can go wrong

| What happens                                                                                         | What it opens                                                                                                                                 | What limits it                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A foreign script runs in the web app                                                                 | It acts as the person while the page is open                                                                                                  | It cannot take the session away with it. The Content-Security-Policy keeps out scripts from other addresses                                                                                                                                                                                              |
| Someone copies a session cookie from a computer                                                      | What the person can do, until the session ends                                                                                                | The person sees the session on their account page and can end it. Changing the ways to sign in, making an access token and connecting an app need a sign-in in the last 15 minutes                                                                                                                       |
| Someone gets into a person's mailbox                                                                 | They can ask for a link and sign in                                                                                                           | A person with another way to sign in can remove their email address: links to it are then refused                                                                                                                                                                                                        |
| Someone has a login that was once made with an address                                               | Nothing                                                                                                                                       | Only a link sent to the address today, or Google for a mailbox it runs, leads to an account                                                                                                                                                                                                              |
| An address passes to someone else                                                                    | The account of whoever had it, for as long as that account has the address                                                                    | People remove an address that they lose on their account page, and an operator can [free it](../operations/sign-in-runbook.md#an-address-passed-to-someone-else). An owner is asked before inviting one that someone who was removed from the business still has                                         |
| Someone sends a person their own sign-in link                                                        | The person would work in the sender's account                                                                                                 | The page names the address before they click                                                                                                                                                                                                                                                             |
| Someone signs in with their own Google account, and the link that confirms it goes to another person | Nothing: the link signs that person in to their own account                                                                                   | It adds the Google account only in the browser that came from Google                                                                                                                                                                                                                                     |
| An invitation link is forwarded                                                                      | Nothing                                                                                                                                       | Accepting needs a sign-in with the invited address                                                                                                                                                                                                                                                       |
| An access token leaks                                                                                | What it was made for, until it ends                                                                                                           | Only reading by default, which Postgres enforces too; an end date; it cannot invite, make keys or tokens, or act as a super-admin; revoking it works at once                                                                                                                                             |
| An API key leaks                                                                                     | What the scraper or the email listener may do, in one business                                                                                | An end date; revoking it works at once                                                                                                                                                                                                                                                                   |
| An assistant's access token leaks                                                                    | What the person allowed the assistant, at the MCP server only, for up to an hour                                                              | The API itself refuses it without `MCP_SERVER_SECRET`; disconnecting works at once                                                                                                                                                                                                                       |
| A refresh token leaks                                                                                | New access tokens, until the assistant next renews its own                                                                                    | Two parties using one token ends the connection                                                                                                                                                                                                                                                          |
| An app pretends to be another                                                                        | What the person allows it                                                                                                                     | The page shows the whole address that the answer goes to, and says the name is the app's own claim                                                                                                                                                                                                       |
| A link to Accounter is made to lead to another website                                               | Nothing                                                                                                                                       | Nobody is sent to an app's address before they answered                                                                                                                                                                                                                                                  |
| Someone takes over the MCP server                                                                    | The tokens that pass through it: those of assistants, for up to an hour each, and access tokens that people gave an assistant, until they end | It holds no key to make tokens with. Changing `MCP_SERVER_SECRET` on the GraphQL server stops the tokens of assistants; access tokens have to be revoked                                                                                                                                                 |
| A copy of the database leaks                                                                         | The books in it, but no way in                                                                                                                | Sessions, links, tokens and keys are stored as hashes. Signing keys and the credentials of connected services are encrypted with `CREDENTIALS_ENCRYPTION_KEY`, which is not in the database                                                                                                              |
| Someone guesses, or floods the sign-in                                                               | Nothing: every secret is 256 random bits                                                                                                      | Per 15 minutes, 20 links from one network, 5 of them to one address, and 15 to one address from everywhere; per 5 minutes, 100 calls from one network. A network is an IPv4 address or the first half of an IPv6 one. It can be trusted only behind Cloudflare, so the limit per address is the firm one |
| Someone uses up the links of a person's address                                                      | The person gets no link for 15 minutes                                                                                                        | One network can take only 5 of the 15. Google and passkeys go on working                                                                                                                                                                                                                                 |
| While Auth0 is on: an assistant's token of Auth0 leaks                                               | The books of its person. Auth0 gives assistants and the web app tokens for the same audience, so the API takes it directly                    | With `AUTH0_FRONTEND_CLIENT_ID` set, such a token never counts as the person, and works only as an agent's. **Set it on every server that uses Auth0**                                                                                                                                                   |

## Decisions

- **One account per person, connected by a proven address.** The alternative was to keep the logins
  apart and let people link them by hand. Nobody finds that before they are looking at an empty
  account.
- **Sessions in the database, not signed tokens.** A signed token works until it expires, whatever
  happens meanwhile. The price is one indexed lookup per request.
- **Libraries for the protocols, our own code for accounts and sessions.** `openid-client`,
  `@simplewebauthn/server` and `oidc-provider` implement the standards. A whole framework would
  bring its own tables of users and sessions, next to ours that the memberships, the audit log and
  row-level security already hang on.
- **No Client ID Metadata Documents.** The MCP specification prefers them to registration, but
  `oidc-provider` has them only as an experiment. Clients fall back to registering.
- **No separate second factor.** A passkey is one already, and Google has its own.

## With Auth0

The `AUTH0_*` variables turn it on. The web app sends people to Auth0's login page and gets an
access token and a refresh token, which it keeps in `localStorage`. It sends the access token with
every request. The server checks its signature with Auth0's public keys, its issuer and its
audience, and finds the account by the token's subject.

The accounts are the same ones, so people can move between the two without losing anything: a Google
login is one login whether Google or Auth0 vouches for it, and any other login of Auth0 goes on
opening the account it opened before.

What Auth0 says about an address still counts when someone it signed in accepts an invitation that
was sent there, or asks for a workspace: they have no other way to show that it is theirs. That is
one more reason not to stay on Auth0 longer than needed.

People who join while the web app still uses Auth0, with a password or with a Google account whose
address is not `gmail.com`, have an address that was never proven here. If they use a link by email
first after the move, it opens an empty account. They find theirs with Google, or with the login
they had before. An address that Google runs is then known, and any other they add on their account
page, so that a link leads there too. Whoever joined before this version was deployed does not have
this: the invitation that they accepted leads to their account.

## Turning it on

Each step works by itself and can be taken back. `packages/server/.env.template` describes every
variable.

1. **Put the API and the web app on one site**, such as `api.example.com` and `app.example.com`. The
   server logs a warning, `sign-in-across-sites`, when they are not.
2. **Set up email:** `EMAIL_PROVIDER` (`postmark` or `resend`), `EMAIL_API_KEY` and `EMAIL_FROM`,
   whose domain must be verified with the provider. Without email there are no sign-in links, and
   invitations are passed on by hand.
3. **Set up Google:** in the Google Cloud Console, an OAuth client of type "Web application" with
   the redirect address `<AUTH_PUBLIC_URL>/auth/google/callback`. Its id and secret are
   `GOOGLE_SIGN_IN_CLIENT_ID` and `GOOGLE_SIGN_IN_CLIENT_SECRET`.
4. **Turn it on in the server:** `AUTH_PUBLIC_URL`, `FRONTEND_URL`, and, while Auth0 is still in
   use, `AUTH0_FRONTEND_CLIENT_ID`. Decide on `PASSKEY_RP_ID` now: changing it later makes every
   passkey useless. The web app does not use any of it yet. Check it:

   ```bash
   curl -s https://api.example.com/auth/config
   ```

   It lists the ways to sign in:
   `{"methods":{"google":true,"email":true,"passkey":true,"auth0":true}}`.

5. **Turn it on in the web app:** build it with `AUTH_SESSIONS=1`. Keep its `AUTH0_*` variables,
   which the button "Use the login you had before" needs. Everyone signs in once more, and finds the
   account they had.
6. **Turn it on for assistants:** see
   [Moving over from Auth0](../../packages/mcp-server/docs/connecting-clients.md#moving-over-from-auth0).
7. **Remove Auth0** once nobody uses it. The
   [sign-in runbook](../operations/sign-in-runbook.md#who-still-uses-auth0) shows how to tell. Then
   remove the `AUTH0_*` variables of the server and the web app.

**Going back** from step 5 is building the web app without `AUTH_SESSIONS`. People sign in with
Auth0 again and find the same account. Whoever joined since with a link or a passkey
[needs a login there first](../operations/sign-in-runbook.md#going-back-to-auth0).

## Where the code is

| What                                                         | Where                                                                                              |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| The endpoints for signing in                                 | `packages/server/src/auth/sign-in-plugin.ts`                                                       |
| The authorization server for assistants                      | `packages/server/src/auth/oauth/`                                                                  |
| Which credential a request has                               | `packages/server/src/plugins/auth-plugin.ts`                                                       |
| Whose it is, and in which businesses                         | `packages/server/src/modules/auth/providers/auth-context.provider.ts`                              |
| Accounts, logins, sessions, tokens, invitations              | `packages/server/src/modules/auth/providers/`                                                      |
| What a field asks of its caller                              | `packages/server/src/modules/auth/directives/auth-directives.ts`                                   |
| Whole flows, tested over HTTP with a real database           | `sign-in`, `access-tokens`, `oauth-server` and `mcp-connector` in `packages/server/src/__tests__/` |
| The pages for signing in, the account, and connecting an app | `packages/client/src/components/sign-in/`, `packages/client/src/components/screens/account/`       |
