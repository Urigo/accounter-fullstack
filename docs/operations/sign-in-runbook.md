# Sign-in Runbook

For a deployment where people sign in at Accounter itself. How that works, how to turn it on and how
to go back is in [Authentication Architecture](../architecture/authentication.md). For logins at
Auth0, see the [Auth0 runbook](auth0-runbook.md).

Run the SQL here with the database role that runs the migrations.

## Find a person

```sql
SELECT ua.id AS user_id, ua.email, ua.auth0_user_id, ua.created_at
FROM accounter_schema.user_accounts ua
WHERE ua.email = LOWER('<address>')
   OR EXISTS (
     SELECT 1 FROM accounter_schema.user_identities ui
     WHERE ui.user_id = ua.id AND ui.email = LOWER('<address>')
   );
```

Nobody found means that they have not signed in here yet, or did it with another address. With the
`user_id`:

```sql
-- Their businesses
SELECT business_id, role_id, created_at
FROM accounter_schema.business_users
WHERE user_id = '<user id>';

-- Their ways to sign in. One with a removed_at no longer opens the account
SELECT provider, email, created_at, last_used_at, removed_at
FROM accounter_schema.user_identities
WHERE user_id = '<user id>'
UNION ALL
SELECT 'PASSKEY', name, created_at, last_used_at, NULL
FROM accounter_schema.user_passkeys
WHERE user_id = '<user id>';
```

## Ending someone's access

### They leave a business

An owner removes them under **Access Management → Users**. From then on their sessions, access
tokens and assistants do not reach that business. Nothing else has to be ended, except **API keys**:
those belong to the business and go on working, and whoever made one may have a copy. These are the
keys that they made:

```sql
SELECT k.id, k.name, k.business_id, k.last_used_at
FROM accounter_schema.audit_logs a
JOIN accounter_schema.api_keys k ON k.id::text = a.entity_id
WHERE a.action = 'API_KEY_CREATED'
  AND a.user_id = '<user id>'
  AND k.revoked_at IS NULL;
```

An owner revokes them under **Access Management → API Keys** and makes new ones for the programs
that used them.

