---
'@accounter/server': patch
---

Security accounts resolve against the security's own owner. `securityAccounts` and a security's
history `accounts` mapped an execution's bank, branch and account number to a financial account
through one map of every account in the read scope, so when two businesses in the scope each had a
bank account with the same bank, branch and number, the later overwrote the earlier and a security
could list another business's account. The lookup is now keyed by owner as well.
