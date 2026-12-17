---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': patch
---

A bank deposit charge that is not assigned to a bank deposit is now missing info: `BANK_DEPOSIT`, a
new `MissingChargeInfo` value. The charges table already warned about it ("No deposit assigned"),
but the Missing info filter, the charge's `validationData` and the header's count of charges to fix
did not include it. This counts charges typed `BANK_DEPOSIT` and charges whose type comes from the
bank deposit business.

- `accounter_schema.charges_missing_info` reports it (migration
  `2026-12-21T10-00-00.charges-missing-info-bank-deposit`).
- All Charges: a "Bank Deposit" option in the Missing info filter, and a "Missing Bank Deposit"
  column in the CSV export.
- The agent catalog and the MCP server's lists of missing-info reasons include it.
