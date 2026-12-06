---
'@accounter/server': patch
'@accounter/mcp-server': patch
---

`Ledger.balance` no longer fails for bank-deposit, foreign-securities, credit-card-bank and
financial charges. It checks their stored records against the businesses each one's ledger
generator allows to stay unbalanced, instead of throwing "not supported yet" and failing the whole
query. `accounter_regenerate_ledger` no longer reports a regeneration that went through as an
error when reading the charges back fails: it reads them one at a time, and a charge whose own read
fails is reported with its status unknown and the reason in `readBackError`.
