---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Poalim securities prices, after the first live run:

- The bank's no-date value (`0001-01-01T00:00:00`, .NET's `DateTime.MinValue`) in a latest-price
  row's `LastKnownRateDate` reads as no date: the row keeps its currency and divider, and is not
  reported as an API change. Years before 100 are now checked as real calendar days.
- A latest-prices batch with one unreadable row keeps the other rows; the dropped row is reported.
- A history may hold one entry before the start date (the bank adds the latest prior close) without
  being reported; two or more, or any entry after the end date, still are. Consumers still use only
  the entries inside the range.
- A history entry without `AvgRate` (unused) is no longer reported as an API change.
