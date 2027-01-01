---
'@accounter/server': minor
'@accounter/client': minor
---

- `SECOND_STEP_REQUIRED_FROM` names a day from which everybody signs in with two steps: a passkey, or
  Google or an emailed link and the code of an authenticator app. Nothing changes without it.
- Before the day, the app reminds whoever has neither. From the day on, they set one up while signing
  in, and sessions that took one step end.
- Recovery codes stand in for a lost passkey too.
- Somebody in no business can open their account page too, from the page that tells them so.
