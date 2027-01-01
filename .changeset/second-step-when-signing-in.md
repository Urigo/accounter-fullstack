---
'@accounter/server': minor
'@accounter/client': minor
---

- People can set up an authenticator app on their account page. Signing in with Google or an emailed
  link then also takes the code that the app shows, or one of ten recovery codes. A passkey still
  signs in by itself: it is two steps in one. Who sets up nothing signs in as before.
- Nobody is signed in between the two steps, and the login changes nothing in the account until the
  second one is done.
- The audit trail says which second step a sign-in had, and when an app or recovery codes changed.
