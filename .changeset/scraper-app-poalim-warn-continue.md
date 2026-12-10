---
'@accounter/scraper-app': patch
---

Poalim: a change in the bank's responses no longer fails the whole scrape. A response whose shape
changed still uploads, and the account's step shows a warning listing every change the scraper
detected. A response the scraper could not read is skipped for that account: its warning says plainly
that it was NOT uploaded and why, the step ends, and the rest of the scrape goes on. Nothing records
how far a scrape got, so the next scrape fetches the skipped range again.

This covers:

- the account list: its warning goes on each account's ILS step; a list with no usable accounts
  still fails the scrape;
- the ILS and foreign statements;
- SWIFT transfers: transfer details whose shape changed still upload, and a transfer whose details
  could not be read skips the account's whole SWIFT list;
- transfer orders and saved beneficiaries: order details that could not be read upload without
  them, as before;
- deposits tax events and securities transactions, which used to fail the whole scrape.

The Poalim payload checks before upload are aligned with the scraper's core schemas. The securities
transactions check no longer enforces the bank's closed sets and cross-field rules (the scraper
reports those); it still requires full timestamps on real calendar days and a complete payment
block.
