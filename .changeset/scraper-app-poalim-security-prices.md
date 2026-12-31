---
'@accounter/scraper-app': minor
---

Poalim securities: holdings, prices by date, and rewritten price histories.

A Poalim source that fetches securities now keeps the bank session open until the end of its task,
and closes it on every path. After its accounts upload:

- Each account's holdings, as the bank lists them, upload with `uploadPoalimSecurityBalances` (a new
  "Holdings" cell). Holdings that could not be read, a holding without units, or a holding that
  lacks a stored field or has one of another type send nothing for the account, with a warning:
  never an empty or partial list, and never a null over a stored value. An explicit null is sent as
  null, except for the sub-account, which identifies the holding and must be text. An account that
  holds nothing sends an empty list.
- A "security prices" step asks Accounter which securities to price (`poalimSecurityPriceTargets`).
  It fetches their daily closes, and the last known price of securities whose history is empty in
  the range, on one trading-app session, and uploads them with `uploadPoalimSecurityPrices`. Rows
  the server would refuse are dropped and counted in NOT uploaded warnings: a date with no usable
  close (null or not positive), a date with two different closes, or a security without a currency
  code or a currency divider of 1 or 100.
- When the upload reports that the bank rewrote a security's price history (as after a split), the
  task pauses for review like Otsar HaHayal's restated deals. There is one entry per security, with
  the implied ratio and the changed dates. An approved security's full history, up to today, is
  fetched again and applied with `applyPoalimSecurityPriceRestatements`, one security per call. A
  history with any date that has no usable close is not applied, since the apply would delete that
  date's stored close; it stays NOT applied until the bank publishes a close for that date. An apply
  that removed stored closes says how many. A refusal (shown with the server's reason), a skip, the
  timeout or a closed window leaves it to be offered again on the next scrape. When nobody
  answered (the timeout, or a closed window), a warning says the rewrites were NOT applied; an
  explicit skip says nothing.

A response the bank changed adds its issue lines to the task's warnings, and its readable data still
uploads. A failure in any of these steps is a warning saying what was NOT uploaded, and the step
still ends. None of them fails the scrape, except a browser that is gone, which fails it as
everywhere else; the uploads already made still count towards the run. The protocol gains
`task-step-warning`, the `securityBalances` step, and `kind` with `title` and `note` on restatement
reviews. Upload errors keep the server's error code and its own message.
