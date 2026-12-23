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
- `securityBusinessHistory` and `securityExecutions(includeCharges: true)` paired a security's
  executions with the transactions of the request's write target instead of the security's owner,
  so another business's security came back unpaired or paired with the wrong charge.
  `getSecurityBusinessHistory` now takes the security business and reads its owner's transactions.

Bank accounts with their owner come from `FinancialBankAccountsProvider.getAllOwnedBankAccounts`
and `getOwnedBankAccountByIdLoader`.
