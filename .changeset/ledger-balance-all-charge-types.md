---
'@accounter/server': patch
---

`Ledger.balance` no longer fails for bank-deposit, foreign-securities, credit-card-bank and
financial charges. A stored ledger (`Charge.ledger`) has no balance of its own, and the field used
to work one out with a separate, older set of per-charge-type rules that threw "not supported yet"
for those four types and failed the whole query. It now generates the charge's ledger and answers
the balance its charge-type generator computes, the same one ledger generation reports everywhere
else; the older rules are removed. Generated ledgers now always carry their balance, so the
regenerate mutation answers it too. This also fixes the MCP tool `accounter_regenerate_ledger`,
which reads that balance back after regenerating.
