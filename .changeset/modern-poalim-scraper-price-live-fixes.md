---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Poalim securities prices, after the first live run:

- The bank's no-date value (`0001-01-01T00:00:00`, .NET's `DateTime.MinValue`) in a latest-price
  row's `LastKnownRateDate` reads as no date: the row keeps its currency and divider, and is not
  reported as an API change. That is the only field where it passes: every other date refuses it,
  so as a history entry's date it is reported and the history is unreadable.
- Every mytrade date must fall in the years 1900-2999 (the server refuses some dates after 2999),
  so one absurd date is refused as one row instead of failing the whole price upload. Calendar days
  are now checked correctly in every year.
- A latest-prices batch with one unreadable row keeps the other rows; the dropped row is reported.
  Rows are counted per key as the bank sent them: every row of a key sent more than once is taken
  out, so dropping one of them never leaves the other looking certain. A row with no readable key
  makes the whole batch unreadable.
- The scraper app reports each asked-for key a readable batch has no row for, once, with or without
  a history: "N securities had no single readable row in the bank's latest prices; their prices
  were NOT uploaded." A latest price with no date, for a key with no history in range, is reported
  as NOT uploaded. A key that another batch returned a row for unasked is treated as listed twice,
  and NOT uploaded.
- A history may hold one entry before the start date (the bank adds the latest prior close) without
  being reported; two or more, or any entry after the end date, still are. Consumers still use only
  the entries inside the range.
- A history entry without `AvgRate` (unused) is no longer reported as an API change.
