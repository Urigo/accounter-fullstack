---
'@accounter/scraper-app': minor
---

The scraper app has a new design, built from Accounter's own components and Hive's design tokens,
with a light and a dark theme. Config is split into screens of their own: Sources lists each login
with its accounts and the business each one goes to, next to Businesses, History and Settings. A run
says what every source is doing and what it waits for, and ends with the new transactions of each
business. What a source brought is listed on its card: new transactions with links to their charges,
then what the bank changed, grouped by what changed. Lines a card company adds to sum up a day, and
securities new on an account's list, are listed apart and no longer counted as new transactions. A
source that failed also shows what it had uploaded before that.
