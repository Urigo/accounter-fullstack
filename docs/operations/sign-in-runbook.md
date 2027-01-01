# Sign-in Runbook

How signing in works, and how to set it up, is in
[Authentication Architecture](../architecture/authentication.md). A deployment that still uses Auth0
[moves over first](moving-off-auth0.md).

Run the SQL here with the database role that runs the migrations.

## Find a person

```sql
SELECT ua.id AS user_id, ua.email, ua.created_at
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

-- Their ways to sign in. One with a removed_at, or one of AUTH0, no longer opens the account
SELECT provider, email, created_at, last_used_at, removed_at
FROM accounter_schema.user_identities
WHERE user_id = '<user id>'
UNION ALL
SELECT 'PASSKEY', name, created_at, last_used_at, NULL
FROM accounter_schema.user_passkeys
WHERE user_id = '<user id>';

-- Their authenticator app. With one, signing in also takes a code
SELECT a.created_at, a.last_used_at, (
  SELECT COUNT(*) FROM accounter_schema.user_recovery_codes c
  WHERE c.user_id = a.user_id AND c.used_at IS NULL
) AS recovery_codes_left
FROM accounter_schema.user_authenticator_apps a
WHERE a.user_id = '<user id>';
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
2. **Two-step sign-in:** replace the authenticator app, if the other person may have had the phone
   or the recovery codes.
3. **Access tokens** and **Connected apps:** end the ones that they do not know. Removing a way to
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

-- So is Google with the same address
UPDATE accounter_schema.user_identities
SET removed_at = NOW()
WHERE user_id = '<user id>' AND email = LOWER('<address>') AND removed_at IS NULL;

-- Their next proven address becomes the main one, if they have another. The id from the time of Auth0
-- goes, because it lets a Google account in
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
If signing in asks them for the code of an app or for a passkey that is not theirs, whoever was in
the account set it up: [remove it](#someone-lost-their-phone).

## Requiring a second step

From the day in `SECOND_STEP_REQUIRED_FROM`, everybody signs in with a passkey, or with Google or a
link and the code of an authenticator app. It begins at midnight UTC.

1. **Set a day that leaves people time**, such as in two weeks, and restart the server. From now on
   the web app reminds everyone in a business who has neither.
2. **Write to those who rarely open it.** These people still have neither:

   ```sql
   SELECT ua.email, (
     SELECT MAX(us.last_seen_at) FROM accounter_schema.user_sessions us WHERE us.user_id = ua.id
   ) AS last_seen_at
   FROM accounter_schema.user_accounts ua
   WHERE ua.email IS NOT NULL AND NOT EXISTS (
     SELECT 1 FROM accounter_schema.user_passkeys up WHERE up.user_id = ua.id
   ) AND NOT EXISTS (
     SELECT 1 FROM accounter_schema.user_authenticator_apps a WHERE a.user_id = ua.id
   )
   ORDER BY last_seen_at DESC NULLS LAST;
   ```

3. **On the day**, whoever signed in with one step is asked to sign in again. Those who still have
   neither set one up on the way in, with a device that has a screen lock or with an app on their
   phone. Until they have, their login alone is enough to do that, so it is better done before.

Tokens, keys and connected assistants go on working.

To leave it to each person again, take the variable out and restart. What people set up stays.

## Someone cannot sign in

| What they see                                                         | What it means                                                                                                  | What to do                                                                                                                                                                                               |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No email arrives                                                      | It is in their spam folder, or the provider did not deliver it                                                 | Look for the message in the provider's own log. If it never got there, see [Emails are not sent](#emails-are-not-sent)                                                                                   |
| "This link was already used or has expired"                           | A link works once, for 15 minutes                                                                              | They ask for a new one                                                                                                                                                                                   |
| "Too many attempts"                                                   | In 15 minutes, 20 links from one network, 5 of them to one address, or 15 links to one address from everywhere | They wait, or use another way to sign in. See [Too many attempts](#too-many-attempts)                                                                                                                    |
| "Google did not confirm who you are"                                  | Google refused, or could not be reached                                                                        | They try again. If that fails too, see [Google refuses a sign-in](#google-refuses-a-sign-in)                                                                                                             |
| "This way to sign in was removed from the account"                    | They removed it on their account page. Or the address was removed by whoever had it before them                | They sign in another way and add it back there. For an address that is new to them, see [An address passed to someone else](#an-address-passed-to-someone-else)                                          |
| "This passkey belongs to no Accounter account"                        | It was removed, or `PASSKEY_RP_ID` was changed, which makes every passkey useless                              | They sign in another way and add a new one. Where everybody needs a second step, that also takes their app or a recovery code. Without either, see [Someone lost their phone](#someone-lost-their-phone) |
| "This code is wrong, or it was used before"                           | The app shows the code of another account, or the clock of their phone is more than half a minute off          | They set the phone to get its time from the network, and enter the next code. Or use a recovery code                                                                                                     |
| "Too many codes were tried for this account today"                    | 30 codes were tried within a day                                                                               | They sign in with a recovery code or a passkey. If the tries were not theirs, somebody has their login: see [Someone else is in their account](#someone-else-is-in-their-account)                        |
| "The codes of your authenticator app cannot be checked any more"      | `CREDENTIALS_ENCRYPTION_KEY` was changed, so the server cannot read what the app makes its codes from          | They sign in with a recovery code or a passkey, and replace the app on their account page. Without either, see [Someone lost their phone](#someone-lost-their-phone)                                     |
| "Set up a second step", before anything else opens                    | Everybody needs one here, and they have none yet                                                               | They set up a passkey or an authenticator app. See [Requiring a second step](#requiring-a-second-step)                                                                                                   |
| After Google or a link, a page asks for a passkey that is not at hand | Everybody needs a second step here, and the passkey is the only one they have                                  | They enter a recovery code. Without one, see [Someone lost their phone](#someone-lost-their-phone)                                                                                                       |
| After Google, a page asks them to open a link in their email          | The address was not proven yet: Google does not run its mailbox                                                | They open the link once, in the same browser. After that, Google alone will do                                                                                                                           |
| "Accounter cannot send email here", after Google                      | The same, but email is not set up                                                                              | They sign in with a passkey. Or set up email                                                                                                                                                             |
| They are signed in, but see no business                               | They signed in with another address than the one that was invited. The page names the address                  | They sign in with the right one. Or an owner invites this one. Or, once they are in with the right one, they add this one under "Ways to sign in"                                                        |
| The same, with the right address                                      | They joined with a password at Auth0, and the address was never proven here                                    | [Connect it to their account](moving-off-auth0.md#after-the-update)                                                                                                                                      |
| Connecting an app asks them to sign in, though they are signed in     | It needs a sign-in in the last 15 minutes                                                                      | They sign in, and come back to the same question                                                                                                                                                         |
| They are asked to sign in again on every page                         | The browser leaves the cookie out                                                                              | Look for `sign-in-across-sites` in the server's log: the API and the web app have to be on one site                                                                                                      |

## Someone lost their phone

The phone had their authenticator app, and signing in asks for its code. Or it had their passkey,
and [everybody needs a second step](#requiring-a-second-step).

**With a recovery code, or a passkey on another device**, they sign in and replace what they lost on
their account page.

**Without either**, an operator removes the app. Their login alone then opens the account, or is
enough to set up a new second step, so first make sure who is asking, in a way that does not depend
on their mailbox or on what they wrote to you.

```sql
BEGIN;

