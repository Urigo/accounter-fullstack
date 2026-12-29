---
'@accounter/server': patch
---

Ledger records posted because of the ledger lock now say so in their description. A record that
cancels a locked record starts with "Storno", and a record posted for a closed period, including one
that was reopened, starts with "Storno correction".
