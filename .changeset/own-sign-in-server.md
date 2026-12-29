---
'@accounter/server': minor
---

People sign in at Accounter itself: with Google, a passkey or an emailed link. Off until
`AUTH_PUBLIC_URL` is set; see `docs/architecture/authentication.md`.

- Invitations are emailed when `EMAIL_PROVIDER` is set. When someone who was removed from the
  business could accept one too, `createInvitation` answers `REMOVED_MEMBER` until the owner confirms
  with `inviteRemovedMember` that the address is still theirs.
- People can make access tokens for their own programs. New API keys expire, after a year unless
  another time is chosen, and start with `acct_key_`. Existing keys keep working.
- The server can issue the tokens of AI assistants (`MCP_RESOURCE_URL`, `MCP_SERVER_SECRET`).
- When the database cannot be reached, the answer is now `AUTH_UNAVAILABLE`, not "signed out".
- Sign-ins, role changes and new ways to sign in are in the audit log, and what someone did stays
  there after they leave a business.