DELETE FROM accounter_schema.user_authenticator_apps
WHERE user_id = '<user id>';

DELETE FROM accounter_schema.user_recovery_codes
WHERE user_id = '<user id>';

-- The phone may still be signed in
UPDATE accounter_schema.user_sessions
SET revoked_at = NOW()
WHERE user_id = '<user id>' AND revoked_at IS NULL;

INSERT INTO accounter_schema.audit_logs (user_id, action, entity, entity_id, details)
VALUES (
  '<user id>', 'AUTHENTICATOR_APP_REMOVED', 'UserAccount', '<user id>',
  '{"reason": "removed_by_operator"}'
);

COMMIT;
```

Where everybody needs a second step, signing in asks for their passkey then, if they ever had one.
If it is lost too, remove their passkeys as well:

```sql
BEGIN;

DELETE FROM accounter_schema.user_passkeys
WHERE user_id = '<user id>';

INSERT INTO accounter_schema.audit_logs (user_id, action, entity, entity_id, details)
VALUES (
  '<user id>', 'SIGN_IN_METHOD_REMOVED', 'UserAccount', '<user id>',
  '{"method": "PASSKEY", "reason": "removed_by_operator"}'
);

COMMIT;
```

They sign in as before, and set up an app or a passkey again: on their account page, or on the way
in where everybody needs one.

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
to the new address. If it asks for a code that they cannot give either, see
[Someone lost their phone](#someone-lost-their-phone).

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
[at Google](../architecture/authentication.md#setting-it-up).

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
window: 5 or 15 minutes, an hour for apps that register, a day for invitations and for the codes of
an authenticator app. To let everyone try again now:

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

| Secret                            | How to change it                                                   | What people notice                                                                                                                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL_API_KEY`                   | Set the new value, restart, then delete the old key                | Nothing                                                                                                                                                                                                                                                                                     |
| `GOOGLE_SIGN_IN_CLIENT_SECRET`    | Add a second secret at Google, set it, restart, delete the old one | Nothing                                                                                                                                                                                                                                                                                     |
| `MCP_SERVER_SECRET`               | Set the new value on both servers                                  | Assistants fail until both servers have it                                                                                                                                                                                                                                                  |
| Keys that sign assistants' tokens | The SQL below, then restart every instance                         | Nothing. Assistants renew their tokens by themselves                                                                                                                                                                                                                                        |
| `CREDENTIALS_ENCRYPTION_KEY`      | Set the new value, restart                                         | Assistants renew their tokens. The credentials of connected services, such as Green Invoice and Deel, cannot be read any more: **every business has to enter them again**. Nor can authenticator apps be checked: **people sign in with a recovery code or a passkey, and replace the app** |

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