If somebody new gets their address, [take it from their account](#an-address-passed-to-someone-else)
before that person is invited. Otherwise both of them could accept the invitation. The web app asks
an owner who invites such an address whether it is still the same person.

### Someone else is in their account

For a lost laptop or a mailbox that someone broke into. The person does this on their account page,
with a way to sign in that is still only theirs:

1. **Ways to sign in:** remove the one that the other person has. That ends every other session too.
2. **Access tokens** and **Connected apps:** end the ones that they do not know. Removing a way to
   sign in leaves these as they are.

If they cannot get in, end everything for them:

```sql
BEGIN;

UPDATE accounter_schema.user_sessions
SET revoked_at = NOW()
WHERE user_id = '<user id>' AND revoked_at IS NULL;

UPDATE accounter_schema.personal_access_tokens
SET revoked_at = NOW()
WHERE user_id = '<user id>' AND revoked_at IS NULL;

DELETE FROM accounter_schema.oauth_records
WHERE user_id = '<user id>';

COMMIT;
```

It works at once, but keeps nobody from signing in again. If someone else can read their email, also
close every way in that has the address, and stop sending notices there:

```sql
BEGIN;

-- Links to the address are refused, whether or not one was ever used
INSERT INTO accounter_schema.user_identities AS login
  (user_id, provider, subject, email, removed_at)
VALUES ('<user id>', 'EMAIL', LOWER('<address>'), LOWER('<address>'), NOW())
ON CONFLICT (provider, subject) DO UPDATE
SET removed_at = NOW()
WHERE login.user_id = EXCLUDED.user_id;

-- So are Google, and the login they had before, with the same address
UPDATE accounter_schema.user_identities
SET removed_at = NOW()
WHERE user_id = '<user id>' AND email = LOWER('<address>') AND removed_at IS NULL;

-- Their next proven address becomes the main one, if they have another
UPDATE accounter_schema.user_accounts ua
SET auth0_user_id = NULL,
    email = CASE WHEN ua.email = LOWER('<address>') THEN (
      SELECT ui.email FROM accounter_schema.user_identities ui
      WHERE ui.user_id = ua.id AND ui.email_confirmed AND ui.removed_at IS NULL
      ORDER BY ui.created_at
      LIMIT 1
    ) ELSE ua.email END
WHERE ua.id = '<user id>';

COMMIT;
```

If that leaves them no way in, go on with [Someone lost every way in](#someone-lost-every-way-in).

While Auth0 is in use, block them there as well: User Management → Users → the person → Block.

## Someone cannot sign in

| What they see                                                                              | What it means                                                                                                                                                                        | What to do                                                                                                                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No email arrives                                                                           | It is in their spam folder, or the provider did not deliver it                                                                                                                       | Look for the message in the provider's own log. If it never got there, see [Emails are not sent](#emails-are-not-sent)                                          |
| "This link was already used or has expired"                                                | A link works once, for 15 minutes                                                                                                                                                    | They ask for a new one                                                                                                                                          |
| "Too many attempts"                                                                        | In 15 minutes, 20 links from one network, 5 of them to one address, or 15 links to one address from everywhere                                                                       | They wait, or use another way to sign in. See [Too many attempts](#too-many-attempts)                                                                           |
| "Google did not confirm who you are"                                                       | Google refused, or could not be reached                                                                                                                                              | They try again. If that fails too, see [Google refuses a sign-in](#google-refuses-a-sign-in)                                                                    |
| "This way to sign in was removed from the account"                                         | They removed it on their account page. Or the address was removed by whoever had it before them                                                                                      | They sign in another way and add it back there. For an address that is new to them, see [An address passed to someone else](#an-address-passed-to-someone-else) |
| "This passkey belongs to no Accounter account"                                             | It was removed, or `PASSKEY_RP_ID` was changed, which makes every passkey useless                                                                                                    | They sign in another way and add a new one                                                                                                                      |
| After Google, or the login they had before, a page asks them to open a link in their email | The address was not proven yet: Google does not run its mailbox, or it was Auth0 that vouched for it                                                                                 | They open the link once, in the same browser. After that, Google alone will do                                                                                  |
| "Accounter cannot send email here", after Google or the login they had before              | The same, but email is not set up                                                                                                                                                    | They sign in with a passkey. Or set up email                                                                                                                    |
| They are signed in, but see no business                                                    | They signed in with another address than the one that was invited. The page names the address                                                                                        | They sign in with the right one. Or an owner invites this one. Or, once they are in with the right one, they add this one under "Ways to sign in"               |
| The same, with the right address, while the web app uses Auth0                             | It is another login than the one they used, such as a password instead of Google. What Auth0 says about an address leads to no account, except for Google with a `gmail.com` address | They sign in the way they did before                                                                                                                            |
| The same, with the right address, after the move from Auth0                                | They joined while the web app used Auth0, which never proved the address here ([why](../architecture/authentication.md#with-auth0))                                                  | They sign in with Google or with "Use the login you had before", and add the address under "Ways to sign in"                                                    |
| Connecting an app asks them to sign in, though they are signed in                          | It needs a sign-in in the last 15 minutes                                                                                                                                            | They sign in, and come back to the same question                                                                                                                |
| They are asked to sign in again on every page                                              | The browser leaves the cookie out                                                                                                                                                    | Look for `sign-in-across-sites` in the server's log: the API and the web app have to be on one site                                                             |

## Someone lost every way in

Their mailbox is gone, and so are their Google account and their passkeys.

**If another owner can invite them:** invite the new address, with the same role, and remove the old
member. They get a new account. What they did before stays under the old one.

**If not**, for example because they are the only owner, give their account the new address. First
make sure who is asking, in a way that does not depend on what they wrote to you: this hands the
account over.

```sql
BEGIN;

-- No earlier way in opens the account any more
UPDATE accounter_schema.user_identities
SET removed_at = NOW()
WHERE user_id = '<user id>' AND removed_at IS NULL;

DELETE FROM accounter_schema.user_passkeys
WHERE user_id = '<user id>';

UPDATE accounter_schema.user_accounts
SET email = LOWER('<new address>'), auth0_user_id = NULL
WHERE id = '<user id>';

INSERT INTO accounter_schema.audit_logs (user_id, action, entity, entity_id, details)
VALUES (
  '<user id>', 'SIGN_IN_METHOD_ADDED', 'UserAccount', '<user id>',
  '{"method": "EMAIL", "reason": "address_changed_by_operator"}'
);

COMMIT;
```

Then end their sessions, tokens and connected apps with the SQL in
[Someone else is in their account](#someone-else-is-in-their-account). They ask for a sign-in link
to the new address.

## An address passed to someone else

A company may give the address of someone who left to someone new. A link sent there then opens the
account of whoever had it before, for as long as that account has the address, and that person can
accept what the new one is invited to. If they removed the address from their account, links to it
are refused instead.

So do this before the new owner is invited. First make sure that the mailbox has a new owner, and
that this is not the earlier one asking. Then take the address from the earlier account
([find it](#find-a-person)):

```sql
BEGIN;

DELETE FROM accounter_schema.user_identities
WHERE user_id = '<earlier user id>' AND provider = 'EMAIL' AND subject = LOWER('<address>');

-- Their other logins go on opening their account, but the address leads there no more
UPDATE accounter_schema.user_identities
SET email_confirmed = FALSE
WHERE user_id = '<earlier user id>' AND email = LOWER('<address>');

UPDATE accounter_schema.user_accounts ua
SET opened_at = COALESCE(ua.opened_at, NOW()),
    email = CASE WHEN ua.email = LOWER('<address>') THEN (
      SELECT ui.email FROM accounter_schema.user_identities ui
      WHERE ui.user_id = ua.id AND ui.email_confirmed AND ui.removed_at IS NULL
      ORDER BY ui.created_at
      LIMIT 1
    ) ELSE ua.email END
WHERE ua.id = '<earlier user id>';

INSERT INTO accounter_schema.audit_logs (user_id, action, entity, entity_id, details)
VALUES (
  '<earlier user id>', 'SIGN_IN_METHOD_REMOVED', 'UserAccount', '<earlier user id>',
  '{"method": "EMAIL", "reason": "address_passed_to_someone_else"}'
);

COMMIT;
```

While Auth0 is in use, delete the earlier person's login with this address there as well: User
Management → Users → the person → Delete. What Auth0 says about an address
[can still count](../architecture/authentication.md#with-auth0) when someone accepts an invitation.

The new owner asks for a link and gets an account of their own. If they signed in before you did
this, they were in the earlier account: also end its sessions, tokens and connected apps with the
SQL in [Someone else is in their account](#someone-else-is-in-their-account). If the address was the
earlier owner's only way in, and they still need theirs, see
[Someone lost every way in](#someone-lost-every-way-in).

## Google refuses a sign-in

The server's log says why: `sign-in-refused` with the code `GOOGLE_FAILED` and
[Google's own reason](https://developers.google.com/identity/protocols/oauth2/web-server#exchange-errors).

- `invalid_client`: `GOOGLE_SIGN_IN_CLIENT_SECRET` is wrong, or was deleted at Google. Nobody can
  sign in with Google until the right one is set and the server restarted.
- `invalid_grant`: the code this person brought back from Google is wrong or has run out. They start
  again.

When Google shows an error page of its own, such as `redirect_uri_mismatch`, nobody comes back from
it and the log says nothing. Then the client is set up wrong
[at Google](../architecture/authentication.md#turning-it-on).

People who are signed in notice nothing, and the other ways to sign in still work.

## Emails are not sent

The server's log says why: `sign-in-refused` with the code `EMAIL_NOT_SENT`, or
`invitation-email-failed`, with the status that the provider answered.

People who are signed in notice nothing. People with a passkey or Google can still sign in.
Invitations are made all the same: **Access Management → Invitations** marks them "Not emailed" and
shows the link once, to pass on.

To change providers, set `EMAIL_PROVIDER`, `EMAIL_API_KEY` and `EMAIL_FROM`, and restart.

`invitation-email-limit-reached` means that a business sent 50 invitations in a day. The next ones
are made without an email.

## Too many attempts

The limits are in the database, so all instances of the server count together. A count ends with its
window: 5 or 15 minutes, an hour for apps that register, a day for invitations. To let everyone try
again now:

```sql
DELETE FROM accounter_schema.auth_rate_limits;
```

A network is one IPv4 address, or the first half of an IPv6 address, which is what a provider gives
one customer. If people who share one hit the limit in ordinary use, raise it in
`packages/server/src/modules/auth/providers/sign-in.provider.ts` (links),
`packages/server/src/auth/http.ts` (calls) or `packages/server/src/auth/oauth/server.ts` (connecting
apps). If everyone hits it at once, the server does not see their own addresses: it reads them from
`CF-Connecting-IP`, then from `X-Forwarded-For`.

## Changing secrets

| Secret                            | How to change it                                                   | What people notice                                                                                                                                                        |
| --------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL_API_KEY`                   | Set the new value, restart, then delete the old key                | Nothing                                                                                                                                                                   |
| `GOOGLE_SIGN_IN_CLIENT_SECRET`    | Add a second secret at Google, set it, restart, delete the old one | Nothing                                                                                                                                                                   |
| `MCP_SERVER_SECRET`               | Set the new value on both servers                                  | Assistants fail until both servers have it                                                                                                                                |
| Keys that sign assistants' tokens | The SQL below, then restart every instance                         | Nothing. Assistants renew their tokens by themselves                                                                                                                      |
| `CREDENTIALS_ENCRYPTION_KEY`      | Set the new value, restart                                         | Assistants renew their tokens. The credentials of connected services, such as Green Invoice and Deel, cannot be read any more: **every business has to enter them again** |

```sql
DELETE FROM accounter_schema.oauth_signing_keys;
```

None of these signs anyone out of the web app: a session is a row in the database, not something
signed. This signs everyone out:

```sql
UPDATE accounter_schema.user_sessions
SET revoked_at = NOW()
WHERE revoked_at IS NULL;
```

## Who still uses Auth0

Before you remove the `AUTH0_*` variables:

1. **Members who have no other way in:**

   ```sql
   WITH members AS (
     SELECT ua.id, ua.auth0_user_id, ua.opened_at, COALESCE(ua.email, (
       SELECT LOWER(i.email) FROM accounter_schema.invitations i
       WHERE i.user_id = ua.id AND i.accepted_at IS NOT NULL
       ORDER BY i.accepted_at
       LIMIT 1
     )) AS email
     FROM accounter_schema.user_accounts ua
     WHERE NOT ua.is_placeholder
       AND EXISTS (SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id)
   )
   SELECT m.id, m.email, m.auth0_user_id, m.opened_at
   FROM members m
   WHERE NOT EXISTS (
       SELECT 1 FROM accounter_schema.user_identities ui
       WHERE ui.user_id = m.id AND ui.provider <> 'AUTH0' AND ui.removed_at IS NULL
     )
     AND NOT EXISTS (SELECT 1 FROM accounter_schema.user_passkeys p WHERE p.user_id = m.id)
     -- Before the first sign-in here, Google leads to the account too, and so does a link to its
     -- address, unless that opens another account
     AND (
       m.opened_at IS NOT NULL
       OR (
         m.auth0_user_id NOT LIKE 'google-oauth2|%'
         AND (m.email IS NULL OR EXISTS (
           SELECT 1 FROM accounter_schema.user_identities ui
           WHERE ui.provider = 'EMAIL' AND ui.subject = m.email
         ))
       )
     )
   ORDER BY m.opened_at;
   ```

   Those with an `opened_at` add another way on their account page while the earlier login still
   works. An address that opens another account cannot be added, but a passkey or Google can.

   The others sign in here once with "Use the login you had before". That makes their address known.
   Or find it in Auth0 and set it for them, as `user_accounts.email`. Then run the query again.

2. **People who are used to it.** Whoever signed in with "Use the login you had before" in the last
   90 days, and what else opens their account:

   ```sql
   SELECT ua.id, MAX(a.created_at) AS last_sign_in, (
     SELECT STRING_AGG(login.name, ', ') FROM (
       SELECT ui.provider || ' ' || ui.email AS name
       FROM accounter_schema.user_identities ui
       WHERE ui.user_id = ua.id AND ui.provider <> 'AUTH0' AND ui.removed_at IS NULL
       UNION ALL
       SELECT 'PASSKEY ' || p.name FROM accounter_schema.user_passkeys p WHERE p.user_id = ua.id
     ) login
   ) AS other_ways
   FROM accounter_schema.audit_logs a
   JOIN accounter_schema.user_accounts ua ON ua.id = a.user_id
   WHERE a.action = 'USER_LOGIN'
     AND a.details ->> 'method' = 'AUTH0'
     AND a.created_at > NOW() - INTERVAL '90 days'
   GROUP BY ua.id
   ORDER BY last_sign_in DESC;
   ```

   Tell them which of those to use from now on.

3. **Assistants.** See
   [Moving over from Auth0](../../packages/mcp-server/docs/connecting-clients.md#moving-over-from-auth0).

## Going back to Auth0

That is
[building the web app without `AUTH_SESSIONS`](../architecture/authentication.md#turning-it-on).
Members who joined since with a link or a passkey have no login at Auth0. Before you do it, find
them:

```sql
SELECT ua.id, ua.email
FROM accounter_schema.user_accounts ua
WHERE ua.auth0_user_id IS NULL
  AND NOT ua.is_placeholder
  AND EXISTS (SELECT 1 FROM accounter_schema.business_users bu WHERE bu.user_id = ua.id);
```

They sign up on Auth0's login page, with that address or with Google. For a password,
[sign-ups have to be allowed](./auth0-runbook.md#invite-new-user). Once User Management → Users
shows the address as verified, connect the login to the account that they have here:

```sql
UPDATE accounter_schema.user_accounts
SET auth0_user_id = '<user_id at Auth0>'
WHERE id = '<user id>' AND auth0_user_id IS NULL;
```

## What happened to an account

```sql
SELECT created_at, action, details, ip_address, business_id
FROM accounter_schema.audit_logs
WHERE user_id = '<user id>'
ORDER BY created_at DESC
LIMIT 50;
```

In `SIGN_IN_METHOD_ADDED`, `reason` says how the login got there: `added_while_signed_in` by the
person, or `same_verified_email` when someone signed in with it and proved the account's address. A
`previous_user_id` is the unused account that had the login before.

Who let whom into a business, or changed what they may do there:

```sql
SELECT created_at, user_id, action, entity_id, details
FROM accounter_schema.audit_logs
WHERE business_id = '<business id>'
  AND action IN (
    'INVITATION_CREATED', 'INVITATION_ACCEPTED', 'INVITATION_REVOKED',
    'USER_ROLE_CHANGED', 'BUSINESS_USER_REMOVED', 'API_KEY_CREATED', 'API_KEY_REVOKED'
  )
ORDER BY created_at DESC
LIMIT 50;
```

## What the server's log says

| Message                                                   | What it means                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `sign-in-configured`, `sign-in-not-configured`            | At startup: whether people can sign in here, and with what                                                          |
| `sign-in-across-sites`                                    | At startup: the API and the web app are not on one site, so nobody stays signed in                                  |
| `auth0-web-app-not-named`                                 | At startup: set `AUTH0_FRONTEND_CLIENT_ID`. Until then an Auth0 token that an assistant has counts as its person    |
| `sign-in-refused`                                         | Google, a passkey or the email provider failed, with the reason                                                     |
| `sign-in-failed`, `auth-check-failed`                     | Something of ours is down, usually the database. People were told to try again, and stay signed in                  |
| `invitation-email-failed`, `sign-in-change-notice-failed` | An email was not sent. The invitation, or the change to the account, was made                                       |
| `oauth-request-refused`                                   | An assistant asked for something it may not have. `invalid_grant` is normal when a connection ended or was replaced |
| `oauth-request-failed`, `oauth-server-failed`             | Connecting assistants fails because of us                                                                           |
| `oauth-signing-key-unreadable`                            | `CREDENTIALS_ENCRYPTION_KEY` was changed. A new key was made if no other could be read                              |
