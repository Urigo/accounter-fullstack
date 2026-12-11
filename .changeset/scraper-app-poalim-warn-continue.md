---
'@accounter/scraper-app': patch
---

Poalim: a change in the bank's responses no longer fails the whole scrape. A response whose shape
changed still uploads, and the account's step shows a warning listing every change the scraper
detected. A response the scraper could not read is skipped for that account: its warning says plainly
that it was NOT uploaded and why, the step ends, and the rest of the scrape goes on. Nothing records
how far a scrape got, so the next scrape fetches the skipped range again.

This covers:

- the account list: its warning goes on each account's ILS step. An account the scraper could not
  read is left out, named by its index in the bank's list only, and NOT scraped; the others are. A
  list with no usable account still fails the scrape;
- the ILS and foreign statements; a foreign statement the bank returned no content for is NOT
  uploaded, and says so;
- SWIFT transfers: transfer details whose shape changed still upload, and a transfer whose details
  could not be read skips the account's whole SWIFT list;
- transfer orders and saved beneficiaries: order details that could not be read upload without
  them, as before;
- deposits tax events, which used to fail the whole scrape;
- securities transactions, which now upload when only their shape changed (they were skipped).

A field the server overwrites on a row it already has must be in the response, even if null: a
field the bank renamed makes the data unusable, so it is NOT uploaded rather than null what is
stored. The same goes for an executions or tax events list that was renamed: it is not read as an
empty one.

Every step ends, with a 0/0 done event when nothing uploads, also when there is no warning. A
payload the upload check refuses is a NOT-uploaded warning for its step, never a failed scrape. So is
a fetch that fails, for every step: the ILS, foreign and SWIFT statements and a SWIFT transfer's
details included (an error page that is not JSON used to fail the whole scrape, for every account).
Only a browser that is gone still stops the scrape.

The Poalim payload checks before upload are copies of the scraper's core schemas, and a test runs
the same fixtures through both. The securities transactions check no longer enforces the bank's
closed sets and cross-field rules (the scraper reports those); it still requires full timestamps on
real calendar days and a complete payment block.
