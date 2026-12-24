# Auth0 Operations Runbook

For people and assistants that sign in with Auth0. Accounter can also sign them in itself, beside
Auth0 or instead of it: see [Authentication Architecture](../architecture/authentication.md) and the
[sign-in runbook](sign-in-runbook.md).

The production Auth0 tenant is shared by the web app and the MCP connectors. Record each value
before you change it, and keep a before/after log of every change.

Management API examples use these placeholders:

```bash
DOMAIN=<tenant>.us.auth0.com
TOKEN=<Management API token>
```

## Common Tasks

### Invite New User

1.  A business owner invites the address under **Access Management → Invitations**.
2.  The server emails the link, `https://<frontend>/accept-invitation/<token>`, if it has an email
    provider (`EMAIL_PROVIDER`). If it has none, or sending failed, the page shows the link once, to
    pass on. The server keeps only a hash of it, so a lost link means revoking the invitation and
    inviting again. The invitation expires after 7 days.
3.  The invitee signs in with the invited address: with Google, or by signing up with a password and
    opening the verification email of Auth0. The address has to be verified.
4.  They accept. Whoever signed in without the link finds the invitation on `/welcome`.

Nothing is created in Auth0 for an invitation. Signing up with a password works only while sign-ups
are allowed: Authentication → Database → `Username-Password-Authentication` → "Disable Sign Ups" is
off.

**"The user already exists" when an invitee signs up.** Invitations used to create a blocked Auth0
user with the address, which its owner then collided with. Revoke the invitation and invite them
again: that deletes the blocked user, unless someone has signed in with it.

### Reset User Password

Self-serve reset works only for users with a `Username-Password-Authentication` identity:

- Click "Forgot Password" on the Universal Login page
- Auth0 sends a password reset email
- User sets a new password

