---
'@accounter/server': patch
---

Securities resolve accounts within their own owner when the read scope spans several businesses.
Two businesses in one scope can each have a bank account with the same bank, branch and number, and
the lookups matched by those three alone:

- `securityAccounts` and a security's history `accounts` could list another business's account. The
  reverse lookup is now keyed by owner as well.
- Narrowing `securityHoldings` or `securityBusinessHistory` to one account counted another
  business's securities traded under the same numbers. Only the account's own owner's securities
  are counted now.
- `securityBusinessHistory` paired the executions with the transactions of the request's write
  target instead of the security's owner. It reads the security owner's transactions now.

Bank accounts with their owner come from `FinancialBankAccountsProvider.getAllOwnedBankAccounts`
and `getOwnedBankAccountByIdLoader`.
