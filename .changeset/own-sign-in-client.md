---
'@accounter/client': minor
---

The web app can sign people in at Accounter itself: with Google, a passkey or an emailed link, and a
session that is a cookie no script can read. Off until it is built with `AUTH_SESSIONS=1`; see
`docs/architecture/authentication.md`.

- "Your account", in the user menu: the ways to sign in, the browsers that are signed in, the
  connected apps and the access tokens. Only in a build with `AUTH_SESSIONS=1`.
- The page where a person allows an AI assistant, or another app, to work in their books.
- Access Management changes the role of a member, shows whether an invitation was emailed, and when
  an API key stops working. It asks before it invites an address that someone who was removed from
  the business still signs in with.
- The site is served with a Content Security Policy and the other security headers.
- When the server cannot tell who is signed in, the app says so and tries again, instead of showing
  the sign-in screen.
- On a phone, the user menu stays in sight and its items have names.