For a social-only user (for example, one who signed up with Google), Auth0 sends nothing and shows
no error; this is by design. To give such a user a password, follow
[Add an email/password login to a social-only user](#add-an-emailpassword-login-to-a-social-only-user).

### Revoke User Access

1.  An owner removes the person under **Access Management → Users**. That deletes their membership,
    and they do not reach the business from the next request on. What they did stays in the audit
    log.
2.  Revoke the API keys that they made: see
    [Ending someone's access](sign-in-runbook.md#ending-someones-access).
3.  To keep them from signing in at all, also block them in Auth0: User Management → Users → the
    person → Block. Where people can sign in at Accounter too, that alone does not keep them out.

## Sign-in Methods

### Identity model

- A person is one account in `accounter_schema.user_accounts`, with one `user_id` in every business.
  The server finds it by the token's `sub`: in `user_identities`, which has every login that was
  used here, or else in `user_accounts.auth0_user_id`, the Auth0 login that the account had first.
- An Auth0 login that nobody has used here is connected to the account with the same address, if the
  access token says that the address is verified. It is added beside the logins that the account has
  and takes nothing from them. The audit log has an entry, `SIGN_IN_METHOD_ADDED`.
- Auth0's tokens for our API often carry no address. A second login of the same person then finds no
  account, and they land on `/welcome`. Auth0
  [account linking](https://auth0.com/docs/manage-users/user-accounts/user-account-linking) solves
  that. It attaches identities (Google, email/password, …) to one **primary** user, and each of them
  then yields the `sub` of the primary.
- Super-admins are accounts as well (`super_admins.user_id`), so nothing that happens to a login
  changes who is one.

### Add an email/password login to a social-only user

Placeholders: `<email>`; `<primary>`, the existing user's ID (for example
`google-oauth2|<Google account ID>`). The Management API token needs `read:users`, `create:users`,
`update:users`, `read:connections` and `create:user_tickets`.

1.  **Confirm the current mapping.**

    ```bash
    curl -s -H "Authorization: Bearer $TOKEN" \
      "https://$DOMAIN/api/v2/users-by-email?email=<email>" | jq '.[] | {user_id, identities}'
    ```

    Expect exactly one user, `<primary>`. If a `Username-Password-Authentication` user already
    exists for this email (for example, a blocked one that an old invitation left), stop and resolve
    it first.

    ```sql
    SELECT ua.id, ua.auth0_user_id, COUNT(bu.business_id) AS businesses
    FROM accounter_schema.user_accounts ua
    LEFT JOIN accounter_schema.business_users bu ON bu.user_id = ua.id
    WHERE ua.auth0_user_id = '<primary>'
    GROUP BY ua.id;
    ```

    Expect one account, with the businesses that the person belongs to.

2.  **Create the database user** with the same email, already verified, and a random password that
    you discard.

    ```bash
    curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      "https://$DOMAIN/api/v2/users" \
      -d '{"connection":"Username-Password-Authentication","email":"<email>","email_verified":true,"verify_email":false,"password":"<random, discarded>"}' \
      | jq '{user_id}'
    ```

    Note the returned `auth0|<id>`.

3.  **Link it** as a secondary identity under `<primary>`, before anyone signs in with it. Until
    then it is a login of its own, which may find no business.

    ```bash
    curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      "https://$DOMAIN/api/v2/users/<primary>/identities" \
      -d '{"provider":"auth0","user_id":"<id>"}' | jq '.[] | {provider, user_id}'
    ```

    `user_id` here is the part after `auth0|`. The response lists both identities.

4.  **Issue a password-change ticket.** Look up the connection ID, then create the ticket:

    ```bash
    curl -s -H "Authorization: Bearer $TOKEN" \
      "https://$DOMAIN/api/v2/connections?name=Username-Password-Authentication&fields=id" | jq .
    
    curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      "https://$DOMAIN/api/v2/tickets/password-change" \
      -d '{"email":"<email>","connection_id":"<connection id>","ttl_sec":86400}' | jq .
    ```

    The API returns a `ticket` URL and **sends no email**. The link sets the password, so treat it
    as a credential: send it to the user privately and don't paste it into tickets or chat history.

5.  **Verify.** After the user sets a password, they sign in once with email/password and once with
    Google. In Auth0 Logs, both `s` events show the same `user_id`, `<primary>`, and both times they
    see the same businesses.

6.  **Rollback.** Unlink the identity, then delete the database user:

    ```bash
    curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
      "https://$DOMAIN/api/v2/users/<primary>/identities/auth0/<id>" | jq .
    curl -s -o /dev/null -w "%{http_code}\n" -X DELETE -H "Authorization: Bearer $TOKEN" \
      "https://$DOMAIN/api/v2/users/auth0%7C<id>"
    ```

    Expect `204` from the delete.

### Unlink an identity

```bash
curl -s -X DELETE -H "Authorization: Bearer $TOKEN" \
  "https://$DOMAIN/api/v2/users/<primary>/identities/<provider>/<id>" | jq .
```

- The primary keeps its `user_id`, so it goes on opening the account.
- The unlinked identity becomes an Auth0 user of its own, `<provider>|<id>`, that Accounter does not
  know. If someone signs in with it, and its token carries the same verified address, it is
  connected to the account again. To take a login away for good, delete or block that Auth0 user
  right after unlinking.

### When a person's `sub` changes

Linking the other way around, with the old primary under a new one, gives the person another `sub`.
Point their account at it, as the role that runs the migrations:

```sql
UPDATE accounter_schema.user_accounts
SET auth0_user_id = '<new primary>'
WHERE auth0_user_id = '<old primary>';
```

If someone had already signed in with the new one by itself, it belongs to an account of its own,
and the update is refused because of that. Have the person sign in to the account they want to keep
and add the login on their account page instead, or link under the old primary.

### Optional: Universal Login hint for social users

Not required by the procedures above. A tenant text customization (Branding → Universal Login →
custom text for the login prompt) can tell social users where to go, for example: "Signed up with
Google? Use _Continue with Google_." Record it here if it is configured.

## Troubleshooting

#### User Cannot Log In

- Check Auth0 dashboard: User → View → Blocked status
- Check the local database: [find the person](sign-in-runbook.md#find-a-person), their logins and
  their businesses
- Check Auth0 logs: Dashboard → Monitoring → Logs
- Verify email verified in Auth0
- "Forgot Password" does nothing: the user is social-only (see
  [Reset User Password](#reset-user-password))
- Signed in, but sees no businesses: the `sub` in Auth0 Logs is another login than the one their
  account has (see [Identity model](#identity-model))

#### JWT Verification Failing

- Check server logs for specific error
- Verify AUTH0_DOMAIN and AUTH0_AUDIENCE config
- Test JWKS endpoint: `curl https://{domain}/.well-known/jwks.json`
- Decode JWT at jwt.io and verify claims

#### Performance Issues

- Check Auth0 status: https://status.auth0.com
- Monitor JWT verification latency (should be < 50ms)
- Check JWKS caching (should cache for 10+ minutes)
- Verify database connection pool not exhausted

## MCP Connectors

The Auth0 applications behind the MCP connectors (Claude, Cursor) and their recorded configuration
are documented in
[`packages/mcp-server/docs/connecting-clients.md`](../../packages/mcp-server/docs/connecting-clients.md).
