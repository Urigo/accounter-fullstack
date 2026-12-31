---
'@accounter/scraper-app': minor
---

Stop fetching Bank of Israel exchange rates: the Accounter server now syncs them on a schedule. The
"Currency Rates (Bank of Israel)" run option and the "Fetch Bank of Israel exchange rates" setting
are gone, along with the `fast-xml-parser` dependency. Vaults saved with the old setting still open.