| Message                                                   | What it means                                                                                                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sign-in-configured`, `sign-in-not-configured`            | At startup: whether people can sign in here, and with what                                                                                                                                                          |
| `sign-in-across-sites`                                    | At startup: the API and the web app are not on one site, so nobody stays signed in                                                                                                                                  |
| `sign-in-refused`                                         | Someone was not let in, and `code` says why. A warning with an `error` when Google, a passkey or the email provider failed. `UNAUTHENTICATED` and `REAUTH_REQUIRED` are normal: the page asks the person to sign in |
| `second-step-asked`                                       | Someone did the first step of signing in, and the account also asks for a code. When nothing follows, it can be somebody else who has the login                                                                     |
| `access-event`                                            | Someone signed in or out, or who may come in changed. `action` says what, as in the audit trail                                                                                                                     |
| `credentials-refused`                                     | A session, token or key that opens nothing (any more) came with a request                                                                                                                                           |
| `sign-in-failed`, `auth-check-failed`                     | Something of ours is down, usually the database. People were told to try again, and stay signed in                                                                                                                  |
| `invitation-email-failed`, `sign-in-change-notice-failed` | An email was not sent. The invitation, or the change to the account, was made                                                                                                                                       |
| `oauth-request-refused`                                   | An assistant asked for something it may not have. `invalid_grant` is normal when a connection ended or was replaced                                                                                                 |
| `oauth-request-failed`, `oauth-server-failed`             | Connecting assistants fails because of us                                                                                                                                                                           |
| `oauth-signing-key-unreadable`                            | `CREDENTIALS_ENCRYPTION_KEY` was changed. A new key was made if no other could be read                                                                                                                              |
