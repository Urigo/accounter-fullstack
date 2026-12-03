---
'@accounter/scraper-app': minor
'@accounter/client': patch
'@accounter/server': patch
---

When an upload is refused because an account or card isn't set up in Accounter
(`ACCOUNT_NOT_SET_UP`), the scraper's task row lists the missing accounts. Each one has a "Create
in Accounter" link that opens Accounter's "New Account" form already filled in with what the scrape
knows: type, number, bank, branch, currencies and a name. The user reviews and submits the form,
signed in as themselves; the scraper's API key gets no new permission. A "Run this source again"
button then re-runs just that source. The link needs the new "Accounter web app address" setting.

A Leumi run no longer stops at the first account that isn't set up. It uploads the accounts that
are, marks the refused ones on their steps, and fails once with every missing account listed.

The server's `ACCOUNT_NOT_SET_UP` error now also carries `accountType` and `businessId`, built by a
shared helper that the other sources can use.

In Accounter, the accounts tab opens the "New Account" dialog from `?newAccount=1` link params, then
drops them from the address. Creating an account now saves the currencies and tax categories
entered in the dialog; before, they were silently dropped and had to be added by editing the
account. `createFinancialAccount` writes the account, its bank details and its tax categories in
one transaction, so a failure no longer leaves a half-made account behind.
