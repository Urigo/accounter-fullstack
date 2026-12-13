---
'@accounter/client': patch
---

The accounts tab opens the "New Account" dialog from `?newAccount=1` link params (type, number,
bank, branch, currencies, name), then drops them from the address. Creating an account now saves
the currencies and tax categories entered in the dialog; before, they were silently dropped and
had to be added by editing the account.
