---
'@accounter/scraper-app': patch
---

Poalim: securities info and securities transactions no longer fail the scrape. A securities info
response whose shape changed in a field the upload does not use still uploads, and the account's
securities info step shows a warning listing every change the scraper detected. A response with no
usable data, a securities transactions response that failed validation, and a fetch that throws (a
network failure, a mytrade session that would not start) are skipped with a warning saying what
was not uploaded; the step ends with nothing inserted, and the account's bank transactions and
other data upload as usual. The securities transactions step also ends when the range had no
executions. Only a browser that is gone (closed, or its page or context closed) still fails the
scrape, as it would fail every later step anyway.
