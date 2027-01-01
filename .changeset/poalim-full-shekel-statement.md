---
'@accounter/modern-poalim-scraper': minor
'@accounter/scraper-app': patch
---

Poalim: a long run reads the whole shekel statement.

The bank answers with one page, the newest 200 transactions or so of the days it is asked for, and
says nothing about the rest. A long run on a busy account lost its older transactions that way,
without a warning.

- The statement is read three months at a time, and days that come back as a full page are read again
  in halves. A run of the last three months is still one request.
- The last day of a date range counts. The statement used to be read up to today, and from up to a
  month before the first day.
- Days that could not be read, or not in full, are named in a warning, and the rest is uploaded. When
  the bank says from which day it serves the statement, so does the warning.
- The app uploads the statement 500 transactions at a time. The server cannot store more than 1,337
  of them in one upload, which no run could reach before.
- `getILSTransactions` takes an optional range of days (`{ fromDate, toDate }`; without one, the
  `duration` of the scraper as before) and returns the unread days in `truncated`.
- For a date range that ended in the past, the foreign currency statement is read back to its first
  day. It used to be read for as many months as the range has, counted from today.
