---
'@accounter/scraper-app': patch
---

Fixes found reviewing the accounts set-up work:

- Opening an older vault no longer re-enables an account its source's "ignored" list excluded. An
  ignored list now wins over an account the Accounts tab had accepted, as the old filter dropped it
  either way. A Poalim account or branch the list ignored, but that the Accounts tab doesn't know
  yet, stays ignored: it takes that status when Poalim first lists the account. Isracard and Amex
  list entries that aren't four digits, which could never match a card, are dropped.
- Closing the app's window mid-run no longer leaves a later task paused for 15 minutes (and new
  runs refused as "already in progress"): a task that reaches the accounts check after the window
  is gone ends at once.
- An Isracard or Amex month with a card index that has no card number uploads again, as before:
  that index is dropped instead of failing the month.
- A Cal card ignored in the Accounts tab is no longer signed in to and read.
- A Leumi run that uploads some accounts and is refused for others counts what it uploaded in the
  run's totals and history.
- An account refused at two branches is listed twice, once per branch.
- Leumi cards, Otsar HaHayal foreign sub-accounts and cards, and Payoneer show a skipped account as
  ignored on the task row.
- An Accounter web app address with a query or fragment keeps its sub-path in links, and typing the
  saved address back in clears an earlier error.
