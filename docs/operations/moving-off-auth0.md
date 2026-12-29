# Moving off Auth0

For a deployment whose people sign in with Auth0. Accounter signs people in itself now
([how](../architecture/authentication.md)), and support for Auth0 is gone: its settings are not read
any more, and its tokens open nothing.

**Move people over first, and update after that.** Every version on `main` from `a89d963` to
`49e5e14` knows both ways to sign in. Run one of those until nobody needs Auth0. Their own pages,
linked here, describe each step.

If you have updated already, go to [After the update](#after-the-update).

## 1. Turn on the new sign-in

1. Back up the database and deploy `49e5e14`. Coming from a version before `a89d963`, one of its
   migrations gives a single id to a person who had several. That cannot be undone.
2. [Turn on signing in at Accounter][turn-on], first on the server, then in the web app. Everyone
   signs in once more and finds the account they had. "Use the login you had before" still leads to
   Auth0.
3. [Move the assistants over][assistants]. A connector that was added with a client ID has to be
   removed and added again without one, so tell people before you do this.

## 2. Find who still needs Auth0

That version's runbook has [the queries][who]: members with no other way in, people who still use
the login they had before, and assistants.

- **Someone who used Google at Auth0** has nothing to prepare. "Continue with Google" with the same
  Google account opens their account.
- **Someone who had a password there** needs another way in, because Accounter has no passwords: a
  link by email, if [email is set up][turn-on], or a passkey or a Google account. They sign in once
  more with the login they had before, and add it on their account page.

## 3. Take the settings out

Remove the `AUTH0_*` variables from the MCP server, from the GraphQL server and from the build of
the web app. Leave `AUTH_SESSIONS=1` in that build. Then wait a few days: until you update, putting
the variables back brings Auth0 back.

## 4. Update

Then deploy the current version. Taking Auth0 out needed no migration.

- `AUTH0_*` and `AUTH_SESSIONS` are not read any more. Delete them where they are still set.
- The GraphQL server needs `AUTH_PUBLIC_URL` and `FRONTEND_URL`, or nobody can sign in. It then logs
  `sign-in-not-configured` when it starts.
- The MCP server does not start without `AUTH_PUBLIC_URL` and `MCP_SERVER_SECRET`.
- The demo seed takes `DEMO_OWNER_EMAIL`, an address, in place of `DEMO_AUTH0_USER_ID`.
- A super-admin who was registered by an Auth0 id and never signed in since has to be
  [registered again](../super-user/super-admin-runbook.md#registering-a-super-admin).

When everyone is in, delete the applications at Auth0, or the whole tenant.

## After the update

Nobody loses their account: only the way into it changes. The columns named `auth0_user_id` stay in
the database, because the id that Auth0 made for a login with Google has Google's own id in it. That
is how such a person is recognised.

**If nobody can sign in,** set the variables of the [last step](#4-update).

**If someone signs in and sees no business,** the address they came with leads to a new, empty
account. That can happen to people who had a password at Auth0, when nothing here shows that the
address is theirs. Find the account that has their business. These are the members who have not
signed in at Accounter itself yet:

```sql
SELECT ua.id AS user_id, bu.business_id, bu.role_id, ua.auth0_user_id, (
  SELECT ui.email FROM accounter_schema.user_identities ui
  WHERE ui.user_id = ua.id AND ui.provider = 'AUTH0'
  ORDER BY ui.last_used_at DESC
  LIMIT 1
) AS address_at_auth0
FROM accounter_schema.user_accounts ua
JOIN accounter_schema.business_users bu ON bu.user_id = ua.id
WHERE ua.email IS NULL
  AND NOT ua.is_placeholder
  AND NOT EXISTS (
    SELECT 1 FROM accounter_schema.user_identities ui
    WHERE ui.user_id = ua.id AND ui.provider <> 'AUTH0' AND ui.removed_at IS NULL
  )
  AND NOT EXISTS (SELECT 1 FROM accounter_schema.user_passkeys p WHERE p.user_id = ua.id);
```

Where `address_at_auth0` is empty, Auth0 shows the address behind the `auth0_user_id`, under User
Management → Users. Make sure that the mailbox is still theirs: whoever reads it gets the account.
Then set it. They sign out, and the next link sent there opens the account with their business:

```sql
UPDATE accounter_schema.user_accounts
SET email = LOWER('<address>')
WHERE id = '<user id>' AND email IS NULL;
```

**To go back,** deploy `49e5e14` again with the settings it had. This works for as long as the
applications exist at Auth0.

[turn-on]:
  https://github.com/Urigo/accounter-fullstack/blob/49e5e14387bd4ce1dfb9b31105b37e11bae8af5c/docs/architecture/authentication.md#turning-it-on
[assistants]:
  https://github.com/Urigo/accounter-fullstack/blob/49e5e14387bd4ce1dfb9b31105b37e11bae8af5c/packages/mcp-server/docs/connecting-clients.md#moving-over-from-auth0
[who]:
  https://github.com/Urigo/accounter-fullstack/blob/49e5e14387bd4ce1dfb9b31105b37e11bae8af5c/docs/operations/sign-in-runbook.md#who-still-uses-auth0
