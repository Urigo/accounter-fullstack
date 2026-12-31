---
'@accounter/server': patch
'@accounter/client': patch
---

The manual automations step that fills business details from bank transfer orders now replaces the
placeholder country (GAB) with the bank's, also on businesses that already have an address. A typed
address or a real country that differs from the bank's is no longer skipped silently: the run shows
the business's details next to the bank's, with a Replace button that applies the bank's. Building
numbers lose the zeros the bank pads them with.
