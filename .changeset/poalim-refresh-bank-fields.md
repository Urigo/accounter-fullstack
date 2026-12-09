---
'@accounter/server': patch
---

Re-scraped Poalim SWIFT transfers now follow the bank's status, document type and data origin codes
instead of only reporting them as changed, and the bank's current beneficiary address is saved next
to the address the transfer was sent to (new `latest_beneficiary_english_*` columns, added by a
migration), which is kept.
Re-scraped Poalim securities take the bank's current name, symbol and type attributes.
