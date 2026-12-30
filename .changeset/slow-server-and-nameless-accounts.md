---
'@accounter/client': patch
'@accounter/server': patch
---

- The sign-in page says so when the server takes more than a few seconds to answer, because it may be
  starting up. It showed only the loader until then, and looked stuck.
- A bank account that has neither a name nor bank details is shown by its account number. It failed
  every list of accounts it was in with "Bank account not found".
