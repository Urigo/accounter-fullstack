---
'@accounter/scraper-app': patch
---

Bank deposits: with "Fetch deposits tax events" on, the Poalim scrape also fetches each settled
event's detail (product, reference, principal, currency, tax treatment) and uploads it with the
event. A detail that cannot be fetched costs only that detail: the event uploads without it, the
"Deposit tax" cell warns, and a later scrape fills it in.
