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

A scrape now checks its accounts as soon as it finds them, instead of after reading every month
of every account. When one needs the user, the task pauses there, still signed in to the bank,
like the OTP prompt: approve or ignore the new accounts in the Accounts tab, or create the missing
ones in Accounter, then click "Check again" and the same session carries on to fetch and upload.
"Cancel" ends the task as before (blocked, or failed with the accounts to create). Leumi checks
its accounts and cards both in the Accounts tab and in Accounter before reading any transactions,
and no longer reads accounts or cards the user ignores. Otsar HaHayal checks each kind of account
as it lists it and skips ignored ones; Poalim and Cal check before reading; Isracard, Amex and
Discount after the first month; Payoneer right after signing in;
Max after its single read. A paused task gives up by itself after
15 minutes.

The server has a new `scraperAccountsSetUp` query for scraper API keys: which of the given
account and card numbers the key's business hasn't set up, without uploading anything. It uses the
same lookup the Leumi uploads refuse with.
