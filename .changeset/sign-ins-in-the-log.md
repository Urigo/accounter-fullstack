---
'@accounter/server': minor
---

- The server's log says who came in and who was refused, and from which address. `access-event` has
  each sign-in, sign-out and change to who may come in. `sign-in-refused` has every refused sign-in,
  not only those where Google, a passkey or the email provider failed. `credentials-refused` has each
  request with a session, token or key that opens nothing.
