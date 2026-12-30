---
'@accounter/client': patch
---

Route loaders start a screen's Relay query through one shared helper. Opening the VAT monthly report
with a business in its URL no longer sends the report's query when there is no session.
