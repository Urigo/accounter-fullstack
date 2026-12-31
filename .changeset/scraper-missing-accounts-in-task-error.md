---
'@accounter/scraper-app': minor
---

When an upload is refused because an account or card isn't set up in Accounter
(`ACCOUNT_NOT_SET_UP`), the task error now carries the refused accounts: each one's type, number,
bank and branch where known, and why it was refused (not set up, set up without bank details, or
set up under another bank or branch). This works for every source.

A Leumi run no longer stops at the first account that isn't set up. It uploads the accounts that
are, marks the refused ones on their steps, and fails once with every refused account listed,
filled in with the branch and currencies the scrape found.
